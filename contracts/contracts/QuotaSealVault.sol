// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import { FHE, euint64, ebool, externalEuint64 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaBscConfig } from "@fhevm/solidity/config/ZamaConfig.sol";
import { IERC7984Minimal } from "./IERC7984Minimal.sol";

/// @title QuotaSealVault
/// @notice Confidential AI-agent spending vault on BNB Smart Chain powered by Zama FHEVM.
/// @dev Enforces an encrypted monthly budget AND encrypted per-provider spending caps in cUSDC
///      (ERC-7984). Over-budget or over-cap payments silently settle to encrypted 0 while recording
///      an explicit encrypted boolean flag (paid) and encrypted settledAmount so authorized roles
///      can unambiguously distinguish settled payments from silent-zero rejections.
contract QuotaSealVault is ZamaBscConfig {
    struct ProviderConfig {
        string name;
        string category;
        bool active;
        bool exists;
        euint64 monthlyCap;
        uint256 spentCycle;
        euint64 cycleSpent;
    }

    struct PaymentRecord {
        uint256 id;
        uint256 cycle;
        address provider;
        uint64 timestamp;
        bytes32 memoHash;
        string memoTag;
        euint64 requestedAmount;
        euint64 settledAmount;
        ebool paid;
        euint64 remainingBudgetAfter;
        euint64 remainingProviderCapAfter;
    }

    IERC7984Minimal public immutable token;
    address public owner;
    address public agent;

    uint256 public currentCycle;
    euint64 private _monthlyBudget;
    euint64 private _monthlySpent;
    bool public budgetInitialized;

    // Time-limited compliance auditor
    address public auditor;
    uint64 public auditorExpiresAt;

    address[] private _providerList;
    mapping(address => ProviderConfig) private _providers;

    PaymentRecord[] private _payments;
    mapping(address => uint256[]) private _providerPaymentIds;

    event AgentUpdated(address indexed previousAgent, address indexed newAgent);
    event MonthlyBudgetSet(uint256 indexed cycle);
    event CycleRolledOver(uint256 indexed newCycle);
    event ProviderConfigured(address indexed provider, string name, string category, bool active);
    event ConfidentialPaymentProcessed(
        uint256 indexed paymentId,
        uint256 indexed cycle,
        address indexed provider,
        string memoTag,
        bytes32 memoHash,
        uint64 timestamp
    );
    event AuditorGranted(address indexed auditor, uint64 expiresAt, uint256 paymentsShared);
    event AuditorRevoked(address indexed previousAuditor);

    error OnlyOwner();
    error OnlyAgentOrOwner();
    error InvalidAddress();
    error BudgetNotSet();
    error ProviderNotActive(address provider);
    error InvalidDuration();
    error UnauthorizedRole();
    error AuditorAccessExpired();
    error PaymentNotFound(uint256 paymentId);

    modifier onlyOwner() {
        if (msg.sender != owner) revert OnlyOwner();
        _;
    }

    modifier onlyAgentOrOwner() {
        if (msg.sender != agent && msg.sender != owner) revert OnlyAgentOrOwner();
        _;
    }

    constructor(address tokenAddress, address initialAgent) {
        if (tokenAddress == address(0) || initialAgent == address(0)) revert InvalidAddress();
        token = IERC7984Minimal(tokenAddress);
        owner = msg.sender;
        agent = initialAgent;
        currentCycle = 1;

        _monthlySpent = FHE.asEuint64(0);
        FHE.allowThis(_monthlySpent);
        FHE.allow(_monthlySpent, owner);
    }

    /// @notice Update the authorized autonomous AI agent address.
    function setAgent(address newAgent) external onlyOwner {
        if (newAgent == address(0)) revert InvalidAddress();
        address prev = agent;
        agent = newAgent;
        emit AgentUpdated(prev, newAgent);
    }

    /// @notice Set or update the encrypted monthly budget (in cUSDC base units, 6 decimals).
    function setMonthlyBudget(externalEuint64 encBudget, bytes calldata inputProof) external onlyOwner {
        euint64 budget = FHE.fromExternal(encBudget, inputProof);
        _monthlyBudget = budget;
        budgetInitialized = true;

        FHE.allowThis(_monthlyBudget);
        FHE.allow(_monthlyBudget, owner);
        if (_isAuditorActive()) {
            FHE.allow(_monthlyBudget, auditor);
        }
        emit MonthlyBudgetSet(currentCycle);
    }

    /// @notice Register or update a US data/API provider with an encrypted per-cycle cap.
    function configureProvider(
        address provider,
        string calldata name,
        string calldata category,
        bool active,
        externalEuint64 encMonthlyCap,
        bytes calldata inputProof
    ) external onlyOwner {
        if (provider == address(0)) revert InvalidAddress();
        euint64 cap = FHE.fromExternal(encMonthlyCap, inputProof);

        ProviderConfig storage cfg = _providers[provider];
        if (!cfg.exists) {
            cfg.exists = true;
            _providerList.push(provider);
            cfg.spentCycle = currentCycle;
            cfg.cycleSpent = FHE.asEuint64(0);
            FHE.allowThis(cfg.cycleSpent);
            FHE.allow(cfg.cycleSpent, owner);
        }
        cfg.name = name;
        cfg.category = category;
        cfg.active = active;
        cfg.monthlyCap = cap;

        FHE.allowThis(cfg.monthlyCap);
        FHE.allow(cfg.monthlyCap, owner);
        if (_isAuditorActive()) {
            FHE.allow(cfg.monthlyCap, auditor);
        }
        emit ProviderConfigured(provider, name, category, active);
    }

    /// @notice Start a fresh monthly budget cycle, resetting encrypted spent counters with fresh handles.
    function startNewCycle(externalEuint64 encNewBudget, bytes calldata inputProof) external onlyOwner {
        currentCycle += 1;
        euint64 budget = FHE.fromExternal(encNewBudget, inputProof);
        _monthlyBudget = budget;
        _monthlySpent = FHE.asEuint64(0);
        budgetInitialized = true;

        FHE.allowThis(_monthlyBudget);
        FHE.allow(_monthlyBudget, owner);
        FHE.allowThis(_monthlySpent);
        FHE.allow(_monthlySpent, owner);

        if (_isAuditorActive()) {
            FHE.allow(_monthlyBudget, auditor);
            FHE.allow(_monthlySpent, auditor);
        }
        emit CycleRolledOver(currentCycle);
    }

    /// @notice Execute a confidential payment from the vault to a registered provider.
    /// @dev Homomorphically checks:
    ///      (1) reqAmount <= (_monthlyBudget - _monthlySpent)
    ///      (2) reqAmount <= (provider.monthlyCap - provider.cycleSpent)
    ///      If either check fails, encrypted 0 is transferred via ERC-7984 and paid = encrypted false.
    ///      If the vault itself lacks sufficient cUSDC balance, ERC-7984 also transfers encrypted 0,
    ///      and paid = FHE.gt(actualTransferred, 0) accurately reflects whether funds moved.
    function executeConfidentialPayment(
        address provider,
        externalEuint64 encAmount,
        bytes calldata inputProof,
        string calldata memoTag,
        bytes32 memoHash
    ) external onlyAgentOrOwner returns (uint256 paymentId) {
        if (!budgetInitialized) revert BudgetNotSet();
        ProviderConfig storage cfg = _providers[provider];
        if (!cfg.exists || !cfg.active) revert ProviderNotActive(provider);

        // Reset provider cycle counter lazily if we rolled into a new cycle
        if (cfg.spentCycle != currentCycle) {
            cfg.spentCycle = currentCycle;
            cfg.cycleSpent = FHE.asEuint64(0);
            FHE.allowThis(cfg.cycleSpent);
            FHE.allow(cfg.cycleSpent, owner);
        }

        euint64 reqAmount = FHE.fromExternal(encAmount, inputProof);
        euint64 zero = FHE.asEuint64(0);

        // Safe encrypted remaining balances (guarded against underflow if budget was lowered mid-cycle)
        ebool budgetHasRoom = FHE.ge(_monthlyBudget, _monthlySpent);
        euint64 remainingBudget = FHE.select(budgetHasRoom, FHE.sub(_monthlyBudget, _monthlySpent), zero);

        ebool capHasRoom = FHE.ge(cfg.monthlyCap, cfg.cycleSpent);
        euint64 remainingCap = FHE.select(capHasRoom, FHE.sub(cfg.monthlyCap, cfg.cycleSpent), zero);

        // Enforce both encrypted constraints
        ebool withinBudget = FHE.le(reqAmount, remainingBudget);
        ebool withinCap = FHE.le(reqAmount, remainingCap);
        ebool nonZeroReq = FHE.gt(reqAmount, zero);
        ebool policyApproved = FHE.and(FHE.and(withinBudget, withinCap), nonZeroReq);

        euint64 approvedAmount = FHE.select(policyApproved, reqAmount, zero);

        // Allow the ERC-7984 token contract transient access to transfer the encrypted amount
        FHE.allowThis(approvedAmount);
        FHE.allowTransient(approvedAmount, address(token));
        euint64 actualTransferred = token.confidentialTransfer(provider, approvedAmount);

        // Detect true fund movement (handles both policy silent-zero and vault-insolvency silent-zero)
        ebool didMove = FHE.gt(actualTransferred, zero);

        // Update encrypted accumulators
        _monthlySpent = FHE.add(_monthlySpent, actualTransferred);
        cfg.cycleSpent = FHE.add(cfg.cycleSpent, actualTransferred);

        euint64 remainingBudgetAfter = FHE.select(
            FHE.ge(_monthlyBudget, _monthlySpent),
            FHE.sub(_monthlyBudget, _monthlySpent),
            zero
        );
        euint64 remainingCapAfter = FHE.select(
            FHE.ge(cfg.monthlyCap, cfg.cycleSpent),
            FHE.sub(cfg.monthlyCap, cfg.cycleSpent),
            zero
        );

        // Persist ACL permissions for updated state
        FHE.allowThis(_monthlySpent);
        FHE.allow(_monthlySpent, owner);
        FHE.allowThis(cfg.cycleSpent);
        FHE.allow(cfg.cycleSpent, owner);

        // Persist ACL permissions for payment record (strictly role-scoped!)
        FHE.allowThis(reqAmount);
        FHE.allowThis(actualTransferred);
        FHE.allowThis(didMove);
        FHE.allowThis(remainingBudgetAfter);
        FHE.allowThis(remainingCapAfter);

        // Owner sees everything
        FHE.allow(reqAmount, owner);
        FHE.allow(actualTransferred, owner);
        FHE.allow(didMove, owner);
        FHE.allow(remainingBudgetAfter, owner);
        FHE.allow(remainingCapAfter, owner);

        // Agent sees its own request outcome (settledAmount + paid), NOT the treasury's remaining budget/cap
        FHE.allow(reqAmount, agent);
        FHE.allow(actualTransferred, agent);
        FHE.allow(didMove, agent);

        // Provider sees ONLY its own settledAmount and paid flag (never budget, cap, or other providers)
        FHE.allow(actualTransferred, provider);
        FHE.allow(didMove, provider);

        // Active auditor sees full compliance ledger for the active window
        if (_isAuditorActive()) {
            FHE.allow(_monthlySpent, auditor);
            FHE.allow(cfg.cycleSpent, auditor);
            FHE.allow(reqAmount, auditor);
            FHE.allow(actualTransferred, auditor);
            FHE.allow(didMove, auditor);
            FHE.allow(remainingBudgetAfter, auditor);
            FHE.allow(remainingCapAfter, auditor);
        }

        paymentId = _payments.length;
        _payments.push(
            PaymentRecord({
                id: paymentId,
                cycle: currentCycle,
                provider: provider,
                timestamp: uint64(block.timestamp),
                memoHash: memoHash,
                memoTag: memoTag,
                requestedAmount: reqAmount,
                settledAmount: actualTransferred,
                paid: didMove,
                remainingBudgetAfter: remainingBudgetAfter,
                remainingProviderCapAfter: remainingCapAfter
            })
        );
        _providerPaymentIds[provider].push(paymentId);

        emit ConfidentialPaymentProcessed(
            paymentId,
            currentCycle,
            provider,
            memoTag,
            memoHash,
            uint64(block.timestamp)
        );
    }

    /// @notice Grant a compliance auditor time-limited read access to encrypted budget and payment records.
    function grantAuditorAccess(address newAuditor, uint64 durationSeconds) external onlyOwner {
        if (newAuditor == address(0)) revert InvalidAddress();
        if (durationSeconds == 0 || durationSeconds > 30 days) revert InvalidDuration();

        auditor = newAuditor;
        auditorExpiresAt = uint64(block.timestamp) + durationSeconds;

        if (budgetInitialized) {
            FHE.allow(_monthlyBudget, newAuditor);
        }
        FHE.allow(_monthlySpent, newAuditor);

        uint256 len = _providerList.length;
        for (uint256 i = 0; i < len; i++) {
            ProviderConfig storage cfg = _providers[_providerList[i]];
            if (FHE.isInitialized(cfg.monthlyCap)) {
                FHE.allow(cfg.monthlyCap, newAuditor);
            }
            if (FHE.isInitialized(cfg.cycleSpent)) {
                FHE.allow(cfg.cycleSpent, newAuditor);
            }
        }

        uint256 pLen = _payments.length;
        for (uint256 i = 0; i < pLen; i++) {
            PaymentRecord storage rec = _payments[i];
            FHE.allow(rec.requestedAmount, newAuditor);
            FHE.allow(rec.settledAmount, newAuditor);
            FHE.allow(rec.paid, newAuditor);
            FHE.allow(rec.remainingBudgetAfter, newAuditor);
            FHE.allow(rec.remainingProviderCapAfter, newAuditor);
        }

        emit AuditorGranted(newAuditor, auditorExpiresAt, pLen);
    }

    /// @notice Immediately revoke auditor access for contract getters and all future payments/cycles.
    function revokeAuditorAccess() external onlyOwner {
        address prev = auditor;
        auditor = address(0);
        auditorExpiresAt = 0;
        emit AuditorRevoked(prev);
    }

    // -------------------------------------------------------------------------
    // Public metadata & role-scoped encrypted handle getters
    // -------------------------------------------------------------------------

    function isAuditorActive() external view returns (bool) {
        return _isAuditorActive();
    }

    function getProviderCount() external view returns (uint256) {
        return _providerList.length;
    }

    function getProviderMeta(address provider)
        external
        view
        returns (string memory name, string memory category, bool active, bool exists)
    {
        ProviderConfig storage cfg = _providers[provider];
        return (cfg.name, cfg.category, cfg.active, cfg.exists);
    }

    function getProviderList() external view returns (address[] memory) {
        return _providerList;
    }

    function getPaymentCount() external view returns (uint256) {
        return _payments.length;
    }

    function getProviderPaymentIds(address provider) external view returns (uint256[] memory) {
        return _providerPaymentIds[provider];
    }

    /// @notice Public metadata for a payment (what anyone on BscScan can see — zero amounts).
    function getPaymentPublicMeta(uint256 paymentId)
        external
        view
        returns (
            uint256 id,
            uint256 cycle,
            address provider,
            uint64 timestamp,
            bytes32 memoHash,
            string memory memoTag
        )
    {
        if (paymentId >= _payments.length) revert PaymentNotFound(paymentId);
        PaymentRecord storage rec = _payments[paymentId];
        return (rec.id, rec.cycle, rec.provider, rec.timestamp, rec.memoHash, rec.memoTag);
    }

    /// @notice Encrypted budget & spent handles — restricted to owner or active auditor.
    function getEncryptedBudgetHandles() external view returns (euint64 monthlyBudget, euint64 monthlySpent) {
        _requireOwnerOrActiveAuditor();
        return (_monthlyBudget, _monthlySpent);
    }

    /// @notice Encrypted provider cap & spent handles — restricted to owner or active auditor.
    function getProviderEncryptedHandles(address provider)
        external
        view
        returns (euint64 monthlyCap, euint64 cycleSpent)
    {
        _requireOwnerOrActiveAuditor();
        ProviderConfig storage cfg = _providers[provider];
        return (cfg.monthlyCap, cfg.cycleSpent);
    }

    /// @notice Role-scoped encrypted payment handles:
    ///         - Owner or active auditor: full record
    ///         - Agent: requestedAmount, settledAmount, paid (remaining handles zeroed)
    ///         - Provider (only for its own payment): settledAmount, paid (other handles zeroed)
    function getPaymentEncryptedHandles(uint256 paymentId)
        external
        view
        returns (
            euint64 requestedAmount,
            euint64 settledAmount,
            ebool paid,
            euint64 remainingBudgetAfter,
            euint64 remainingProviderCapAfter
        )
    {
        if (paymentId >= _payments.length) revert PaymentNotFound(paymentId);
        PaymentRecord storage rec = _payments[paymentId];

        if (msg.sender == owner || _isCallerActiveAuditor()) {
            return (
                rec.requestedAmount,
                rec.settledAmount,
                rec.paid,
                rec.remainingBudgetAfter,
                rec.remainingProviderCapAfter
            );
        }
        if (msg.sender == agent) {
            return (rec.requestedAmount, rec.settledAmount, rec.paid, euint64.wrap(0), euint64.wrap(0));
        }
        if (msg.sender == rec.provider) {
            return (euint64.wrap(0), rec.settledAmount, rec.paid, euint64.wrap(0), euint64.wrap(0));
        }
        if (msg.sender == auditor && auditor != address(0) && block.timestamp >= auditorExpiresAt) {
            revert AuditorAccessExpired();
        }
        revert UnauthorizedRole();
    }

    function _isAuditorActive() internal view returns (bool) {
        return auditor != address(0) && block.timestamp < auditorExpiresAt;
    }

    function _isCallerActiveAuditor() internal view returns (bool) {
        return msg.sender == auditor && _isAuditorActive();
    }

    function _requireOwnerOrActiveAuditor() internal view {
        if (msg.sender == owner) return;
        if (msg.sender == auditor) {
            if (block.timestamp >= auditorExpiresAt) revert AuditorAccessExpired();
            return;
        }
        revert UnauthorizedRole();
    }
}
