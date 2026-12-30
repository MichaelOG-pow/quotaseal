# QuotaSeal — HackQuest Submission Pack (BNB Chain Privacy Hackathon · Zama Track)

## One-Liner
Confidential monthly budgets and per-vendor spending caps for autonomous AI research agents on BNB Smart Chain, built with Zama FHEVM v0.14 and ERC-7984 (`cUSDCMock`), with explicit silent-zero payment clarity.

## Links
- **GitHub Repository:** https://github.com/MichaelOG-pow/quotaseal
- **Live Web App (Render):** https://quotaseal.onrender.com
- **Hackathon:** BNB Chain Privacy Hackathon — Zama Track (10,000 cUSDT)
- **Target Network:** BNB Smart Chain Testnet (Chain ID 97) · Zama `cUSDCMock` (`0xbD875FBC6048461f703691793049Da082CeF9e78`)

---

## Project Description

Businesses are starting to let autonomous AI research agents purchase market data, SEC filings, freight telemetry, and retail analytics APIs on-chain. On a transparent blockchain, funding an agent exposes the business's total monthly budget, reveals every vendor's rate, and invites vendor price discrimination.

**QuotaSeal** is a confidential AI-agent spending vault built on **Zama FHEVM v0.14** (`@fhevm/solidity@^0.14.9`, `ZamaBscConfig`) and **ERC-7984** (`cUSDCMock`) for **BNB Smart Chain**:

1. **Dual Encrypted Limits:** The treasury owner sets an encrypted monthly budget (`euint64`) and encrypted per-vendor caps (`euint64`) for registered US data vendors (Meridian SEC Filings API, ClearSky US Freight Telemetry, PulseGrid US Retail Foot-Traffic, HarborLine US Port Dwell Feed).
2. **Homomorphic Enforcement:** When the AI agent calls `executeConfidentialPayment`, `QuotaSealVault.sol` homomorphically verifies `reqAmount <= remainingMonthlyBudget` AND `reqAmount <= remainingVendorCap`, then calls `cUSDCMock.confidentialTransfer` using `FHE.allowTransient`.
3. **Explicit Silent-Zero Clarity:** In ERC-7984 / FHEVM, over-budget or over-cap transfers succeed on-chain while transferring encrypted `0` so failure reasons never leak publicly. Other builders have noted this confuses users. QuotaSeal explicitly computes `ebool paid = FHE.gt(actualTransferred, 0)` and stores `settledAmount`, so the UI unmistakably shows **SETTLED ($260.00 moved)** vs **BLOCKED (SILENT ZERO — $0.00 moved)** — catching policy rejections and vault-insolvency silent zeros alike.
4. **Strict Role-Scoped ACL & Time-Limited Auditor:**
   - **Owner** decrypts the full treasury and ledger.
   - **AI Agent** decrypts only its own payment outcome (`paid` + `settledAmount`), never the remaining budget or caps.
   - **Each Vendor** decrypts only its own incoming receipts — never the client's budget, never its own cap, and never other vendors' payments.
   - **Compliance Auditor** receives a time-limited grant (`grantAuditorAccess(auditor, duration)`), with on-chain expiry enforcement (`AuditorAccessExpired`), instant revocation, and fresh ciphertext handles on `startNewCycle()`.

---

## Zama Track Fit & Judging-Criteria Mapping

| Judging Criterion | How QuotaSeal Delivers |
|---|---|
| **Use Case** | Real B2B confidential finance problem: autonomous AI research agents paying US data vendors without leaking corporate budgets, burn rate, or vendor pricing. Confidentiality is strictly essential — public ERC-20 breaks the business model. |
| **Confidentiality Design** | End-to-end FHEVM v0.14 (`euint64`, `ebool`, `FHE.fromExternal`, `FHE.le`, `FHE.and`, `FHE.select`, `FHE.allow`, `FHE.allowTransient`) with strict per-role ACL isolation and an honest threat model documenting timing/address leakage and historical-handle revocation semantics. |
| **Functionality** | Real Solidity contracts compiling cleanly on `solc 0.8.27` (`viaIR`) with `ZamaBscConfig`, 6/6 passing Hardhat 3 FHEVM mock-mode tests, live BSC Testnet RPC verification of `cUSDCMock`, and a full-stack React + Express + Gemini agent web app. |
| **UX** | Solves the #1 FHEVM/ERC-7984 UX pain point (silent-zero confusion) with explicit SETTLED vs SILENT ZERO badges, an always-visible "What the Public Chain Sees vs. What Each Role Sees" comparison table, and a no-wallet Judge Mode replaying real recorded FHEVM transactions. |
| **Mainnet Readiness** | Inherits `ZamaBscConfig` (supports BSC Mainnet chain 56 + Testnet chain 97 out of the box), uses standard ERC-7984 interface, includes cycle rollover for forward secrecy, and documents the exact mainnet checklist (Safe multisig, production cUSDC/cUSDT, HCU monitoring, audit). |

---

## Draft X Thread for @Miched209 (Every Post Under 280 Characters)

### Post 1 (258 chars)
1/ Giving an AI agent an on-chain budget leaks your monthly burn and lets vendors price-discriminate against your balance.

I built QuotaSeal for the @BNBCHAIN Privacy Hackathon (@zama_fhe track): encrypted AI-agent budgets & per-vendor caps in cUSDC on BSC.

### Post 2 (270 chars)
2/ How QuotaSeal works on Zama FHEVM v0.14:
• Owner sets an encrypted monthly budget (euint64)
• Owner sets encrypted per-vendor caps for US data vendors
• Autonomous agent buys datasets without ever seeing the treasury ceiling
• Vault checks both limits homomorphically

