// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title Dgy Token
/// @notice ERC-20 token with EIP-2612 permit support (EIP-712 typed-data approval).
/// @dev The EIP-712 domain is: name = "Dgy Token", version = "1", chainId, verifyingContract.
contract Dgy is ERC20, ERC20Permit, Ownable {
    uint256 public constant INITIAL_SUPPLY = 1_000_000 ether;
    uint256 public constant MAX_SUPPLY = 10_000_000 ether;

    error ZeroAddress();
    error MaxSupplyExceeded();

    event TokensMinted(address indexed to, uint256 amount);

    constructor() ERC20("Dgy Token", "DGY") ERC20Permit("Dgy Token") Ownable(msg.sender) {
        _mint(msg.sender, INITIAL_SUPPLY);
    }

    /// @notice Mint additional DGY tokens. Restricted to the contract owner.
    function mint(address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        if (totalSupply() + amount > MAX_SUPPLY) revert MaxSupplyExceeded();

        _mint(to, amount);
        emit TokensMinted(to, amount);
    }
}