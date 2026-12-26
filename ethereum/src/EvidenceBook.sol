// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @title EvidenceBook — synthetic two-party evidence, no custody or lending
/// @notice The lender submits a salted commitment to an off-chain record. A separate
///         reconciler checks its local cash ledger and confirms the same digest.
///         This does not establish the truth or enforceability of either party's ledger.
contract EvidenceBook {
    address public immutable lender;
    address public immutable reconciler;
    mapping(bytes32 => bool) public pending;
    mapping(bytes32 => bool) public accepted;
    uint256 public count;

    event Submitted(bytes32 indexed digest);
    event Cancelled(bytes32 indexed digest);
    event Recorded(bytes32 indexed digest, uint256 sequence);

    error Forbidden();
    error InvalidRole();
    error InvalidDigest();
    error Duplicate();
    error Unknown();

    constructor(address checker) {
        if (checker == address(0) || checker == msg.sender) revert InvalidRole();
        lender = msg.sender;
        reconciler = checker;
    }

    function submit(bytes32 digest) external {
        if (msg.sender != lender) revert Forbidden();
        if (digest == bytes32(0)) revert InvalidDigest();
        if (pending[digest] || accepted[digest]) revert Duplicate();
        pending[digest] = true;
        emit Submitted(digest);
    }

    function cancel(bytes32 digest) external {
        if (msg.sender != lender) revert Forbidden();
        if (!pending[digest]) revert Unknown();
        delete pending[digest];
        emit Cancelled(digest);
    }

    function confirm(bytes32 digest) external {
        if (msg.sender != reconciler) revert Forbidden();
        if (!pending[digest]) revert Unknown();
        delete pending[digest];
        accepted[digest] = true;
        emit Recorded(digest, ++count);
    }
}
