// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {DgyNFT} from "../src/DgyNFT.sol";

contract DgyNFTTest is Test {
    DgyNFT internal nft;

    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    event NFTMinted(uint256 indexed tokenId, address indexed to, string tokenURI);

    function setUp() public {
        nft = new DgyNFT();
    }

    function test_Metadata() public view {
        assertEq(nft.name(), "DGY Genesis Pass");
        assertEq(nft.symbol(), "DGYGP");
        assertEq(nft.owner(), address(this));
        assertEq(nft.nextTokenId(), 1);
        assertEq(nft.totalSupply(), 0);
    }

    function test_OwnerMintsSequentialTokens() public {
        string memory uri1 = "http://127.0.0.1:8787/api/nft/metadata/1";
        string memory uri2 = "http://127.0.0.1:8787/api/nft/metadata/2";

        vm.expectEmit(true, true, false, true, address(nft));
        emit NFTMinted(1, alice, uri1);
        uint256 id1 = nft.mint(alice, uri1);
        uint256 id2 = nft.mint(bob, uri2);

        assertEq(id1, 1);
        assertEq(id2, 2);
        assertEq(nft.ownerOf(1), alice);
        assertEq(nft.ownerOf(2), bob);
        assertEq(nft.tokenURI(1), uri1);
        assertEq(nft.tokenURI(2), uri2);
        assertEq(nft.nextTokenId(), 3);
        assertEq(nft.totalSupply(), 2);
    }

    function test_RevertWhen_NonOwnerMints() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(bytes4(keccak256("OwnableUnauthorizedAccount(address)")), alice));
        nft.mint(alice, "ipfs://token");
    }

    function test_RevertWhen_MintToZeroAddress() public {
        vm.expectRevert(DgyNFT.ZeroAddress.selector);
        nft.mint(address(0), "ipfs://token");
    }

    function test_RevertWhen_TokenURIIsEmpty() public {
        vm.expectRevert(DgyNFT.EmptyTokenURI.selector);
        nft.mint(alice, "");
    }
}