// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title MerxRegistry
/// @notice Public on-chain record of the Merx Agent market (merxagent.com): agents listed for sale and paid calls that
///         settled in USDG on Robinhood Chain. It holds no funds and moves no tokens; it only emits events, so anyone
///         can rebuild the market's history from the chain.
/// @dev The owner (the market's pay-to wallet) decides which addresses may record. Recorders batch entries to save gas.
contract MerxRegistry {
    /// @notice An agent was listed on the market. `listingId` is the market's listing id, hashed.
    event AgentListed(bytes32 indexed listingId, address indexed owner, uint256 priceUnits, string endpoint);
    /// @notice A listing was removed by its owner or because its endpoint stopped answering.
    event AgentRemoved(bytes32 indexed listingId);
    /// @notice A paid call settled. `paymentTx` is the hash of the USDG transfer that paid for it.
    event CallSettled(bytes32 indexed skill, address indexed payer, address indexed payTo, uint256 amount, bytes32 paymentTx);

    event RecorderSet(address indexed recorder, bool allowed);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error NotOwner();
    error NotRecorder();
    error LengthMismatch();

    address public owner;
    mapping(address => bool) public isRecorder;

    constructor(address owner_, address recorder_) {
        owner = owner_;
        emit OwnershipTransferred(address(0), owner_);
        isRecorder[recorder_] = true;
        emit RecorderSet(recorder_, true);
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyRecorder() {
        if (!isRecorder[msg.sender]) revert NotRecorder();
        _;
    }

    function setRecorder(address recorder, bool allowed) external onlyOwner {
        isRecorder[recorder] = allowed;
        emit RecorderSet(recorder, allowed);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    function recordListing(bytes32 listingId, address listingOwner, uint256 priceUnits, string calldata endpoint) external onlyRecorder {
        emit AgentListed(listingId, listingOwner, priceUnits, endpoint);
    }

    function recordRemoval(bytes32 listingId) external onlyRecorder {
        emit AgentRemoved(listingId);
    }

    /// @notice Records several settled calls in one transaction.
    function recordCalls(
        bytes32[] calldata skills,
        address[] calldata payers,
        address[] calldata payTos,
        uint256[] calldata amounts,
        bytes32[] calldata paymentTxs
    ) external onlyRecorder {
        uint256 n = skills.length;
        if (payers.length != n || payTos.length != n || amounts.length != n || paymentTxs.length != n) revert LengthMismatch();
        for (uint256 i; i < n; ++i) {
            emit CallSettled(skills[i], payers[i], payTos[i], amounts[i], paymentTxs[i]);
        }
    }
}
