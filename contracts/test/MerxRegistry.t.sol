// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Base, Vm} from "./Base.sol";
import {MerxRegistry} from "../src/MerxRegistry.sol";

/// @notice Fuzz tests: MerxRegistry records exactly what a recorder sends, and only a recorder can record.
contract MerxRegistryTest is Base {
    MerxRegistry registry;
    address owner = address(0xA11CE);
    address recorder = address(0x7EC0);

    bytes32 constant CALL_SETTLED = keccak256("CallSettled(bytes32,address,address,uint256,bytes32)");
    bytes32 constant AGENT_LISTED = keccak256("AgentListed(bytes32,address,uint256,string)");

    function setUp() public {
        registry = new MerxRegistry(owner, recorder);
    }

    function _calls(uint256 n, uint256 seed)
        internal
        pure
        returns (bytes32[] memory skills, address[] memory payers, address[] memory payTos, uint256[] memory amounts, bytes32[] memory txs)
    {
        skills = new bytes32[](n);
        payers = new address[](n);
        payTos = new address[](n);
        amounts = new uint256[](n);
        txs = new bytes32[](n);
        for (uint256 i; i < n; ++i) {
            bytes32 h = keccak256(abi.encode(seed, i));
            skills[i] = h;
            payers[i] = address(uint160(uint256(h)));
            payTos[i] = address(uint160(uint256(h) >> 8));
            amounts[i] = uint256(h) % 1e30;
            txs[i] = keccak256(abi.encode(h));
        }
    }

    /// A batch of any size records one event per call, each with exactly the values sent, in order.
    function testFuzz_recordCallsEmitsEachCall(uint256 n, uint256 seed) public {
        n = bound(n, 0, 60);
        (bytes32[] memory skills, address[] memory payers, address[] memory payTos, uint256[] memory amounts, bytes32[] memory txs) = _calls(n, seed);
        vm.recordLogs();
        vm.prank(recorder);
        registry.recordCalls(skills, payers, payTos, amounts, txs);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(logs.length, n, "one event per call");
        for (uint256 i; i < n; ++i) {
            assertTrue(logs[i].topics[0] == CALL_SETTLED, "event type");
            assertTrue(logs[i].topics[1] == skills[i], "skill");
            assertEq(address(uint160(uint256(logs[i].topics[2]))), payers[i], "payer");
            assertEq(address(uint160(uint256(logs[i].topics[3]))), payTos[i], "payTo");
            (uint256 amount, bytes32 paymentTx) = abi.decode(logs[i].data, (uint256, bytes32));
            assertEq(amount, amounts[i], "amount");
            assertTrue(paymentTx == txs[i], "paymentTx");
        }
    }

    /// Arrays of different lengths are refused as a whole, whichever one is off.
    function testFuzz_lengthMismatchReverts(uint256 n, uint256 which, uint256 off) public {
        n = bound(n, 0, 20);
        uint256 m = bound(off, 0, 20);
        vm.assume(m != n);
        bytes32[] memory a = new bytes32[](which % 5 == 0 ? m : n);
        address[] memory b = new address[](which % 5 == 1 ? m : n);
        address[] memory c = new address[](which % 5 == 2 ? m : n);
        uint256[] memory d = new uint256[](which % 5 == 3 ? m : n);
        bytes32[] memory e = new bytes32[](which % 5 == 4 ? m : n);
        vm.prank(recorder);
        vm.expectRevert(MerxRegistry.LengthMismatch.selector);
        registry.recordCalls(a, b, c, d, e);
    }

    /// A listing is recorded with exactly its id, owner, price and endpoint, whatever the endpoint text.
    function testFuzz_recordListing(bytes32 id, address listingOwner, uint256 price, string calldata endpoint) public {
        vm.recordLogs();
        vm.prank(recorder);
        registry.recordListing(id, listingOwner, price, endpoint);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(logs.length, 1, "one event");
        assertTrue(logs[0].topics[0] == AGENT_LISTED && logs[0].topics[1] == id, "listing id");
        assertEq(address(uint160(uint256(logs[0].topics[2]))), listingOwner, "owner");
        (uint256 p, string memory ep) = abi.decode(logs[0].data, (uint256, string));
        assertEq(p, price, "price");
        assertTrue(keccak256(bytes(ep)) == keccak256(bytes(endpoint)), "endpoint");
    }

    /// Nobody but a recorder can write to the registry.
    function testFuzz_onlyRecorderRecords(address caller, bytes32 id) public {
        vm.assume(caller != recorder);
        (bytes32[] memory s, address[] memory p, address[] memory t, uint256[] memory a, bytes32[] memory x) = _calls(1, uint256(id));
        vm.startPrank(caller);
        vm.expectRevert(MerxRegistry.NotRecorder.selector);
        registry.recordListing(id, caller, 1, "https://x");
        vm.expectRevert(MerxRegistry.NotRecorder.selector);
        registry.recordRemoval(id);
        vm.expectRevert(MerxRegistry.NotRecorder.selector);
        registry.recordCalls(s, p, t, a, x);
        vm.stopPrank();
    }

    /// Nobody but the owner can add recorders or hand over ownership; a removed recorder is refused at once.
    function testFuzz_onlyOwnerAdministers(address caller, address target) public {
        vm.assume(caller != owner);
        vm.startPrank(caller);
        vm.expectRevert(MerxRegistry.NotOwner.selector);
        registry.setRecorder(target, true);
        vm.expectRevert(MerxRegistry.NotOwner.selector);
        registry.transferOwnership(target);
        vm.stopPrank();
        assertEq(registry.owner(), owner, "owner unchanged");

        vm.prank(owner);
        registry.setRecorder(recorder, false);
        vm.prank(recorder);
        vm.expectRevert(MerxRegistry.NotRecorder.selector);
        registry.recordRemoval(bytes32(0));
    }
}
