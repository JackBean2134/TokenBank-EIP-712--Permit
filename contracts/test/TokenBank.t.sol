// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {console2} from "forge-std/console2.sol";
import {Dgy} from "../src/Dgy.sol";
import {TokenBank} from "../src/TokenBank.sol";

contract TokenBankTest is Test {
    Dgy internal token;
    TokenBank internal bank;

    address internal alice;
    uint256 internal alicePk;
    address internal bob;
    uint256 internal bobPk;

    bytes32 internal constant PERMIT_TYPEHASH =
        keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)");

    event Deposit(address indexed user, uint256 amount);
    event PermitDeposit(address indexed user, uint256 amount, uint256 deadline);
    event Withdraw(address indexed user, uint256 amount);
    event Transfer(address indexed from, address indexed to, uint256 value);

    function setUp() public {
        token = new Dgy();
        bank = new TokenBank(address(token));

        (alice, alicePk) = makeAddrAndKey("alice");
        (bob, bobPk) = makeAddrAndKey("bob");

        token.mint(alice, 1_000 ether);
        token.mint(bob, 1_000 ether);
        vm.warp(1_800_000_000);
    }

    function test_DepositAfterApprove() public {
        vm.startPrank(alice);
        token.approve(address(bank), 400 ether);

        vm.expectEmit(true, false, false, true, address(token));
        emit Transfer(alice, address(bank), 400 ether);
        vm.expectEmit(true, false, false, true, address(bank));
        emit Deposit(alice, 400 ether);

        bank.deposit(400 ether);
        vm.stopPrank();

        console2.log("TokenBank classic deposit:");
        console2.log("  Token transfer: alice -> TokenBank:", uint256(400 ether) / 1 ether, "DGY");
        console2.log("  Bank balance[alice]:", bank.balanceOf(alice) / 1 ether, "DGY");
        console2.log("  TokenBank DGY balance:", token.balanceOf(address(bank)) / 1 ether, "DGY");

        assertEq(bank.balanceOf(alice), 400 ether);
        assertEq(bank.balances(alice), 400 ether);
        assertEq(bank.totalDeposits(), 400 ether);
        assertEq(token.balanceOf(address(bank)), 400 ether);
        assertEq(token.balanceOf(alice), 600 ether);
        assertEq(token.allowance(alice, address(bank)), 0);
    }

    function test_WithdrawReturnsTokens() public {
        vm.startPrank(alice);
        token.approve(address(bank), 400 ether);
        bank.deposit(400 ether);

        vm.expectEmit(true, false, false, true, address(token));
        emit Transfer(address(bank), alice, 150 ether);
        vm.expectEmit(true, false, false, true, address(bank));
        emit Withdraw(alice, 150 ether);

        bank.withdraw(150 ether);
        vm.stopPrank();

        console2.log("TokenBank withdraw:");
        console2.log("  Token transfer: TokenBank -> alice:", uint256(150 ether) / 1 ether, "DGY");
        console2.log("  Bank balance[alice]:", bank.balanceOf(alice) / 1 ether, "DGY");
        console2.log("  Wallet DGY balance[alice]:", token.balanceOf(alice) / 1 ether, "DGY");

        assertEq(bank.balanceOf(alice), 250 ether);
        assertEq(bank.totalDeposits(), 250 ether);
        assertEq(token.balanceOf(alice), 750 ether);
        assertEq(token.balanceOf(address(bank)), 250 ether);
    }

    function test_PermitDepositNeedsNoApproveTransaction() public {
        uint256 amount = 300 ether;
        uint256 deadline = block.timestamp + 1 hours;
        assertEq(token.allowance(alice, address(bank)), 0);

        (uint8 v, bytes32 r, bytes32 s) = _signPermit(alicePk, alice, address(bank), amount, 0, deadline);

        console2.log("TokenBank permitDeposit (single transaction, no prior approve)");
        console2.log("  Off-chain permit signed by owner:", alice);
        console2.log("  Permit amount:", amount / 1 ether, "DGY");
        console2.log("  Permit nonce before:", token.nonces(alice));

        vm.expectEmit(true, false, false, true, address(token));
        emit Transfer(alice, address(bank), amount);
        vm.expectEmit(true, false, false, true, address(bank));
        emit PermitDeposit(alice, amount, deadline);

        vm.prank(alice);
        bank.permitDeposit(amount, deadline, v, r, s);

        console2.log("  Token transfer: alice -> TokenBank:", amount / 1 ether, "DGY");
        console2.log("  Bank balance[alice]:", bank.balanceOf(alice) / 1 ether, "DGY");
        console2.log("  Permit nonce after:", token.nonces(alice));

        assertEq(bank.balanceOf(alice), amount);
        assertEq(bank.totalDeposits(), amount);
        assertEq(token.balanceOf(address(bank)), amount);
        assertEq(token.balanceOf(alice), 700 ether);
        assertEq(token.allowance(alice, address(bank)), 0);
        assertEq(token.nonces(alice), 1);
    }

    function test_RevertWhen_PermitDepositExpired() public {
        uint256 deadline = block.timestamp - 1;
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(alicePk, alice, address(bank), 100 ether, 0, deadline);

        vm.prank(alice);
        vm.expectRevert(TokenBank.PermitFailed.selector);
        bank.permitDeposit(100 ether, deadline, v, r, s);
    }

    function test_RevertWhen_PermitDepositReplayed() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(alicePk, alice, address(bank), 100 ether, 0, deadline);

        vm.startPrank(alice);
        bank.permitDeposit(100 ether, deadline, v, r, s);

        vm.expectRevert(TokenBank.PermitFailed.selector);
        bank.permitDeposit(100 ether, deadline, v, r, s);
        vm.stopPrank();
    }

    function test_RevertWhen_PermitDepositSignatureFromWrongAccount() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(bobPk, alice, address(bank), 100 ether, 0, deadline);

        vm.prank(alice);
        vm.expectRevert(TokenBank.PermitFailed.selector);
        bank.permitDeposit(100 ether, deadline, v, r, s);
    }

    function test_RevertWhen_PermitDepositSpenderIsNotBank() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(alicePk, alice, bob, 100 ether, 0, deadline);

        vm.prank(alice);
        vm.expectRevert(TokenBank.PermitFailed.selector);
        bank.permitDeposit(100 ether, deadline, v, r, s);
    }

    function test_RevertWhen_DepositZero() public {
        vm.prank(alice);
        vm.expectRevert(TokenBank.ZeroAmount.selector);
        bank.deposit(0);
    }

    function test_RevertWhen_WithdrawMoreThanBalance() public {
        vm.startPrank(alice);
        token.approve(address(bank), 100 ether);
        bank.deposit(100 ether);

        vm.expectRevert(TokenBank.InsufficientBalance.selector);
        bank.withdraw(100 ether + 1);
        vm.stopPrank();
    }

    function test_ConstructorRejectsZeroToken() public {
        vm.expectRevert(TokenBank.ZeroAddress.selector);
        new TokenBank(address(0));
    }

    function testFuzz_DepositAndWithdrawAccounting(uint96 rawDeposit, uint96 rawWithdraw) public {
        uint256 depositAmount = bound(uint256(rawDeposit), 1, 1_000 ether);
        vm.startPrank(alice);
        token.approve(address(bank), depositAmount);
        bank.deposit(depositAmount);

        uint256 withdrawAmount = bound(uint256(rawWithdraw), 1, depositAmount);
        bank.withdraw(withdrawAmount);
        vm.stopPrank();

        assertEq(bank.balanceOf(alice), depositAmount - withdrawAmount);
        assertEq(bank.totalDeposits(), depositAmount - withdrawAmount);
        assertEq(token.balanceOf(address(bank)), depositAmount - withdrawAmount);
        assertEq(token.balanceOf(alice), 1_000 ether - depositAmount + withdrawAmount);
    }

    function _signPermit(
        uint256 pk,
        address owner,
        address spender,
        uint256 value,
        uint256 nonce,
        uint256 deadline
    ) internal view returns (uint8 v, bytes32 r, bytes32 s) {
        bytes32 structHash =
            keccak256(abi.encode(PERMIT_TYPEHASH, owner, spender, value, nonce, deadline));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), structHash));
        (v, r, s) = vm.sign(pk, digest);
    }
}