// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title DGY NFT Market
/// @notice Fixed-price marketplace settled in DGY.
///         In addition to the public `buyNFT`, `permitBuy` accepts an EIP-712 whitelist
///         voucher signed off-chain by the project signer. The voucher binds the buyer,
///         token id, current price, deadline and the buyer's whitelist nonce.
contract NFTMarket is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Listing {
        address seller;
        uint256 price;
        bool active;
    }

    bytes32 public constant WHITELIST_PERMIT_TYPEHASH =
        keccak256("WhitelistPermit(address buyer,uint256 tokenId,uint256 price,uint256 deadline,uint256 nonce)");

    error ZeroAddress();
    error ZeroPrice();
    error NotTokenOwner();
    error AlreadyListed();
    error NotListed();
    error NotSeller();
    error IncorrectPayment();
    error SignatureExpired();
    error InvalidSignature();
    error NotWhitelisted();

    IERC20 public immutable paymentToken;
    IERC721 public immutable nft;
    address public immutable whitelistSigner;

    mapping(uint256 tokenId => Listing listing) public listings;
    mapping(address buyer => uint256 nonce) public whitelistNonces;

    event Listed(uint256 indexed tokenId, address indexed seller, uint256 price);
    event ListingCancelled(uint256 indexed tokenId, address indexed seller);
    event Purchased(
        uint256 indexed tokenId,
        address indexed buyer,
        address indexed seller,
        uint256 price,
        bool viaPermit
    );
    event WhitelistNonceConsumed(address indexed buyer, uint256 indexed tokenId, uint256 nonce);

    constructor(address paymentToken_, address nft_, address whitelistSigner_) EIP712("DgyNFTMarket", "1") {
        if (paymentToken_ == address(0) || nft_ == address(0) || whitelistSigner_ == address(0)) {
            revert ZeroAddress();
        }
        paymentToken = IERC20(paymentToken_);
        nft = IERC721(nft_);
        whitelistSigner = whitelistSigner_;
    }

    /// @notice Put an owned NFT into escrow and list it at `price` DGY.
    /// @dev The caller must approve this market for `tokenId` first.
    function list(uint256 tokenId, uint256 price) external nonReentrant {
        if (price == 0) revert ZeroPrice();
        if (listings[tokenId].active) revert AlreadyListed();
        if (nft.ownerOf(tokenId) != msg.sender) revert NotTokenOwner();

        listings[tokenId] = Listing({seller: msg.sender, price: price, active: true});
        nft.transferFrom(msg.sender, address(this), tokenId);

        emit Listed(tokenId, msg.sender, price);
    }

    /// @notice Remove an active listing and return the escrowed NFT to its seller.
    function cancelListing(uint256 tokenId) external nonReentrant {
        Listing memory listing = listings[tokenId];
        if (!listing.active) revert NotListed();
        if (listing.seller != msg.sender) revert NotSeller();

        delete listings[tokenId];
        nft.transferFrom(address(this), msg.sender, tokenId);

        emit ListingCancelled(tokenId, msg.sender);
    }

    /// @notice Public fixed-price purchase. Buyer must have approved DGY to this market.
    function buyNFT(uint256 tokenId) external payable nonReentrant {
        _settle(tokenId, msg.sender, false);
    }

    /// @notice Whitelist-only purchase backed by an off-chain EIP-712 signature from `whitelistSigner`.
    /// @param tokenId Listed NFT id.
    /// @param deadline Unix timestamp after which the voucher is invalid.
    /// @param signature 65-byte ECDSA signature over
    ///        `WhitelistPermit(buyer=msg.sender, tokenId, price=listings[tokenId].price, deadline, nonce=whitelistNonces[msg.sender])`.
    /// @dev A valid voucher is consumed by incrementing the buyer's nonce; each voucher is single-use.
    function permitBuy(uint256 tokenId, uint256 deadline, bytes calldata signature) external payable nonReentrant {
        Listing memory listing = listings[tokenId];
        if (!listing.active) revert NotListed();
        if (deadline < block.timestamp) revert SignatureExpired();
        if (msg.value != listing.price) revert IncorrectPayment();

        uint256 nonce = whitelistNonces[msg.sender];
        bytes32 digest = hashWhitelistPermit(msg.sender, tokenId, listing.price, deadline, nonce);
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, signature);
        if (err != ECDSA.RecoverError.NoError) revert InvalidSignature();
        if (recovered != whitelistSigner) revert NotWhitelisted();

        whitelistNonces[msg.sender] = nonce + 1;
        emit WhitelistNonceConsumed(msg.sender, tokenId, nonce);

        _settle(tokenId, msg.sender, true);
    }

    /// @notice EIP-712 digest used by `permitBuy`.
    function hashWhitelistPermit(
        address buyer,
        uint256 tokenId,
        uint256 price,
        uint256 deadline,
        uint256 nonce
    ) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(abi.encode(WHITELIST_PERMIT_TYPEHASH, buyer, tokenId, price, deadline, nonce))
        );
    }

    /// @notice Exposes the EIP-712 domain separator for debugging and integration.
    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    function _settle(uint256 tokenId, address buyer, bool viaPermit) internal {
        Listing memory listing = listings[tokenId];
        if (!listing.active) revert NotListed();
        if (msg.value != listing.price) revert IncorrectPayment();

        delete listings[tokenId];

        paymentToken.safeTransferFrom(buyer, listing.seller, listing.price);
        nft.transferFrom(address(this), buyer, tokenId);

        emit Purchased(tokenId, buyer, listing.seller, listing.price, viaPermit);
    }
}