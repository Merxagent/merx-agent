// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Base, Vm} from "./Base.sol";
import {MockUSDG} from "./MockUSDG.sol";
import {IUSDG, MerxSplitter} from "../src/MerxSplitter.sol";

/// @notice Fuzz tests: every rule of MerxSplitter, checked against thousands of random amounts, fees, keys and callers.
contract MerxSplitterTest is Base {
    MockUSDG token;
    MerxSplitter splitter;
    address owner = address(0xA11CE);
    address treasury = address(0x7EA5);
    address operator = address(0x0BE7);

    function setUp() public {
        token = new MockUSDG();
        splitter = new MerxSplitter(IUSDG(address(token)), owner, treasury, operator);
        vm.warp(1_800_000_000);
    }

    struct Auth {
        address from;
        uint256 value;
        uint256 validAfter;
        uint256 validBefore;
        bytes32 nonce;
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    function _sign(uint256 pk, address to, uint256 value, bytes32 nonce) internal view returns (Auth memory a) {
        a.from = vm.addr(pk);
        a.value = value;
        a.validAfter = block.timestamp - 60;
        a.validBefore = block.timestamp + 600;
        a.nonce = nonce;
        (a.v, a.r, a.s) = vm.sign(pk, token.digest(a.from, to, value, a.validAfter, a.validBefore, nonce));
    }

    function _settle(Auth memory a, address seller, uint256 fee) internal {
        vm.prank(operator);
        splitter.settle(a.from, a.value, a.validAfter, a.validBefore, a.nonce, a.v, a.r, a.s, seller, fee);
    }

    function _key(uint256 seed) internal pure returns (uint256) {
        return bound(seed, 1, SECP256K1_N - 1);
    }

    /// The buyer pays exactly `value`, the seller gets `value - fee`, the treasury `fee`, and nothing stays behind.
    function testFuzz_settleSplitsExactly(uint256 pkSeed, uint256 value, uint256 fee, address seller, bytes32 nonce) public {
        uint256 pk = _key(pkSeed);
        address payer = vm.addr(pk);
        value = bound(value, 0, 1e36);
        fee = bound(fee, 0, value);
        vm.assume(seller != address(0) && seller != address(splitter) && seller != treasury && seller != payer);
        vm.assume(payer != treasury && payer != address(splitter));

        token.mint(payer, value);
        Auth memory a = _sign(pk, address(splitter), value, nonce);
        vm.recordLogs();
        _settle(a, seller, fee);

        assertEq(token.balanceOf(payer), 0, "payer balance");
        assertEq(token.balanceOf(seller), value - fee, "seller balance");
        assertEq(token.balanceOf(treasury), fee, "treasury balance");
        assertEq(token.balanceOf(address(splitter)), 0, "splitter keeps nothing");

        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool found;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(splitter) && logs[i].topics[0] == keccak256("Split(address,address,bytes32,uint256,uint256)")) {
                assertEq(address(uint160(uint256(logs[i].topics[1]))), payer, "Split payer");
                assertEq(address(uint160(uint256(logs[i].topics[2]))), seller, "Split seller");
                assertTrue(logs[i].topics[3] == nonce, "Split nonce");
                (uint256 sellerAmount, uint256 paidFee) = abi.decode(logs[i].data, (uint256, uint256));
                assertEq(sellerAmount, value - fee, "Split sellerAmount");
                assertEq(paidFee, fee, "Split fee");
                found = true;
            }
        }
        assertTrue(found, "Split event emitted");
    }

    /// When the seller is the treasury itself, it still receives the whole payment, once.
    function testFuzz_sellerCanBeTreasury(uint256 pkSeed, uint256 value, uint256 fee) public {
        uint256 pk = _key(pkSeed);
        vm.assume(vm.addr(pk) != treasury);
        value = bound(value, 0, 1e30);
        fee = bound(fee, 0, value);
        token.mint(vm.addr(pk), value);
        _settle(_sign(pk, address(splitter), value, bytes32(0)), treasury, fee);
        assertEq(token.balanceOf(treasury), value, "treasury got everything");
        assertEq(token.balanceOf(address(splitter)), 0, "splitter keeps nothing");
    }

    function testFuzz_feeAboveValueReverts(uint256 pkSeed, uint256 value, uint256 fee) public {
        uint256 pk = _key(pkSeed);
        value = bound(value, 0, 1e30);
        fee = bound(fee, value + 1, type(uint256).max);
        token.mint(vm.addr(pk), value);
        Auth memory a = _sign(pk, address(splitter), value, bytes32(0));
        vm.expectRevert(MerxSplitter.FeeAboveValue.selector);
        _settle(a, address(0x5E11), fee);
    }

    function testFuzz_zeroSellerReverts(uint256 pkSeed, uint256 value) public {
        uint256 pk = _key(pkSeed);
        value = bound(value, 0, 1e30);
        token.mint(vm.addr(pk), value);
        Auth memory a = _sign(pk, address(splitter), value, bytes32(0));
        vm.expectRevert(MerxSplitter.ZeroAddress.selector);
        _settle(a, address(0), 0);
    }

    /// Only an operator can settle: anyone else, with a perfectly valid authorization, is refused.
    function testFuzz_onlyOperatorSettles(address caller, uint256 pkSeed, uint256 value) public {
        vm.assume(caller != operator);
        uint256 pk = _key(pkSeed);
        value = bound(value, 1, 1e30);
        token.mint(vm.addr(pk), value);
        Auth memory a = _sign(pk, address(splitter), value, bytes32(0));
        vm.prank(caller);
        vm.expectRevert(MerxSplitter.NotOperator.selector);
        splitter.settle(a.from, a.value, a.validAfter, a.validBefore, a.nonce, a.v, a.r, a.s, caller, 0);
    }

    /// A removed operator loses the right at once.
    function testFuzz_removedOperatorCannotSettle(uint256 pkSeed, uint256 value) public {
        uint256 pk = _key(pkSeed);
        value = bound(value, 1, 1e30);
        token.mint(vm.addr(pk), value);
        vm.prank(owner);
        splitter.setOperator(operator, false);
        Auth memory a = _sign(pk, address(splitter), value, bytes32(0));
        vm.expectRevert(MerxSplitter.NotOperator.selector);
        _settle(a, address(0x5E11), 0);
    }

    /// One authorization pays once: settling it again reverts and moves nothing.
    function testFuzz_authorizationCannotBeReplayed(uint256 pkSeed, uint256 value, bytes32 nonce) public {
        uint256 pk = _key(pkSeed);
        address payer = vm.addr(pk);
        vm.assume(payer != treasury);
        value = bound(value, 1, 1e30);
        token.mint(payer, value * 2);
        Auth memory a = _sign(pk, address(splitter), value, nonce);
        _settle(a, address(0x5E11), 0);
        vm.expectRevert();
        _settle(a, address(0x5E11), 0);
        assertEq(token.balanceOf(payer), value, "only one payment taken");
    }

    /// A signature from any other key, or for another amount, cannot move the payer's funds.
    function testFuzz_forgedOrAlteredAuthorizationReverts(uint256 pkSeed, uint256 otherSeed, uint256 value, uint256 delta) public {
        uint256 pk = _key(pkSeed);
        uint256 other = _key(otherSeed);
        vm.assume(pk != other);
        value = bound(value, 1, 1e30);
        address payer = vm.addr(pk);
        token.mint(payer, value * 3);

        Auth memory forged = _sign(other, address(splitter), value, bytes32(0));
        forged.from = payer;
        vm.expectRevert();
        _settle(forged, address(0x5E11), 0);

        Auth memory altered = _sign(pk, address(splitter), value, bytes32(0));
        altered.value = value + bound(delta, 1, value);
        vm.expectRevert();
        _settle(altered, address(0x5E11), 0);

        assertEq(token.balanceOf(payer), value * 3, "nothing moved");
    }

    /// An authorization signed to anyone but the splitter cannot be settled through it.
    function testFuzz_authorizationToAnotherRecipientReverts(uint256 pkSeed, uint256 value, address to) public {
        vm.assume(to != address(splitter));
        uint256 pk = _key(pkSeed);
        value = bound(value, 1, 1e30);
        token.mint(vm.addr(pk), value);
        Auth memory a = _sign(pk, to, value, bytes32(0));
        vm.expectRevert();
        _settle(a, address(0x5E11), 0);
    }

    /// If the token delivers less than authorized, the whole settlement reverts instead of splitting a shortfall.
    function testFuzz_shortDeliveryReverts(uint256 pkSeed, uint256 value, uint256 bps) public {
        uint256 pk = _key(pkSeed);
        value = bound(value, 10_000, 1e30);
        token.setSkimBps(bound(bps, 1, 10_000));
        token.mint(vm.addr(pk), value);
        Auth memory a = _sign(pk, address(splitter), value, bytes32(0));
        vm.expectRevert(MerxSplitter.AmountMismatch.selector);
        _settle(a, address(0x5E11), 0);
    }

    function test_transferReturningFalseReverts() public {
        uint256 pk = 0xB0B;
        token.mint(vm.addr(pk), 1e6);
        token.setTransferReturnsFalse(true);
        Auth memory a = _sign(pk, address(splitter), 1e6, bytes32(0));
        vm.expectRevert(MerxSplitter.TransferFailed.selector);
        _settle(a, address(0x5E11), 1e5);
    }

    /// Every admin function is the owner's alone.
    function testFuzz_onlyOwnerAdministers(address caller, address target, uint256 amount) public {
        vm.assume(caller != owner);
        vm.startPrank(caller);
        vm.expectRevert(MerxSplitter.NotOwner.selector);
        splitter.setOperator(target, true);
        vm.expectRevert(MerxSplitter.NotOwner.selector);
        splitter.setTreasury(target);
        vm.expectRevert(MerxSplitter.NotOwner.selector);
        splitter.transferOwnership(target);
        vm.expectRevert(MerxSplitter.NotOwner.selector);
        splitter.rescue(target, amount);
        vm.stopPrank();
        assertEq(splitter.owner(), owner, "owner unchanged");
        assertEq(splitter.treasury(), treasury, "treasury unchanged");
        assertTrue(!splitter.isOperator(target) || target == operator, "no operator added");
    }

    function test_zeroAddressesRejected() public {
        vm.startPrank(owner);
        vm.expectRevert(MerxSplitter.ZeroAddress.selector);
        splitter.setTreasury(address(0));
        vm.expectRevert(MerxSplitter.ZeroAddress.selector);
        splitter.transferOwnership(address(0));
        vm.stopPrank();
        IUSDG t = IUSDG(address(token));
        vm.expectRevert(MerxSplitter.ZeroAddress.selector);
        new MerxSplitter(IUSDG(address(0)), owner, treasury, operator);
        vm.expectRevert(MerxSplitter.ZeroAddress.selector);
        new MerxSplitter(t, address(0), treasury, operator);
        vm.expectRevert(MerxSplitter.ZeroAddress.selector);
        new MerxSplitter(t, owner, address(0), operator);
        vm.expectRevert(MerxSplitter.ZeroAddress.selector);
        new MerxSplitter(t, owner, treasury, address(0));
    }

    /// USDG sent to the splitter outside settle can be returned by the owner, and only what is there.
    function testFuzz_rescueReturnsStrayFunds(uint256 amount, uint256 take, address to) public {
        vm.assume(to != address(0) && to != address(splitter));
        amount = bound(amount, 0, 1e30);
        take = bound(take, 0, amount);
        token.mint(address(splitter), amount);
        uint256 before = token.balanceOf(to);
        vm.prank(owner);
        splitter.rescue(to, take);
        assertEq(token.balanceOf(to) - before, take, "rescued amount");
        assertEq(token.balanceOf(address(splitter)), amount - take, "rest stays");
        vm.prank(owner);
        vm.expectRevert();
        splitter.rescue(to, amount - take + 1);
    }

    /// A new owner takes over every admin right, and the old owner keeps none.
    function testFuzz_ownershipTransfer(address next) public {
        vm.assume(next != address(0) && next != owner);
        vm.prank(owner);
        splitter.transferOwnership(next);
        assertEq(splitter.owner(), next, "new owner");
        vm.prank(owner);
        vm.expectRevert(MerxSplitter.NotOwner.selector);
        splitter.setTreasury(owner);
        vm.prank(next);
        splitter.setTreasury(next);
        assertEq(splitter.treasury(), next, "new owner administers");
    }
}
