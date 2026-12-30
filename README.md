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

### Deployment Status (updated Dec 30, 2026)

**BSC Testnet (chain 97) — deployed and exercised end to end.**

| Contract | Address |
|---|---|
| QuotaSealVault | [`0x67400C535591d8Dd6cF7211a89A2eb816Fd45040`](https://testnet.bscscan.com/address/0x67400C535591d8Dd6cF7211a89A2eb816Fd45040) |
| Deploy transaction | [`0x777b30f4…26d5`](https://testnet.bscscan.com/tx/0x777b30f42a04bd1ea5b72b225f6a2d7e638cd1b4ac4dc7097bee8d87ae0426d5) |
| Source verification | Sourcify exact match (creation and runtime): [repo.sourcify.dev](https://repo.sourcify.dev/97/0x67400C535591d8Dd6cF7211a89A2eb816Fd45040) |

| Role | Address |
|---|---|
| Owner (deployer) | `0xaeba65Adc3338B3F338c12Acb12b83edBB64663a` |
| AI agent | `0xdbEFcBB4B50F3884267e5353be6a9F46d9265a64` |
| Meridian SEC Filings API (provider) | `0x00bC9a9BF4B30921CdAD78Ac30A0e159B1272bec` |
| ClearSky US Freight Telemetry (provider) | `0x8ab8Ea3631ACE61D93CA95d0C684DF1B9a4750aE` |
| PulseGrid US Retail Foot-Traffic (provider) | `0x5232710E61B88A10FfD4c4F39b19391d1bd549C3` |
| Auditor | `0x848556BF2467724e2940c901197095D48Fca1Da5` |

#### Testnet transaction log

| # | Step | Sender | Block | Gas used | Transaction |
|---|---|---|---|---|---|
| 1 | Deploy QuotaSealVault (agent set in constructor) | owner | 151497376 | 2,365,487 | [0x777b30f4…](https://testnet.bscscan.com/tx/0x777b30f42a04bd1ea5b72b225f6a2d7e638cd1b4ac4dc7097bee8d87ae0426d5) |
| 2 | Fund agent wallet with 0.01 tBNB | owner | 151497592 | 21,000 | [0x3f3cc056…](https://testnet.bscscan.com/tx/0x3f3cc056fd0f3c12173b8a8f4504e75e222cde71f95d9b5b55f152789d0cab4f) |
| 3 | Mint 2,500 USDCMock to owner | owner | 151497601 | 52,575 | [0x61e841f2…](https://testnet.bscscan.com/tx/0x61e841f2f725a16ad214d8f66e96146c36adac44a3156b95458c4ef8a03cebf4) |
| 4 | Approve cUSDCMock wrapper to spend 2,500 USDCMock | owner | 151497611 | 46,892 | [0x21da3cf2…](https://testnet.bscscan.com/tx/0x21da3cf2f695714ac0a52d441a93805b09f8041b79bca66384100c3f83dfe164) |
| 5 | Wrap 2,500 USDCMock -> cUSDCMock, minted to QuotaSealVault | owner | 151497621 | 376,961 | [0x9b28d489…](https://testnet.bscscan.com/tx/0x9b28d489d452e41721ef79c861432bc754813abd21b77266a7b1b9f76c86fbfe) |
| 6 | Set encrypted monthly budget = $1,200 | owner | 151497643 | 333,539 | [0xe65529ff…](https://testnet.bscscan.com/tx/0xe65529ff563aeaef3790ef4a6ffd22f9a0de9691d8dba7b06dfe358d48510ed5) |
| 7 | Configure Meridian SEC Filings API with encrypted cap = $400 | owner | 151497661 | 556,710 | [0xcf024f7b…](https://testnet.bscscan.com/tx/0xcf024f7b650d60cb5fc057c51616f6add0234ec6cd3ac8ede3e37beb011f14f3) |
| 8 | Configure ClearSky US Freight Telemetry with encrypted cap = $550 | owner | 151497679 | 539,682 | [0xedc598c8…](https://testnet.bscscan.com/tx/0xedc598c837b633aaf7b07004250c174e8d0947d8bd20fcf075912a3cea4e13b6) |
| 9 | Configure PulseGrid US Retail Foot-Traffic with encrypted cap = $450 | owner | 151497697 | 561,904 | [0xc0f251e5…](https://testnet.bscscan.com/tx/0xc0f251e5df8fda4a9d9cb1c33a8090bcc3d9b6f2e1b6acce53b91511476e38e7) |
| 10 | Agent payment #0: $260 to meridian (SEC-10K-RETAIL-Q4) | agent | 151497716 | 1,788,824 | [0xca655c97…](https://testnet.bscscan.com/tx/0xca655c97709fd562545ea163822ed4f6be8c1f4be334b641d34a623d1ca6045d) |
| 11 | Agent payment #1: $480 to clearsky (US-FREIGHT-CORRIDOR) | agent | 151497734 | 1,811,560 | [0x2f2c6755…](https://testnet.bscscan.com/tx/0x2f2c6755122ef4813e30ccecad4e63d58d19ff1789b514860b4279a367974ee1) |
| 12 | Agent payment #2: $220 to meridian (SEC-8K-MNA-ALERT) | agent | 151497752 | 1,769,011 | [0x9eb98343…](https://testnet.bscscan.com/tx/0x9eb98343489e4536f044ff40e9d0455306752e61bf3166b91b8eca7a560ed39c) |
| 13 | Agent payment #3: $310 to pulsegrid (US-MALL-FOOTFALL) | agent | 151497772 | 1,811,536 | [0x21da3dc8…](https://testnet.bscscan.com/tx/0x21da3dc8902daebea64273da74884a5c3f9068e7bd720ded2873f2ff8d7ce0e3) |
| 14 | Agent payment #4: $200 to clearsky (US-RAIL-INTERMODAL) | agent | 151497790 | 1,769,059 | [0xcfeb6c04…](https://testnet.bscscan.com/tx/0xcfeb6c0452506234cfeae885d322757063d653d3cf425ae9af12df17de13350f) |
| 15 | Grant auditor access for 7 days | owner | 151497799 | 1,133,471 | [0x2adbcfd1…](https://testnet.bscscan.com/tx/0x2adbcfd11cba3f246b49bb81cdaa88335c2e7e6ab2dd4bfeed9772ca053383fe) |

The full flow cost about 0.0016 tBNB in gas plus 0.01 tBNB moved to the agent wallet for gas. Encrypted inputs were produced with Zama's SDK (`@fhevm/sdk` 0.14.10) against the Zama testnet relayer (`https://relayer.testnet.zama.org`), with the FHE public key verified against Sepolia as the SDK requires for BSC.

Flow summary:
1. Owner minted 2,500 USDCMock, approved the wrapper, and wrapped it into cUSDCMock held by the vault.
2. Owner set an encrypted monthly budget of $1,200 and encrypted caps: Meridian $400, ClearSky $550, PulseGrid $450.
3. The agent wallet sent five encrypted payments:
   - #0 Meridian $260: settled.
   - #1 ClearSky $480: settled.
   - #2 Meridian $220: blocked by Meridian's remaining $140 cap, silent zero.
   - #3 PulseGrid $310: settled.
   - #4 ClearSky $200: blocked by the remaining $150 monthly budget, silent zero.
4. Owner granted the auditor 7 days of access (expires Jan 6, 2027, 13:02 UTC, which is 14:02 WAT).

#### Per-role user decryption on testnet

Each role signed its own decryption permit and decrypted through the Zama relayer. Raw results are in [`docs/testnet-flow.json`](./docs/testnet-flow.json).

| Payment | Vendor | Owner | Auditor | Agent | Recipient provider | Other providers |
|---|---|---|---|---|---|---|
| #0 SEC-10K-RETAIL-Q4 | meridian | settled, $260 (requested $260) | settled, $260 (requested $260) | settled, $260 (requested $260) | settled, $260 | clearsky: UnauthorizedRole; pulsegrid: UnauthorizedRole |
| #1 US-FREIGHT-CORRIDOR | clearsky | settled, $480 (requested $480) | settled, $480 (requested $480) | settled, $480 (requested $480) | settled, $480 | meridian: UnauthorizedRole; pulsegrid: UnauthorizedRole |
| #2 SEC-8K-MNA-ALERT | meridian | silent zero, $0 (requested $220) | silent zero, $0 (requested $220) | silent zero, $0 (requested $220) | silent zero, $0 | clearsky: UnauthorizedRole; pulsegrid: UnauthorizedRole |
| #3 US-MALL-FOOTFALL | pulsegrid | settled, $310 (requested $310) | settled, $310 (requested $310) | settled, $310 (requested $310) | settled, $310 | meridian: UnauthorizedRole; clearsky: UnauthorizedRole |
| #4 US-RAIL-INTERMODAL | clearsky | silent zero, $0 (requested $200) | silent zero, $0 (requested $200) | silent zero, $0 (requested $200) | silent zero, $0 | meridian: UnauthorizedRole; pulsegrid: UnauthorizedRole |

- Owner and auditor both decrypted the budget ($1,200) and total spend ($1,050). The agent and Meridian calling `getEncryptedBudgetHandles` got `UnauthorizedRole`.
- Each provider decrypted its own cUSDCMock balance: Meridian $260, ClearSky $480, PulseGrid $310. No provider could decrypt its own cap.
- The agent sees the requested amount, settled amount and paid flag of its payments, but not the remaining budget or caps, so it cannot probe the limits.
- The vault's own cUSDCMock balance handle is allowed only to the vault contract, so the owner cannot decrypt it directly. The owner can still reconcile from the decrypted budget, spend and payment records.

**Local FHEVM mock (Hardhat 3, chain 31337):** kept as a fallback only. The 6 mock-mode tests and the recorded mock session in `web/src/data/recordedFhevmSession.json` run there.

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
# Fund deployer wallet with tBNB, set DEPLOYER_PRIVATE_KEY (or .secrets/deployer.key)
npm run deploy:bscTestnet

# Replay the end-to-end testnet flow and per-role user decryption (role keys in ../.secrets)
AGENT_ADDRESS=<agent> npx hardhat run scripts/testnet-flow.ts --network bscTestnet
npx hardhat run scripts/testnet-decrypt.ts --network bscTestnet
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
  - The web app replays the recorded testnet results for judges without a wallet; it does not sign new testnet transactions from the browser. The Wallet Inspector reads live public state from a vault address.
  - New agent runs started from the Agent tab are simulated locally with the same policy rules and are labelled "simulated locally".
  - BscScan source verification was not done because it needs an Etherscan API key; the source is verified on Sourcify (exact match).
  - Vendor addresses and transaction timestamps remain publicly visible on BNB Smart Chain (metadata privacy requires stealth addresses or relayer batching).
  - Auditor revocation prevents future handle access and contract getter reads; full cryptographic forward-secrecy across months relies on `startNewCycle()` issuing fresh handles.
- **Path to BNB Chain Mainnet (Chain 56):**
  - `QuotaSealVault` already inherits `ZamaBscConfig`, which resolves Zama's BNB Chain mainnet (chain 56) ACL, Coprocessor, and KMSVerifier addresses automatically.
  - Replace `cUSDCMock` with production ERC-7984 wrapped USDC/USDT on BNB Chain mainnet.
  - Add multi-sig (Safe) ownership for `owner`, HCU gas-budget monitoring, and external smart-contract audit prior to mainnet treasury custody.

---

## License

MIT — see [LICENSE](./LICENSE).
