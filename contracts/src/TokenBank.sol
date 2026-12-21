// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title TokenBank
/// @notice A DGY vault supporting classic approve + deposit, withdraw, and one-transaction
///         EIP-2612 permit deposits (`permitDeposit`).
contract TokenBank is ReentrancyGuard {
    using SafeERC20 for IERC20;

    error ZeroAddress();
    error ZeroAmount();
    error InsufficientBalance();
    error InsufficientAllowance();
    error PermitFailed();

    IERC20 public immutable token;
    uint256 public totalDeposits;

    mapping(address account => uint256 amount) public balances;

    event Deposit(address indexed user, uint256 amount);
    event PermitDeposit(address indexed user, uint256 amount, uint256 deadline);
    event Withdraw(address indexed user, uint256 amount);

    constructor(address token_) {
        if (token_ == address(0)) revert ZeroAddress();
        token = IERC20(token_);
    }

    /// @notice Deposit tokens after an on-chain ERC-20 approval.
    function deposit(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();

        token.safeTransferFrom(msg.sender, address(this), amount);
        balances[msg.sender] += amount;
        totalDeposits += amount;

        emit Deposit(msg.sender, amount);
    }

    /// @notice Deposit with an off-chain EIP-2612 permit signature.
    /// @dev The user signs an EIP-712 `Permit(owner, spender=this contract, value, nonce, deadline)`.
    ///      This contract submits the permit and pulls the tokens in the same transaction,
    ///      so no separate `approve` transaction is needed.
    function permitDeposit(uint256 amount, uint256 deadline, uint8 v, bytes32 r, bytes32 s)
        external
        nonReentrant
    {
        if (amount == 0) revert ZeroAmount();

        try IERC20Permit(address(token)).permit(msg.sender, address(this), amount, deadline, v, r, s) {} catch {
            revert PermitFailed();
        }

        token.safeTransferFrom(msg.sender, address(this), amount);
        balances[msg.sender] += amount;
        totalDeposits += amount;

        emit PermitDeposit(msg.sender, amount, deadline);
    }

    /// @notice Withdraw previously deposited tokens.
    function withdraw(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (balances[msg.sender] < amount) revert InsufficientBalance();

        balances[msg.sender] -= amount;
        totalDeposits -= amount;
        token.safeTransfer(msg.sender, amount);

        emit Withdraw(msg.sender, amount);
    }

    /// @notice Convenience view returning a user's bank balance.
    function balanceOf(address account) external view returns (uint256) {
        return balances[account];
    }
}