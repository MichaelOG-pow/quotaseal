// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import { FHE, euint64, ebool, externalEuint64 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaBscConfig } from "@fhevm/solidity/config/ZamaConfig.sol";
import { IERC7984Minimal } from "./IERC7984Minimal.sol";

/// @title MockConfidentialUSDC
/// @notice Local FHEVM mock of Zama's ERC-7984 cUSDCMock (6 decimals) for Hardhat mock-mode tests.
/// @dev Mirrors ERC-7984 silent-zero transfer semantics: an over-balance transfer transfers encrypted 0.
contract MockConfidentialUSDC is ZamaBscConfig, IERC7984Minimal {
    string public constant name = "Confidential USDC (Local Mock)";
    string public constant symbol = "cUSDCMock";

    mapping(address => euint64) private _balances;
    mapping(address => mapping(address => uint48)) private _operators;

    event ConfidentialTransfer(address indexed from, address indexed to, euint64 indexed amount);

    error UnauthorizedOperator(address holder, address spender);

    function decimals() external pure override returns (uint8) {
        return 6;
    }

    function mintClear(address to, uint64 clearAmount) external {
        euint64 amt = FHE.asEuint64(clearAmount);
        _credit(to, amt);
    }

    function mintEncrypted(address to, externalEuint64 encAmount, bytes calldata inputProof) external {
        euint64 amt = FHE.fromExternal(encAmount, inputProof);
        _credit(to, amt);
    }

    function confidentialBalanceOf(address account) external view override returns (euint64) {
        return _balances[account];
    }

    function setOperator(address operator, uint48 until) external override {
        _operators[msg.sender][operator] = until;
    }

    function isOperator(address holder, address spender) public view override returns (bool) {
        return holder == spender || _operators[holder][spender] >= uint48(block.timestamp);
    }

    function confidentialTransfer(address to, euint64 amount) external override returns (euint64 transferred) {
        require(FHE.isSenderAllowed(amount), "SenderNotAllowedOnCiphertext");
        return _transfer(msg.sender, to, amount);
    }

    function confidentialTransferFrom(
        address from,
        address to,
        euint64 amount
    ) external override returns (euint64 transferred) {
        if (!isOperator(from, msg.sender)) {
            revert UnauthorizedOperator(from, msg.sender);
        }
        require(FHE.isSenderAllowed(amount), "SenderNotAllowedOnCiphertext");
        return _transfer(from, to, amount);
    }

    function _credit(address to, euint64 amt) internal {
        euint64 current = _balances[to];
        euint64 next = FHE.isInitialized(current) ? FHE.add(current, amt) : amt;
        _balances[to] = next;
        FHE.allowThis(next);
        FHE.allow(next, to);
        emit ConfidentialTransfer(address(0), to, amt);
    }

    function _transfer(address from, address to, euint64 amount) internal returns (euint64 transferred) {
        euint64 fromBal = _balances[from];
        if (!FHE.isInitialized(fromBal)) {
            fromBal = FHE.asEuint64(0);
        }
        ebool hasEnough = FHE.le(amount, fromBal);
        transferred = FHE.select(hasEnough, amount, FHE.asEuint64(0));

        euint64 nextFrom = FHE.sub(fromBal, transferred);
        _balances[from] = nextFrom;
        FHE.allowThis(nextFrom);
        FHE.allow(nextFrom, from);

        euint64 toBal = _balances[to];
        euint64 nextTo = FHE.isInitialized(toBal) ? FHE.add(toBal, transferred) : transferred;
        _balances[to] = nextTo;
        FHE.allowThis(nextTo);
        FHE.allow(nextTo, to);

        FHE.allowThis(transferred);
        FHE.allow(transferred, msg.sender);
        FHE.allow(transferred, from);
        FHE.allow(transferred, to);
        emit ConfidentialTransfer(from, to, transferred);
    }
}
