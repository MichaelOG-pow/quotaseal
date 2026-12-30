// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import { euint64 } from "@fhevm/solidity/lib/FHE.sol";

/// @title IERC7984Minimal
/// @notice Minimal interface for Zama ERC-7984 confidential tokens (such as cUSDCMock on BSC Testnet).
interface IERC7984Minimal {
    function confidentialTransfer(address to, euint64 amount) external returns (euint64 transferred);
    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (euint64 transferred);
    function confidentialBalanceOf(address account) external view returns (euint64);
    function setOperator(address operator, uint48 until) external;
    function isOperator(address holder, address spender) external view returns (bool);
    function decimals() external view returns (uint8);
}
