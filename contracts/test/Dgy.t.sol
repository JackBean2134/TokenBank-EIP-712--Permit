// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {console2} from "forge-std/console2.sol";
import {Dgy} from "../src/Dgy.sol";

contract DgyTest is Test {
    Dgy internal token;

    address internal alice;
    address internal spender = makeAddr("spender");
    address internal carol = makeAddr("carol");
    uint256 internal alicePk = 0xA11CE;

    uint256 internal constant PERMIT_AMOUNT = 250 ether;
    bytes32 internal constant PERMIT_TYPEHASH =
        keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)");

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    function setUp() public {
        token = new Dgy();
        alice = vm.addr(alicePk);
        vm.warp(1_800_000_000);
    }

    function test_MetadataAndInitialSupply() public view {
        assertEq(token.name(), "Dgy Token");
        assertEq(token.symbol(), "DGY");
        assertEq(token.decimals(), 18);
        assertEq(token.totalSupply(), token.INITIAL_SUPPLY());
        assertEq(token.balanceOf(address(this)), token.INITIAL_SUPPLY());
        assertEq(token.owner(), address(this));
        assertTrue(token.DOMAIN_SEPARATOR() != bytes32(0));
    }

    function test_OwnerCanMint() public {
        vm.expectEmit(true, false, false, true, address(token));
        emit Transfer(address(0), alice, 100 ether);

        token.mint(alice, 100 ether);

        assertEq(token.balanceOf(alice), 100 ether);
        assertEq(token.totalSupply(), token.INITIAL_SUPPLY() + 100 ether);
    }

    function test_RevertWhen_NonOwnerMints() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(bytes4(keccak256("OwnableUnauthorizedAccount(address)")), alice));
        token.mint(alice, 1 ether);
    }

    function test_RevertWhen_MaxSupplyExceeded() public {
        uint256 remaining = token.MAX_SUPPLY() - token.totalSupply();
        vm.expectRevert(Dgy.MaxSupplyExceeded.selector);
        token.mint(alice, remaining + 1);
    }

    function test_RevertWhen_MintToZeroAddress() public {
        vm.expectRevert(Dgy.ZeroAddress.selector);
        token.mint(address(0), 1 ether);
    }

    function test_PermitApprovesOffChainAndTransfers() public {
        token.mint(alice, 500 ether);
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(alicePk, alice, spender, PERMIT_AMOUNT, 0, deadline);

        console2.log("EIP-2612 Permit signature (off-chain)");
        console2.log("  owner  :", alice);
        console2.log("  spender:", spender);
        console2.log("  value  :", PERMIT_AMOUNT / 1 ether, "DGY");
        console2.log("  nonce  :", token.nonces(alice));

        vm.expectEmit(true, true, false, true, address(token));
        emit Approval(alice, spender, PERMIT_AMOUNT);
        token.permit(alice, spender, PERMIT_AMOUNT, deadline, v, r, s);

        assertEq(token.allowance(alice, spender), PERMIT_AMOUNT);
        assertEq(token.nonces(alice), 1);

        vm.prank(spender);
        token.transferFrom(alice, carol, 90 ether);

        console2.log("Token transfer via permit allowance:");
        console2.log("  from :", alice);
        console2.log("  to   :", carol);
        console2.log("  value:", uint256(90 ether) / 1 ether, "DGY");

        assertEq(token.balanceOf(carol), 90 ether);
        assertEq(token.allowance(alice, spender), PERMIT_AMOUNT - 90 ether);
    }

    function test_RevertWhen_PermitExpired() public {
        uint256 deadline = block.timestamp - 1;
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(alicePk, alice, spender, PERMIT_AMOUNT, 0, deadline);

        vm.expectRevert();
        token.permit(alice, spender, PERMIT_AMOUNT, deadline, v, r, s);
    }

    function test_RevertWhen_PermitReplayed() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(alicePk, alice, spender, PERMIT_AMOUNT, 0, deadline);
        token.permit(alice, spender, PERMIT_AMOUNT, deadline, v, r, s);

        vm.expectRevert();
        token.permit(alice, spender, PERMIT_AMOUNT, deadline, v, r, s);
    }

    function test_RevertWhen_PermitSignedByWrongAccount() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(0xBAD, alice, spender, PERMIT_AMOUNT, 0, deadline);

        vm.expectRevert();
        token.permit(alice, spender, PERMIT_AMOUNT, deadline, v, r, s);
    }

    function testFuzz_PermitAmount(uint128 rawAmount) public {
        token.mint(alice, 500 ether);
        uint256 amount = bound(uint256(rawAmount), 1, token.balanceOf(alice));
        uint256 deadline = block.timestamp + 1 days;
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(alicePk, alice, spender, amount, 0, deadline);

        token.permit(alice, spender, amount, deadline, v, r, s);
        assertEq(token.allowance(alice, spender), amount);
    }

    function _signPermit(
        uint256 pk,
        address owner,
        address spender_,
        uint256 value,
        uint256 nonce,
        uint256 deadline
    ) internal view returns (uint8 v, bytes32 r, bytes32 s) {
        bytes32 structHash =
            keccak256(abi.encode(PERMIT_TYPEHASH, owner, spender_, value, nonce, deadline));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), structHash));
        (v, r, s) = vm.sign(pk, digest);
    }
}