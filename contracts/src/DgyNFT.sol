// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC721URIStorage} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title DGY Genesis Pass
/// @notice Project-owned ERC-721 collection. The owner mints passes with metadata URIs,
///         then lists them on `NFTMarket` for DGY.
contract DgyNFT is ERC721URIStorage, Ownable {
    error ZeroAddress();
    error EmptyTokenURI();

    uint256 private _nextTokenId = 1;

    event NFTMinted(uint256 indexed tokenId, address indexed to, string tokenURI);

    constructor() ERC721("DGY Genesis Pass", "DGYGP") Ownable(msg.sender) {}

    /// @notice Mint a new pass to `to`. Token ids start at 1 and increase monotonically.
    function mint(address to, string calldata tokenURI_) external onlyOwner returns (uint256 tokenId) {
        if (to == address(0)) revert ZeroAddress();
        if (bytes(tokenURI_).length == 0) revert EmptyTokenURI();

        tokenId = _nextTokenId++;
        _safeMint(to, tokenId);
        _setTokenURI(tokenId, tokenURI_);

        emit NFTMinted(tokenId, to, tokenURI_);
    }

    /// @notice Id that will be assigned to the next minted pass.
    function nextTokenId() external view returns (uint256) {
        return _nextTokenId;
    }

    /// @notice Number of passes minted so far (this collection has no burn function).
    function totalSupply() external view returns (uint256) {
        return _nextTokenId - 1;
    }
}