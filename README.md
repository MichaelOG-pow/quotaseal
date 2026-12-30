# QuotaSeal

**Confidential monthly budgets and per-vendor spending caps for autonomous AI research agents on BNB Smart Chain, powered by Zama FHEVM v0.14 and ERC-7984 (`cUSDCMock`).**

Built by **Michael J** for the **BNB Chain Privacy Hackathon — Zama Track**.

---

## 1. The Problem

Businesses increasingly delegate market research and API procurement to autonomous AI agents. Putting an agent's budget on a public blockchain breaks commercial confidentiality:

1. **Vendor price discrimination:** If US data vendors can read your treasury's monthly budget or per-vendor cap on BscScan, they know your exact willingness to pay.
2. **Competitor intelligence leakage:** Public ERC-20 transfers expose which datasets you buy, how much you pay each vendor, and your monthly research burn rate.
3. **Silent-zero UX confusion in confidential tokens:** Under ERC-7984 and Zama FHEVM, an over-budget or over-cap confidential transfer does **not** revert — it succeeds on-chain while transferring encrypted `0` so the failure reason never leaks publicly. Without explicit encrypted outcome tracking, operators and agents cannot tell whether funds actually moved.

**QuotaSeal** solves all three:
- Enforces an **encrypted monthly budget** (`euint64`) AND **encrypted per-vendor caps** (`euint64`) homomorphically inside `QuotaSealVault.sol`.
- Settles payments in Zama's ERC-7984 confidential USDC (`cUSDCMock`) on BNB Smart Chain Testnet (chain 97).
- Records an explicit encrypted boolean `ebool paid` and `euint64 settledAmount` (derived from `FHE.gt(actualTransferred, 0)`) so authorized roles unambiguously see **SETTLED ($X moved)** vs **BLOCKED (SILENT ZERO — $0.00 moved)**.
- Enforces **strict role-scoped FHEVM ACL** across Owner, AI Agent, Individual US Data Vendors, and a Time-Limited Compliance Auditor.

---

## 2. Privacy & Threat Model

### What stays private (encrypted end-to-end under Zama FHEVM)
- Monthly treasury budget (`_monthlyBudget`) and cumulative monthly spend (`_monthlySpent`)
- Every vendor's monthly spending cap (`cfg.monthlyCap`) and cycle spend (`cfg.cycleSpent`)
- Every payment's `requestedAmount`, `settledAmount`, `paid` outcome flag, `remainingBudgetAfter`, and `remainingProviderCapAfter`
- Vendor `cUSDCMock` balances (ERC-7984 encrypted balances)

### Who sees what (On-Chain ACL Matrix)

| Role | Monthly Budget & Total Spent | Per-Vendor Caps | Payment Requested Amount | Payment Settled Amount & `paid` | Remaining Budget/Cap |
|---|---|---|---|---|---|
| **Public BscScan Observer** | Opaque 32-byte handle | Opaque handle | Opaque handle | Opaque handle | Opaque handle |
| **Owner** | Decrypted | Decrypted (all vendors) | Decrypted | Decrypted (all payments) | Decrypted |
| **AI Agent** | **ACL Denied** | **ACL Denied** | Decrypted (own txs) | Decrypted (own txs) | **Hidden** (prevents probing) |
| **Data Vendor (Provider)** | **ACL Denied** | **ACL Denied** (cannot see own cap) | **Hidden** | Decrypted (**own receipts only**) | **Hidden** |
| **Auditor (Active Window)** | Decrypted | Decrypted | Decrypted | Decrypted | Decrypted |
| **Auditor (Expired / Revoked)** | `AuditorAccessExpired` | `AuditorAccessExpired` | `AuditorAccessExpired` | `AuditorAccessExpired` | `AuditorAccessExpired` |

### What still leaks (Honest Threat Model)
- **Transaction existence & timing:** Public observers on BscScan can still see *when* `executeConfidentialPayment` was called, the `agent` address, the `provider` address, gas used, and the non-sensitive `memoTag` + `memoHash`.
- **Historical ciphertext handle nuance in FHEVM:** When `grantAuditorAccess` calls `FHE.allow(handle, auditor)` on existing handles, the Zama KMS records permission for those specific historical handles. Calling `revokeAuditorAccess()` (or letting `auditorExpiresAt` pass) immediately blocks contract getter calls and stops granting ACL on any new payment. Calling `startNewCycle()` creates fresh ciphertext handles for the new month that a revoked auditor has zero KMS permission to decrypt.

---

## 3. Architecture

