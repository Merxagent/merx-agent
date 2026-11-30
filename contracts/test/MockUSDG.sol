// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice A test stand-in for USDG: an ERC-20 with EIP-3009 transferWithAuthorization, checking real EIP-712
///         signatures (domain "Global Dollar", version "1", as on Robinhood Chain), the validity window and nonces.
///         Two switches simulate a token that delivers less than asked, or whose transfer returns false.
contract MockUSDG {
    bytes32 public constant TRANSFER_WITH_AUTHORIZATION_TYPEHASH =
        keccak256("TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)");

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(bytes32 => bool)) public authorizationState;
    uint256 public totalSupply;

    /// @dev Basis points kept back from every transfer, to simulate short delivery.
    uint256 public skimBps;
    bool public transferReturnsFalse;

    function DOMAIN_SEPARATOR() public view returns (bytes32) {
        return keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("Global Dollar"),
                keccak256("1"),
                block.chainid,
                address(this)
            )
        );
    }

    function mint(address to, uint256 value) external {
        balanceOf[to] += value;
        totalSupply += value;
    }

    function setSkimBps(uint256 bps) external {
        skimBps = bps;
    }

    function setTransferReturnsFalse(bool on) external {
        transferReturnsFalse = on;
    }

    function digest(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce) public view returns (bytes32) {
        bytes32 structHash = keccak256(abi.encode(TRANSFER_WITH_AUTHORIZATION_TYPEHASH, from, to, value, validAfter, validBefore, nonce));
        return keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR(), structHash));
    }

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
    ) external {
        require(block.timestamp > validAfter, "authorization is not yet valid");
        require(block.timestamp < validBefore, "authorization is expired");
        require(!authorizationState[from][nonce], "authorization is used");
        address signer = ecrecover(digest(from, to, value, validAfter, validBefore, nonce), v, r, s);
        require(signer != address(0) && signer == from, "invalid signature");
        authorizationState[from][nonce] = true;
        _move(from, to, value);
    }

    function transfer(address to, uint256 value) external returns (bool) {
        if (transferReturnsFalse) return false;
        _move(msg.sender, to, value);
        return true;
    }

    function _move(address from, address to, uint256 value) private {
        require(balanceOf[from] >= value, "transfer amount exceeds balance");
        uint256 skim = (value * skimBps) / 10_000;
        balanceOf[from] -= value;
        balanceOf[to] += value - skim;
        totalSupply -= skim;
    }
}
