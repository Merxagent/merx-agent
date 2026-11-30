// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Base} from "./Base.sol";
import {MockUSDG} from "./MockUSDG.sol";
import {IUSDG, MerxSplitter} from "../src/MerxSplitter.sol";

/// @notice Drives MerxSplitter with random sequences of settlements, attempts by outsiders and treasury changes.
contract SplitterHandler is Base {
    MockUSDG public token;
    MerxSplitter public splitter;
    address public owner;
    address public operator;

    uint256 public collected; // what payers paid in
    uint256 public paidOut; // what sellers and the treasury received
    uint256 public unauthorizedSettles; // settles by non-operators that went through (must stay 0)
    uint256 public settles;
    uint256 nonceCounter;

    address[] public treasuries;

    constructor(MockUSDG token_, MerxSplitter splitter_, address owner_, address operator_) {
        token = token_;
        splitter = splitter_;
        owner = owner_;
        operator = operator_;
        treasuries.push(splitter_.treasury());
    }

    function _seller(uint256 seed) internal pure returns (address) {
        return address(uint160(0x5E11E0000 + (seed % 7)));
    }

    function _tracked() internal view returns (uint256 total) {
        for (uint256 i; i < 7; ++i) total += token.balanceOf(_seller(i));
        for (uint256 i; i < treasuries.length; ++i) {
            bool seen;
            for (uint256 j; j < i; ++j) if (treasuries[j] == treasuries[i]) seen = true;
            if (!seen) total += token.balanceOf(treasuries[i]);
        }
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

    /// A payer from a pool of keys, funded and signing `value` to the splitter with a fresh nonce.
    function _auth(uint256 pkSeed, uint256 value) internal returns (Auth memory a) {
        uint256 pk = bound(pkSeed, 1, 1000);
        a.from = vm.addr(pk);
        a.value = value;
        a.validAfter = block.timestamp - 1;
        a.validBefore = block.timestamp + 600;
        a.nonce = bytes32(++nonceCounter);
        token.mint(a.from, value);
        (a.v, a.r, a.s) = vm.sign(pk, token.digest(a.from, address(splitter), value, a.validAfter, a.validBefore, a.nonce));
    }

    function settle(uint256 pkSeed, uint256 value, uint256 fee, uint256 sellerSeed) external {
        value = bound(value, 0, 1e24);
        fee = bound(fee, 0, value);
        Auth memory a = _auth(pkSeed, value);
        uint256 before = _tracked();
        vm.prank(operator);
        splitter.settle(a.from, a.value, a.validAfter, a.validBefore, a.nonce, a.v, a.r, a.s, _seller(sellerSeed), fee);
        collected += value;
        paidOut += _tracked() - before;
        settles++;
    }

    function outsiderSettle(address caller, uint256 pkSeed, uint256 value) external {
        if (caller == operator) return;
        Auth memory a = _auth(pkSeed, bound(value, 1, 1e24));
        vm.prank(caller);
        try splitter.settle(a.from, a.value, a.validAfter, a.validBefore, a.nonce, a.v, a.r, a.s, caller, 0) {
            unauthorizedSettles++;
        } catch {}
    }

    function changeTreasury(uint256 seed) external {
        address next = address(uint160(0x7EA50000 + (seed % 3)));
        vm.prank(owner);
        splitter.setTreasury(next);
        treasuries.push(next);
    }
}

contract MerxSplitterInvariantTest is Base {
    SplitterHandler handler;
    MockUSDG token;
    MerxSplitter splitter;

    function setUp() public {
        vm.warp(1_800_000_000);
        token = new MockUSDG();
        splitter = new MerxSplitter(IUSDG(address(token)), address(0xA11CE), address(0x7EA5), address(0x0BE7));
        handler = new SplitterHandler(token, splitter, address(0xA11CE), address(0x0BE7));
    }

    function targetContracts() public view returns (address[] memory t) {
        t = new address[](1);
        t[0] = address(handler);
    }

    /// The splitter never holds USDG between transactions.
    function invariant_holdsNothing() public view {
        assertEq(token.balanceOf(address(splitter)), 0, "splitter balance");
    }

    /// Every unit a payer paid reached a seller or the treasury, no more and no less.
    function invariant_everyUnitArrives() public view {
        assertEq(handler.paidOut(), handler.collected(), "paid out vs collected");
    }

    /// No one but an operator ever settled.
    function invariant_onlyOperatorsSettle() public view {
        assertEq(handler.unauthorizedSettles(), 0, "unauthorized settles");
    }
}