### Post 3 (275 chars)
3/ The biggest UX trap in ERC-7984 / FHE tokens: an over-budget payment doesn't revert — it silently transfers 0.

QuotaSeal stores an encrypted ebool(paid) + euint64(settledAmount) on every tx so the UI clearly shows SETTLED ($260 moved) vs BLOCKED (SILENT ZERO — $0 moved).

### Post 4 (267 chars)
4/ Strict role-scoped ACL on every handle:
• Owner decrypts everything
• Agent sees only its own payment outcome
• Each vendor sees ONLY its own receipts (never your budget or its own cap)
• Owner can grant a time-limited Auditor window & rotate handles on new cycles

### Post 5 (237 chars)
5/ Built with @fhevm/solidity ^0.14.9 (ZamaBscConfig), Hardhat 3 (6/6 FHEVM tests passing), React + Express, and Zama's cUSDCMock on BSC Testnet.

Code: https://github.com/MichaelOG-pow/quotaseal
Live demo: https://quotaseal.onrender.com

---

## ~3-Minute Narrated Demo Video Script (Matches Live UI Flow)

*Record with voiceover narration and a visible moving cursor clicking through each view.*

- **0:00 – 0:25 | Intro & Problem (Header + Owner Desk)**
  - *Visual:* Open live QuotaSeal URL. Hover cursor over the **Zama FHEVM v0.14** badge and the live **BSC Testnet (97) · cUSDCMock** status pill in the top bar.
  - *Narration:* "When you give an AI agent an on-chain budget, everyone on BscScan can see your monthly burn and your vendor rates. I built QuotaSeal on Zama FHEVM v0.14 and BNB Chain so a business can fund an autonomous US research agent with an encrypted monthly budget and encrypted per-vendor caps in confidential USDC."

- **0:25 – 0:55 | Owner Desk & Silent-Zero Clarity**
  - *Visual:* Point cursor at the 4 KPI cards ($1,200 encrypted monthly budget, $1,050 settled spend, $150 remaining, 3 settled / 2 silent-zero). Click **"Show FHE Handles"** to reveal the 32-byte ciphertext handles, then scroll to the **Confidential Payment Ledger** and click **Payment #2 (`SEC-8K-MNA-ALERT`)**.
  - *Narration:* "Here in the Owner Desk, the monthly budget is $1,200 and each US data vendor has its own encrypted cap. Notice Payment #2 to Meridian SEC Filings API: in Zama's ERC-7984 confidential tokens, an over-cap payment doesn't revert — it succeeds on-chain and silently transfers zero so the reason stays private. QuotaSeal decrypts an explicit `paid` boolean and `settledAmount`, so the operator immediately sees BLOCKED — SILENT ZERO, $0.00 moved, because $220 exceeded Meridian's remaining $140 cap."

- **0:55 – 1:25 | What the Public Chain Sees vs. What Each Role Sees**
  - *Visual:* Scroll to the **Confidentiality & Threat Model Inspector** table at the bottom. Sweep cursor across the **Public BscScan**, **Owner**, **AI Agent**, **Provider**, and **Auditor** columns.
  - *Narration:* "Below the ledger, judges can compare what BscScan sees versus each role. The public chain sees only the vendor address, timestamp, memo tag, and opaque 32-byte ciphertext handles. The Owner decrypts everything. The AI agent sees whether its payment settled, never the remaining budget. And we explicitly disclose what still leaks — timing and transaction existence."

- **1:25 – 2:00 | Live Autonomous Agent Run**
  - *Visual:* Click the **Agent Run (Gemini)** tab. Select *"Midwest Cold-Chain Disruption & US Grocery Earnings"* and click **"Run Research Agent"**. Watch the 4 US vendor purchases appear with real-time SETTLED and SILENT ZERO badges.
  - *Narration:* "Now let's switch to the Agent Run view. The autonomous research agent plans four US dataset purchases for a Midwest cold-chain brief without knowing our secret budget or vendor caps. Each payment is encrypted into an `externalEuint64` and evaluated homomorphically by `QuotaSealVault`. Valid purchases settle immediately, while over-budget requests trigger a clean silent-zero block."

- **2:00 – 2:30 | Strict Provider Isolation & Time-Limited Auditor**
  - *Visual:* Click **Provider View**, switch the dropdown between **Meridian SEC Filings API** and **ClearSky US Freight Telemetry** (hovering over the red `FHEVM ACL DENIED` cards for Monthly Budget and Secret Vendor Cap). Then click **Auditor View**, click **"Export Decrypted Audit JSON"**, switch back to **Owner Desk**, click **"Revoke"**, and return to **Auditor View** to show `AuditorAccessExpired / Revoked`.
  - *Narration:* "In Provider View, each US vendor decrypts only its own settled receipts — never the client's budget, never its own cap, and never competing vendors. In Auditor View, the owner can grant a time-limited compliance window, export the decrypted audit JSON, and revoke access anytime — with fresh ciphertext handles issued on every new monthly cycle."

- **2:30 – 2:55 | Live BSC Testnet Mode & Closing**
  - *Visual:* Click **"Live BSC Testnet"** in the top mode toggle to show MetaMask chain 97 connection and Zama's `cUSDCMock` (`0xbD87...9e78`), then finish on the GitHub repo / tests summary.
  - *Narration:* "All six FHEVM v0.14 Hardhat tests pass, and `QuotaSealVault` inherits `ZamaBscConfig` for BSC Testnet and BNB Chain Mainnet. Thanks for watching — try QuotaSeal live at the link below."
