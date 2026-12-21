// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {console2} from "forge-std/console2.sol";
import {Dgy} from "../src/Dgy.sol";
import {DgyNFT} from "../src/DgyNFT.sol";
import {NFTMarket} from "../src/NFTMarket.sol";

contract NFTMarketTest is Test {
    Dgy internal token;
    DgyNFT internal nft;
    NFTMarket internal market;

    address internal seller;
    address internal buyer;
    address internal outsider;
    address internal signer;
    uint256 internal signerPk;
    uint256 internal outsiderPk;

    bytes32 internal constant TRANSFER_TOPIC = keccak256("Transfer(address,address,uint256)");
    bytes32 internal constant LISTED_TOPIC = keccak256("Listed(uint256,address,uint256)");
    bytes32 internal constant CANCELLED_TOPIC = keccak256("ListingCancelled(uint256,address)");
    bytes32 internal constant PURCHASED_TOPIC = keccak256("Purchased(uint256,address,address,uint256,bool)");
    bytes32 internal constant NONCE_TOPIC = keccak256("WhitelistNonceConsumed(address,uint256,uint256)");

    function setUp() public {
        token = new Dgy();
        nft = new DgyNFT();

        seller = makeAddr("seller");
        buyer = makeAddr("buyer");
        (outsider, outsiderPk) = makeAddrAndKey("outsider");
        (signer, signerPk) = makeAddrAndKey("project-whitelist-signer");

        market = new NFTMarket(address(token), address(nft), signer);

        token.mint(seller, 10_000 ether);
        token.mint(buyer, 10_000 ether);
        token.mint(outsider, 10_000 ether);
        vm.deal(buyer, 1_000 ether);
        vm.deal(outsider, 1_000 ether);
        vm.warp(1_800_000_000);
    }

    // ---------------------------------------------------------------------
    // Listing lifecycle
    // ---------------------------------------------------------------------

    function test_ListAndCancelListing() public {
        uint256 tokenId = _mintAndList(120 ether);

        assertEq(nft.ownerOf(tokenId), address(market));
        (address listedSeller, uint256 listedPrice, bool active) = market.listings(tokenId);
        assertEq(listedSeller, seller);
        assertEq(listedPrice, 120 ether);
        assertTrue(active);

        vm.recordLogs();
        vm.prank(seller);
        market.cancelListing(tokenId);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        assertEq(nft.ownerOf(tokenId), seller);
        (, uint256 priceAfter, bool activeAfter) = market.listings(tokenId);
        assertEq(priceAfter, 0);
        assertFalse(activeAfter);

        assertTrue(
            _hasNftTransfer(logs, address(market), seller, tokenId),
            "expected ERC-721 Transfer from market back to seller"
        );
        assertTrue(
            _hasLog(logs, address(market), CANCELLED_TOPIC, _topic(tokenId), _topic(seller), bytes32(0)),
            "expected ListingCancelled event"
        );
    }

    function test_RevertWhen_NonSellerCancelsListing() public {
        uint256 tokenId = _mintAndList(120 ether);

        vm.prank(buyer);
        vm.expectRevert(NFTMarket.NotSeller.selector);
        market.cancelListing(tokenId);
    }

    function test_RevertWhen_ListingAlreadyListed() public {
        uint256 tokenId = _mintAndList(120 ether);

        vm.prank(seller);
        vm.expectRevert(NFTMarket.AlreadyListed.selector);
        market.list(tokenId, 150 ether);
    }

    function test_RevertWhen_ListingNotOwned() public {
        nft.mint(seller, "ipfs://dgy/1");

        vm.prank(buyer);
        vm.expectRevert(NFTMarket.NotTokenOwner.selector);
        market.list(1, 120 ether);
    }

    function test_RevertWhen_ListingWithZeroPrice() public {
        nft.mint(seller, "ipfs://dgy/1");

        vm.startPrank(seller);
        nft.approve(address(market), 1);
        vm.expectRevert(NFTMarket.ZeroPrice.selector);
        market.list(1, 0);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------------
    // Standard public purchase
    // ---------------------------------------------------------------------

    function test_PublicBuyTransfersTokenAndNFT() public {
        uint256 tokenId = _mintAndList(100 ether);

        vm.startPrank(buyer);
        token.approve(address(market), 100 ether);

        vm.recordLogs();
        market.buyNFT{value: 100 ether}(tokenId);
        vm.stopPrank();
        Vm.Log[] memory logs = vm.getRecordedLogs();

        assertTrue(_hasTokenTransfer(logs, buyer, seller, 100 ether), "missing DGY payment transfer");
        assertTrue(
            _hasNftTransfer(logs, address(market), buyer, tokenId),
            "missing NFT transfer from market to buyer"
        );
        assertTrue(
            _hasPurchase(logs, tokenId, buyer, seller, 100 ether, false),
            "missing Purchased(viaPermit=false) event"
        );

        console2.log("NFTMarket public buyNFT:");
        console2.log("  Token transfer (payment): buyer -> seller:", uint256(100 ether) / 1 ether, "DGY");
        console2.log("  NFT transfer: market -> buyer, tokenId:", tokenId);
        console2.log("  Seller DGY balance:", token.balanceOf(seller) / 1 ether, "DGY");
        console2.log("  NFT owner:", nft.ownerOf(tokenId));

        assertEq(nft.ownerOf(tokenId), buyer);
        assertEq(token.balanceOf(seller), 10_100 ether);
        assertEq(token.balanceOf(buyer), 9_900 ether);
        (, , bool active) = market.listings(tokenId);
        assertFalse(active);
    }

    function test_RevertWhen_PublicBuyWrongPayment() public {
        uint256 tokenId = _mintAndList(100 ether);

        vm.startPrank(buyer);
        token.approve(address(market), 100 ether);
        vm.expectRevert(NFTMarket.IncorrectPayment.selector);
        market.buyNFT{value: 99 ether}(tokenId);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------------
    // Whitelist permitBuy
    // ---------------------------------------------------------------------

    function test_PermitBuy_WhitelistedBuyerBuysWithVoucher() public {
        uint256 tokenId = _mintAndList(120 ether);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory signature = _signWhitelist(signerPk, buyer, tokenId, 120 ether, deadline, 0);

        console2.log("NFTMarket permitBuy (off-chain whitelist voucher)");
        console2.log("  Whitelist signer:", signer);
        console2.log("  Whitelisted buyer:", buyer);
        console2.log("  tokenId / price:", tokenId, uint256(120 ether) / 1 ether);
        console2.log("  Voucher nonce before:", market.whitelistNonces(buyer));

        vm.startPrank(buyer);
        token.approve(address(market), 120 ether);

        vm.recordLogs();
        market.permitBuy{value: 120 ether}(tokenId, deadline, signature);
        vm.stopPrank();
        Vm.Log[] memory logs = vm.getRecordedLogs();

        assertTrue(
            _hasLog(logs, address(market), NONCE_TOPIC, _topic(buyer), _topic(tokenId), bytes32(0)),
            "missing WhitelistNonceConsumed event"
        );
        assertTrue(_hasTokenTransfer(logs, buyer, seller, 120 ether), "missing DGY payment transfer");
        assertTrue(
            _hasNftTransfer(logs, address(market), buyer, tokenId),
            "missing NFT transfer from market to buyer"
        );
        assertTrue(
            _hasPurchase(logs, tokenId, buyer, seller, 120 ether, true),
            "missing Purchased(viaPermit=true) event"
        );

        console2.log("  Voucher accepted by permitBuy()");
        console2.log("  Token transfer (payment): buyer -> seller:", uint256(120 ether) / 1 ether, "DGY");
        console2.log("  NFT transfer: market -> buyer, tokenId:", tokenId);
        console2.log("  Voucher nonce after:", market.whitelistNonces(buyer));

        assertEq(nft.ownerOf(tokenId), buyer);
        assertEq(token.balanceOf(seller), 10_120 ether);
        assertEq(token.balanceOf(buyer), 9_880 ether);
        assertEq(market.whitelistNonces(buyer), 1);
        (, , bool active) = market.listings(tokenId);
        assertFalse(active);
    }

    function test_RevertWhen_PermitBuySignatureNotFromProjectSigner() public {
        uint256 tokenId = _mintAndList(120 ether);
        uint256 deadline = block.timestamp + 1 hours;
        // Outsider signs a perfectly valid EIP-712 voucher, but is not the project signer.
        bytes memory forgedSignature = _signWhitelist(outsiderPk, buyer, tokenId, 120 ether, deadline, 0);

        vm.startPrank(buyer);
        token.approve(address(market), 120 ether);
        vm.expectRevert(NFTMarket.NotWhitelisted.selector);
        market.permitBuy{value: 120 ether}(tokenId, deadline, forgedSignature);
        vm.stopPrank();

        assertEq(nft.ownerOf(tokenId), address(market));
        assertEq(market.whitelistNonces(buyer), 0);
    }

    function test_RevertWhen_PermitBuyVoucherIsForAnotherBuyer() public {
        uint256 tokenId = _mintAndList(120 ether);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory buyerSignature = _signWhitelist(signerPk, buyer, tokenId, 120 ether, deadline, 0);

        vm.startPrank(outsider);
        token.approve(address(market), 120 ether);
        vm.expectRevert(NFTMarket.NotWhitelisted.selector);
        market.permitBuy{value: 120 ether}(tokenId, deadline, buyerSignature);
        vm.stopPrank();

        assertEq(nft.ownerOf(tokenId), address(market));
    }

    function test_RevertWhen_PermitBuyExpired() public {
        uint256 tokenId = _mintAndList(120 ether);
        uint256 deadline = block.timestamp - 1;
        bytes memory signature = _signWhitelist(signerPk, buyer, tokenId, 120 ether, deadline, 0);

        vm.startPrank(buyer);
        token.approve(address(market), 120 ether);
        vm.expectRevert(NFTMarket.SignatureExpired.selector);
        market.permitBuy{value: 120 ether}(tokenId, deadline, signature);
        vm.stopPrank();
    }

    function test_RevertWhen_PermitBuyWrongPayment() public {
        uint256 tokenId = _mintAndList(120 ether);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory signature = _signWhitelist(signerPk, buyer, tokenId, 120 ether, deadline, 0);

        vm.startPrank(buyer);
        token.approve(address(market), 120 ether);
        vm.expectRevert(NFTMarket.IncorrectPayment.selector);
        market.permitBuy{value: 119 ether}(tokenId, deadline, signature);
        vm.stopPrank();
    }

    function test_RevertWhen_PermitBuyVoucherIsReplayed() public {
        uint256 tokenId = _mintAndList(120 ether);
        uint256 secondTokenId = _mintAndList(120 ether);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory signature = _signWhitelist(signerPk, buyer, tokenId, 120 ether, deadline, 0);

        vm.startPrank(buyer);
        token.approve(address(market), 240 ether);

        // First use succeeds and consumes nonce 0.
        market.permitBuy{value: 120 ether}(tokenId, deadline, signature);
        assertEq(market.whitelistNonces(buyer), 1);

        // Same voucher cannot be reused on the same listing...
        vm.expectRevert(NFTMarket.NotListed.selector);
        market.permitBuy{value: 120 ether}(tokenId, deadline, signature);

        // ...nor on another listing: its digest commits to tokenId, price and nonce.
        vm.expectRevert(NFTMarket.NotWhitelisted.selector);
        market.permitBuy{value: 120 ether}(secondTokenId, deadline, signature);
        vm.stopPrank();

        assertEq(nft.ownerOf(secondTokenId), address(market));
        assertEq(market.whitelistNonces(buyer), 1);
    }

    function test_RevertWhen_PermitBuyPriceChangedAfterSigning() public {
        uint256 tokenId = _mintAndList(120 ether);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory signature = _signWhitelist(signerPk, buyer, tokenId, 120 ether, deadline, 0);

        vm.prank(seller);
        market.cancelListing(tokenId);
        vm.startPrank(seller);
        nft.approve(address(market), tokenId);
        market.list(tokenId, 150 ether);
        vm.stopPrank();

        vm.startPrank(buyer);
        token.approve(address(market), 150 ether);
        vm.expectRevert(NFTMarket.NotWhitelisted.selector);
        market.permitBuy{value: 150 ether}(tokenId, deadline, signature);
        vm.stopPrank();
    }

    function test_RevertWhen_PermitBuyTokenIdTampered() public {
        uint256 tokenId = _mintAndList(120 ether);
        uint256 otherTokenId = _mintAndList(120 ether);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory signature = _signWhitelist(signerPk, buyer, tokenId, 120 ether, deadline, 0);

        vm.startPrank(buyer);
        token.approve(address(market), 120 ether);
        vm.expectRevert(NFTMarket.NotWhitelisted.selector);
        market.permitBuy{value: 120 ether}(otherTokenId, deadline, signature);
        vm.stopPrank();
    }

    function test_RevertWhen_PermitBuyMalformedSignature() public {
        uint256 tokenId = _mintAndList(120 ether);
        uint256 deadline = block.timestamp + 1 hours;

        vm.startPrank(buyer);
        token.approve(address(market), 120 ether);
        vm.expectRevert(NFTMarket.InvalidSignature.selector);
        market.permitBuy{value: 120 ether}(tokenId, deadline, hex"1234");
        vm.stopPrank();
    }

    function test_PermitBuySecondVoucherUsesIncrementedNonce() public {
        uint256 tokenId = _mintAndList(120 ether);
        uint256 secondTokenId = _mintAndList(150 ether);
        uint256 deadline = block.timestamp + 1 hours;

        bytes memory firstVoucher = _signWhitelist(signerPk, buyer, tokenId, 120 ether, deadline, 0);
        bytes memory secondVoucher = _signWhitelist(signerPk, buyer, secondTokenId, 150 ether, deadline, 1);

        vm.startPrank(buyer);
        token.approve(address(market), 270 ether);
        market.permitBuy{value: 120 ether}(tokenId, deadline, firstVoucher);
        market.permitBuy{value: 150 ether}(secondTokenId, deadline, secondVoucher);
        vm.stopPrank();

        assertEq(nft.ownerOf(tokenId), buyer);
        assertEq(nft.ownerOf(secondTokenId), buyer);
        assertEq(market.whitelistNonces(buyer), 2);
        assertEq(token.balanceOf(buyer), 10_000 ether - 270 ether);
    }

    function test_ConstructorRejectsZeroAddresses() public {
        vm.expectRevert(NFTMarket.ZeroAddress.selector);
        new NFTMarket(address(0), address(nft), signer);
        vm.expectRevert(NFTMarket.ZeroAddress.selector);
        new NFTMarket(address(token), address(0), signer);
        vm.expectRevert(NFTMarket.ZeroAddress.selector);
        new NFTMarket(address(token), address(nft), address(0));
    }

    // ---------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------

    function _mintAndList(uint256 price) internal returns (uint256 tokenId) {
        tokenId = nft.nextTokenId();
        nft.mint(seller, string.concat("http://127.0.0.1:8787/api/nft/metadata/", vm.toString(tokenId)));

        vm.startPrank(seller);
        nft.approve(address(market), tokenId);
        vm.recordLogs();
        market.list(tokenId, price);
        vm.stopPrank();
        Vm.Log[] memory logs = vm.getRecordedLogs();

        assertTrue(
            _hasLog(logs, address(market), LISTED_TOPIC, _topic(tokenId), _topic(seller), bytes32(0)),
            "missing Listed event"
        );
    }

    function _signWhitelist(
        uint256 pk,
        address buyer_,
        uint256 tokenId,
        uint256 price,
        uint256 deadline,
        uint256 nonce
    ) internal view returns (bytes memory) {
        bytes32 digest = market.hashWhitelistPermit(buyer_, tokenId, price, deadline, nonce);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _hasTokenTransfer(Vm.Log[] memory logs, address from, address to, uint256 amount)
        internal
        view
        returns (bool)
    {
        for (uint256 i = 0; i < logs.length; i++) {
            Vm.Log memory entry = logs[i];
            if (
                entry.emitter == address(token) && entry.topics.length == 3 && entry.topics[0] == TRANSFER_TOPIC
                    && entry.topics[1] == _topic(from) && entry.topics[2] == _topic(to)
                    && entry.data.length == 32 && abi.decode(entry.data, (uint256)) == amount
            ) {
                return true;
            }
        }
        return false;
    }

    function _hasNftTransfer(Vm.Log[] memory logs, address from, address to, uint256 tokenId)
        internal
        view
        returns (bool)
    {
        for (uint256 i = 0; i < logs.length; i++) {
            Vm.Log memory entry = logs[i];
            if (
                entry.emitter == address(nft) && entry.topics.length == 4 && entry.topics[0] == TRANSFER_TOPIC
                    && entry.topics[1] == _topic(from) && entry.topics[2] == _topic(to)
                    && entry.topics[3] == _topic(tokenId)
            ) {
                return true;
            }
        }
        return false;
    }

    function _hasPurchase(
        Vm.Log[] memory logs,
        uint256 tokenId,
        address buyer_,
        address seller_,
        uint256 price,
        bool viaPermit
    ) internal view returns (bool) {
        for (uint256 i = 0; i < logs.length; i++) {
            Vm.Log memory entry = logs[i];
            if (
                entry.emitter == address(market) && entry.topics.length == 4 && entry.topics[0] == PURCHASED_TOPIC
                    && entry.topics[1] == _topic(tokenId) && entry.topics[2] == _topic(buyer_)
                    && entry.topics[3] == _topic(seller_) && entry.data.length == 64
            ) {
                (uint256 loggedPrice, bool loggedViaPermit) = abi.decode(entry.data, (uint256, bool));
                if (loggedPrice == price && loggedViaPermit == viaPermit) return true;
            }
        }
        return false;
    }

    function _hasLog(
        Vm.Log[] memory logs,
        address emitter,
        bytes32 topic0,
        bytes32 topic1,
        bytes32 topic2,
        bytes32 topic3
    ) internal pure returns (bool) {
        for (uint256 i = 0; i < logs.length; i++) {
            Vm.Log memory entry = logs[i];
            if (entry.emitter != emitter || entry.topics.length == 0 || entry.topics[0] != topic0) continue;
            if (topic1 != bytes32(0) && (entry.topics.length < 2 || entry.topics[1] != topic1)) continue;
            if (topic2 != bytes32(0) && (entry.topics.length < 3 || entry.topics[2] != topic2)) continue;
            if (topic3 != bytes32(0) && (entry.topics.length < 4 || entry.topics[3] != topic3)) continue;
            return true;
        }
        return false;
    }

    function _topic(uint256 value) internal pure returns (bytes32) {
        return bytes32(value);
    }

    function _topic(address value) internal pure returns (bytes32) {
        return bytes32(uint256(uint160(value)));
    }
}