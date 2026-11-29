// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice The parts of USDG (EIP-3009) the splitter uses.
interface IUSDG {
    function transferWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external;

    function transfer(address to, uint256 value) external returns (bool);

    function balanceOf(address account) external view returns (uint256);
}

/// @title MerxSplitter
/// @notice Splits one buyer payment for an agent hosted by Merx Agent (merxagent.com) in a single transaction: the
///         seller's share goes to the seller and the cost of the skills the agent used goes to the Merx treasury.
///         The buyer signs an ordinary USDG transfer authorization to this contract; nothing is held afterwards.
/// @dev Only operators (the Merx relayer) may settle, because the split is chosen by the market, not by the signature.
///      `rescue` exists only for USDG sent here outside `settle`, for example an authorization submitted directly.
contract MerxSplitter {
    IUSDG public immutable token;
    address public owner;
    address public treasury;
    mapping(address => bool) public isOperator;

    /// @notice One settled, split payment. `nonce` is the buyer's EIP-3009 authorization nonce.
    event Split(address indexed payer, address indexed seller, bytes32 indexed nonce, uint256 sellerAmount, uint256 fee);
    event OperatorSet(address indexed operator, bool allowed);
    event TreasurySet(address indexed treasury);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event Rescued(address indexed to, uint256 amount);

    error NotOwner();
    error NotOperator();
    error ZeroAddress();
    error FeeAboveValue();
    error AmountMismatch();
    error TransferFailed();

    constructor(IUSDG token_, address owner_, address treasury_, address operator_) {
        if (address(token_) == address(0) || owner_ == address(0) || treasury_ == address(0) || operator_ == address(0)) revert ZeroAddress();
        token = token_;
        owner = owner_;
        treasury = treasury_;
        isOperator[operator_] = true;
        emit OwnershipTransferred(address(0), owner_);
        emit TreasurySet(treasury_);
        emit OperatorSet(operator_, true);
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyOperator() {
        if (!isOperator[msg.sender]) revert NotOperator();
        _;
    }

    /// @notice Collects `value` from `from` with their signed authorization, then pays `value - fee` to `seller` and
    ///         `fee` to the treasury. Reverts as a whole if any step fails, so a payment is never left half split.
    function settle(
        address from,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s,
        address seller,
        uint256 fee
    ) external onlyOperator {
        if (seller == address(0)) revert ZeroAddress();
        if (fee > value) revert FeeAboveValue();

        uint256 before = token.balanceOf(address(this));
        token.transferWithAuthorization(from, address(this), value, validAfter, validBefore, nonce, v, r, s);
        if (token.balanceOf(address(this)) - before != value) revert AmountMismatch();

        uint256 sellerAmount = value - fee;
        if (sellerAmount > 0) _send(seller, sellerAmount);
        if (fee > 0) _send(treasury, fee);
        emit Split(from, seller, nonce, sellerAmount, fee);
    }

    function setOperator(address operator, bool allowed) external onlyOwner {
        isOperator[operator] = allowed;
        emit OperatorSet(operator, allowed);
    }

    function setTreasury(address treasury_) external onlyOwner {
        if (treasury_ == address(0)) revert ZeroAddress();
        treasury = treasury_;
        emit TreasurySet(treasury_);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    /// @notice Returns USDG that reached this contract outside `settle`. `settle` itself never leaves a balance behind.
    function rescue(address to, uint256 amount) external onlyOwner {
        _send(to, amount);
        emit Rescued(to, amount);
    }

    function _send(address to, uint256 amount) private {
        if (!token.transfer(to, amount)) revert TransferFailed();
    }
}