```
┌──────────────────────────────────────────────────────────────────────────┐
│                     QuotaSeal Web App (React + Express)                  │
│  Owner Desk  │  Agent Run (Gemini)  │  Provider View  │  Auditor View    │
│  + Public-vs-Role Visibility Matrix  + Live BSC Testnet (Chain 97) RPC   │
└──────────────────────────┬───────────────────────────┬───────────────────┘
                           │ /api/agent/run            │ viem + @fhevm/sdk
                           ▼                           ▼
              ┌─────────────────────────┐  ┌────────────────────────────────┐
              │ Gemini 2.5 Flash API    │  │ QuotaSealVault.sol             │
              │ (or deterministic US    │  │ inherits ZamaBscConfig         │
              │  research fallback)     │  │ @fhevm/solidity ^0.14.9        │
              └─────────────────────────┘  └───────────────┬────────────────┘
                                                           │ FHE.allowTransient
                                                           │ confidentialTransfer
                                                           ▼
                                           ┌────────────────────────────────┐
                                           │ Zama cUSDCMock (ERC-7984)      │
                                           │ BSC Testnet (Chain 97)         │
                                           │ 0xbD875FBC6048461f703691...e78 │
                                           └────────────────────────────────┘
```

---

## 4. Contract Addresses & Network Status

### Official Zama Protocol Contracts on BSC Testnet (Chain ID 97)
| Contract | Address |
|---|---|
| `cUSDCMock` (ERC-7984, 6 decimals) | `0xbD875FBC6048461f703691793049Da082CeF9e78` |
| Underlying `USDCMock` | `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` |
| Wrappers Registry | `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43` |
| `BNB_ACL_HOST` | `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36` |
| `BNB_FHEVM_EXECUTOR` | `0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08` |
| `BNB_KMS_VERIFIER` | `0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB` |

### Deployment Status
- **Local FHEVM Mock Coprocessor (Hardhat 3, `@fhevm/hardhat-plugin-v3@^0.14.1`, chain 31337):** Fully compiled, tested (6/6 passing), and end-to-end recorded session exported to `web/src/data/recordedFhevmSession.json` (5 encrypted agent payments: 3 settled for $1,050 total, 2 silent-zero blocked).
- **BSC Testnet (Chain 97):** Contract inherits `ZamaBscConfig` and deploy script (`contracts/scripts/deploy.ts`) is wired to `cUSDCMock`. Deployer wallet `0xaeba65Adc3338B3F338c12Acb12b83edBB64663a` is ready and awaiting ~0.05 tBNB gas (public web faucets currently require mainnet BNB/ETH balances or human captchas; fund via `@bnbchain_official_bot` on Telegram or BNB Chain Discord and run `npm run deploy:bscTestnet`).

---

## 5. How to Run Locally

### Smart Contracts & FHEVM Mock Tests
```bash
cd contracts
npm install
npx hardhat build
npx hardhat test
```

### Deploy to BSC Testnet (Chain 97)
```bash
cd contracts
# Fund deployer wallet with ~0.05 tBNB, set DEPLOYER_PRIVATE_KEY (or .secrets/deployer.key)
npm run deploy:bscTestnet
```

### Web App (Frontend + Express API)
```bash
cd web
npm install
npm run build
# Optional: export GEMINI_API_KEY=... for live Gemini 2.5 Flash agent planning
npm start
# Open http://localhost:3000
```

---

## 6. Test Results (`npx hardhat test`)

All **6 FHEVM v0.14 mock-mode tests** pass:
1. `enforces encrypted monthly budget and settles valid agent payments`
2. `handles over-vendor-cap payments with silent-zero transfer and paid=false`
3. `handles over-monthly-budget payments with silent-zero transfer and paid=false`
4. `enforces strict role-scoped ACL isolation between owner, agent, providers, and strangers`
5. `supports time-limited auditor grants, expiry enforcement, and new cycle rollover`
6. `detects vault cUSDC insolvency silent-zero transfers accurately`

---

## 7. Limitations & Path to Mainnet Readiness

- **Current limitations:**
  - BSC Testnet deployment awaits ~0.05 tBNB gas on `0xaeba65Adc3338B3F338c12Acb12b83edBB64663a`.
  - Vendor addresses and transaction timestamps remain publicly visible on BNB Smart Chain (metadata privacy requires stealth addresses or relayer batching).
  - Auditor revocation prevents future handle access and contract getter reads; full cryptographic forward-secrecy across months relies on `startNewCycle()` issuing fresh handles.
- **Path to BNB Chain Mainnet (Chain 56):**
  - `QuotaSealVault` already inherits `ZamaBscConfig`, which resolves Zama's BNB Chain mainnet (chain 56) ACL, Coprocessor, and KMSVerifier addresses automatically.
  - Replace `cUSDCMock` with production ERC-7984 wrapped USDC/USDT on BNB Chain mainnet.
  - Add multi-sig (Safe) ownership for `owner`, HCU gas-budget monitoring, and external smart-contract audit prior to mainnet treasury custody.

---

## License

MIT — see [LICENSE](./LICENSE).
