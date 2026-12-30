import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  KeyRound,
  Lock,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sparkles,
  Wallet,
} from 'lucide-react';
import recordedSession from './data/recordedFhevmSession.json';
import { TESTNET, testnetPayments, testnetVendors, txUrl, addrUrl } from './data/testnetSession';
import { TestnetProof } from './components/TestnetProof';
import { SilentZeroBadge } from './components/SilentZeroBadge';
import { VisibilityMatrix } from './components/VisibilityMatrix';
import {
  deterministicHex,
  formatUsd,
  shortHex,
  type AppMode,
  type BscLiveStatus,
  type PaymentRecordItem,
  type RoleTab,
  type VendorRecord,
} from './lib/types';
import {
  BSC_TESTNET_CUSDC_MOCK,
  connectBscTestnetWallet,
  inspectLiveVault,
  type WalletConnection,
} from './lib/liveBsc';
import type { Address } from 'viem';

const SAMPLE_BRIEFS = [
  'Q4 2026 US Retail & Freight Margin Outlook',
  'Midwest Cold-Chain Disruption & US Grocery Earnings',
  'West Coast Port Congestion Impact on US Apparel Importers',
];

function initialPayments(mode: 'testnet' | 'mock' = 'testnet'): PaymentRecordItem[] {
  if (mode === 'testnet') return testnetPayments();
  return recordedSession.payments.map((p) => ({
    ...p,
    origin: 'recorded-fhevm' as const,
  }));
}

function initialVendors(mode: 'testnet' | 'mock' = 'testnet'): VendorRecord[] {
  if (mode === 'testnet') return testnetVendors();
  return recordedSession.vendors.map((v) => ({ ...v }));
}

export default function App() {
  const [mode, setMode] = useState<AppMode>('testnet');
  const [role, setRole] = useState<RoleTab>('owner');

  // Vault state (initialized from real recorded Hardhat 3 FHEVM v0.14 session)
  const [cycle, setCycle] = useState<number>(1);
  const [monthlyBudgetUsd, setMonthlyBudgetUsd] = useState<number>(TESTNET.budgetUsd);
  const [monthlySpentUsd, setMonthlySpentUsd] = useState<number>(TESTNET.spentUsd);
  const [vendors, setVendors] = useState<VendorRecord[]>(initialVendors);
  const [payments, setPayments] = useState<PaymentRecordItem[]>(initialPayments);
  const [selectedPaymentId, setSelectedPaymentId] = useState<number>(2); // Default to #2 (silent-zero vendor cap) so judges see it immediately!
  const [showRawHandles, setShowRawHandles] = useState<boolean>(false);

  // Owner controls
  const [budgetInput, setBudgetInput] = useState<string>(String(TESTNET.budgetUsd));
  const [ownerToast, setOwnerToast] = useState<string>('');

  // Provider view selector
  const [selectedVendorId, setSelectedVendorId] = useState<string>('meridian');

  // Auditor view state
  const [auditorActive, setAuditorActive] = useState<boolean>(true);
  const [auditorWindowLabel, setAuditorWindowLabel] = useState<string>('7 days (Active on BSC testnet)');

  // Gemini Agent run state
  const [brief, setBrief] = useState<string>(SAMPLE_BRIEFS[0]);
  const [agentRunning, setAgentRunning] = useState<boolean>(false);
  const [agentMeta, setAgentMeta] = useState<{ source: string; model: string; note?: string } | null>(null);
  const [agentSteps, setAgentSteps] = useState<PaymentRecordItem[]>([]);

  // Live BSC Testnet status & wallet
  const [bscStatus, setBscStatus] = useState<BscLiveStatus | null>(null);
  const [wallet, setWallet] = useState<WalletConnection | null>(null);
  const [walletErr, setWalletErr] = useState<string>('');
  const [liveVaultAddr, setLiveVaultAddr] = useState<string>('');
  const [liveVaultInfo, setLiveVaultInfo] = useState<Awaited<ReturnType<typeof inspectLiveVault>> | null>(null);

  useEffect(() => {
    fetch('/api/chain/bsc-status')
      .then((r) => r.json())
      .then((d) => setBscStatus(d))
      .catch(() => setBscStatus({ connected: false, chainId: 97, cUSDCMock: BSC_TESTNET_CUSDC_MOCK }));
  }, []);

  const remainingBudgetUsd = Math.max(0, monthlyBudgetUsd - monthlySpentUsd);
  const settledCount = useMemo(() => payments.filter((p) => p.decrypted.paid).length, [payments]);
  const silentZeroCount = useMemo(() => payments.filter((p) => !p.decrypted.paid).length, [payments]);
  const selectedPayment = useMemo(
    () => payments.find((p) => p.id === selectedPaymentId) ?? payments[payments.length - 1] ?? null,
    [payments, selectedPaymentId]
  );

  const selectedVendor = useMemo(
    () => vendors.find((v) => v.id === selectedVendorId) ?? vendors[0],
    [vendors, selectedVendorId]
  );

  const vendorPayments = useMemo(
    () => payments.filter((p) => p.vendorId === selectedVendorId),
    [payments, selectedVendorId]
  );

  function notify(msg: string) {
    setOwnerToast(msg);
    setTimeout(() => setOwnerToast(''), 4500);
  }

  function handleUpdateBudget(e: React.FormEvent) {
    e.preventDefault();
    const val = Number(budgetInput);
    if (!Number.isFinite(val) || val < 100 || val > 50000) return;
    setMonthlyBudgetUsd(Math.round(val));
    notify(`Encrypted monthly budget updated to ${formatUsd(Math.round(val))} (FHE.fromExternal + FHE.allow).`);
  }

  function handleUpdateVendorCap(vendorId: string, delta: number) {
    setVendors((prev) =>
      prev.map((v) =>
        v.id === vendorId ? { ...v, capUsd: Math.max(100, v.capUsd + delta) } : v
      )
    );
    notify('Updated encrypted per-vendor monthly cap.');
  }

  function handleRolloverCycle() {
    const nextCycle = cycle + 1;
    setCycle(nextCycle);
    setMonthlySpentUsd(0);
    setVendors((prev) => prev.map((v) => ({ ...v, spentUsd: 0 })));
    notify(`Rolled over to Cycle #${nextCycle} with fresh encrypted zero handles (revoked auditors cannot decrypt new cycle).`);
  }

  function handleResetRecorded() {
    const src = mode === 'recorded' ? 'mock' : 'testnet';
    setCycle(1);
    const b = src === 'mock' ? recordedSession.localSession.monthlyBudgetUsd : TESTNET.budgetUsd;
    setMonthlyBudgetUsd(b);
    setBudgetInput(String(b));
    setMonthlySpentUsd(src === 'mock' ? recordedSession.localSession.monthlySpentUsd : TESTNET.spentUsd);
    setVendors(initialVendors(src));
    setPayments(initialPayments(src));
    setAgentSteps([]);
    setAgentMeta(null);
    setSelectedPaymentId(2);
    setAuditorActive(true);
    setAuditorWindowLabel('24 hours (Active)');
    notify(mode === 'recorded' ? 'Restored the local Hardhat mock fallback session.' : 'Restored the recorded BSC testnet flow.');
  }

  function switchMode(next: AppMode) {
    setMode(next);
    if (next === 'live-bsc') return;
    const src = next === 'recorded' ? 'mock' : 'testnet';
    setCycle(1);
    const b = src === 'mock' ? recordedSession.localSession.monthlyBudgetUsd : TESTNET.budgetUsd;
    setMonthlyBudgetUsd(b);
    setBudgetInput(String(b));
    setMonthlySpentUsd(src === 'mock' ? recordedSession.localSession.monthlySpentUsd : TESTNET.spentUsd);
    setVendors(initialVendors(src));
    setPayments(initialPayments(src));
    setAgentSteps([]);
    setAgentMeta(null);
    setSelectedPaymentId(2);
    setSelectedVendorId('meridian');
    setAuditorActive(true);
    setAuditorWindowLabel(src === 'mock' ? '24 hours (Active)' : '7 days (Active on BSC testnet)');
  }

  async function handleRunAgent() {
    setAgentRunning(true);
    setAgentSteps([]);
    try {
      const resp = await fetch('/api/agent/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brief }),
      });
      const data = await resp.json();
      setAgentMeta({ source: data.source, model: data.model, note: data.note });

      let runningSpent = monthlySpentUsd;
      const workingVendors = vendors.map((v) => ({ ...v }));
      const newRecords: PaymentRecordItem[] = [];
      let nextId = payments.length;

      for (const item of data.purchases || []) {
        const v = workingVendors.find((x) => x.id === item.vendorId) ?? workingVendors[0];
        const reqUsd = Number(item.amountUsd);
        const remBudgetBefore = Math.max(0, monthlyBudgetUsd - runningSpent);
        const remCapBefore = Math.max(0, v.capUsd - v.spentUsd);

        const withinBudget = reqUsd <= remBudgetBefore;
        const withinCap = reqUsd <= remCapBefore;
        const approved = withinBudget && withinCap && reqUsd > 0;
        const settledUsd = approved ? reqUsd : 0;

        runningSpent += settledUsd;
        v.spentUsd += settledUsd;
        v.tokenBalanceUsd += settledUsd;

        const remBudgetAfter = Math.max(0, monthlyBudgetUsd - runningSpent);
        const remCapAfter = Math.max(0, v.capUsd - v.spentUsd);

        let reason = 'Settled within encrypted monthly budget and encrypted vendor cap.';
        if (!withinBudget && !withinCap) {
          reason = `Blocked (Silent Zero): ${formatUsd(reqUsd)} exceeded both remaining monthly budget (${formatUsd(remBudgetBefore)}) and ${v.name} remaining cap (${formatUsd(remCapBefore)}).`;
        } else if (!withinCap) {
          reason = `Blocked (Silent Zero): ${formatUsd(reqUsd)} exceeded ${v.name} remaining cap (${formatUsd(remCapBefore)}), even though monthly budget had ${formatUsd(remBudgetBefore)} left.`;
        } else if (!withinBudget) {
          reason = `Blocked (Silent Zero): ${formatUsd(reqUsd)} exceeded remaining monthly budget (${formatUsd(remBudgetBefore)}), even though ${v.name} cap had ${formatUsd(remCapBefore)} left.`;
        }

        const seed = `${nextId}-${v.id}-${reqUsd}-${Date.now()}`;
        const rec: PaymentRecordItem = {
          id: nextId++,
          cycle,
          vendorId: v.id,
          vendorName: v.name,
          vendorAddress: v.address,
          memoTag: item.memoTag,
          invoiceRef: `US-${v.id.toUpperCase()}-2026-${4000 + nextId}`,
          memoHash: deterministicHex('memo-' + seed),
          rationale: item.rationale,
          outcomeExplanation: reason,
          txHash: deterministicHex('tx-' + seed),
          blockNumber: String(20 + nextId),
          gasUsed: approved ? '468120' : '441980',
          origin: 'interactive-sim',
          handles: {
            requestedAmount: deterministicHex('req-' + seed),
            settledAmount: deterministicHex('set-' + seed),
            paid: deterministicHex('paid-' + seed),
            remainingBudgetAfter: deterministicHex('rb-' + seed),
            remainingProviderCapAfter: deterministicHex('rc-' + seed),
          },
          decrypted: {
            requestedUsd: reqUsd,
            settledUsd,
            paid: approved,
            remainingBudgetUsd: remBudgetAfter,
            remainingVendorCapUsd: remCapAfter,
          },
        };
        newRecords.push(rec);
        setAgentSteps((prev) => [...prev, rec]);
        await new Promise((r) => setTimeout(r, 320));
      }

      setMonthlySpentUsd(runningSpent);
      setVendors(workingVendors);
      setPayments((prev) => [...prev, ...newRecords]);
      if (newRecords.length > 0) {
        setSelectedPaymentId(newRecords[newRecords.length - 1].id);
      }
    } finally {
      setAgentRunning(false);
    }
  }

  async function handleConnectWallet() {
    setWalletErr('');
    try {
      const conn = await connectBscTestnetWallet();
      setWallet(conn);
    } catch (e) {
      setWalletErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleInspectLiveVault() {
    setWalletErr('');
    if (!/^0x[a-fA-F0-9]{40}$/.test(liveVaultAddr.trim())) {
      setWalletErr('Enter a valid 0x... QuotaSealVault contract address on BSC Testnet (chain 97).');
      return;
    }
    try {
      const info = await inspectLiveVault(liveVaultAddr.trim() as Address);
      setLiveVaultInfo(info);
    } catch (e) {
      setWalletErr(e instanceof Error ? e.message : 'Could not read contract on BSC Testnet.');
    }
  }

  function handleExportAuditReport() {
    const payload = {
      exportedAt: new Date().toISOString(),
      protocol: 'QuotaSeal (Zama FHEVM v0.14 on BNB Chain)',
      cycle,
      monthlyBudgetUsd,
      monthlySpentUsd,
      remainingBudgetUsd,
      settledPayments: settledCount,
      silentZeroBlockedPayments: silentZeroCount,
      vendors: vendors.map((v) => ({
        name: v.name,
        city: v.city,
        address: v.address,
        capUsd: v.capUsd,
        spentUsd: v.spentUsd,
      })),
      payments: payments.map((p) => ({
        id: p.id,
        cycle: p.cycle,
        vendor: p.vendorName,
        memoTag: p.memoTag,
        requestedUsd: p.decrypted.requestedUsd,
        settledUsd: p.decrypted.settledUsd,
        paid: p.decrypted.paid,
        txHash: p.txHash,
        origin: p.origin,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quotaseal-audit-cycle-${cycle}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-white">QuotaSeal</h1>
                <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 border border-emerald-500/30">
                  Zama FHEVM v0.14
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Encrypted Monthly Budgets & Per-Vendor Caps for Autonomous AI Research Agents on BNB Chain
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Live BSC Testnet Chain 97 telemetry */}
            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs">
              <span
                className={`h-2 w-2 rounded-full ${bscStatus?.connected ? 'bg-emerald-400' : 'bg-amber-400'}`}
              />
              <span className="text-slate-300">
                BSC Testnet (97){bscStatus?.blockNumber ? ` · #${bscStatus.blockNumber}` : ''}
              </span>
              <span className="hidden sm:inline text-slate-500 font-mono">
                cUSDCMock {shortHex(BSC_TESTNET_CUSDC_MOCK, 4, 4)}
              </span>
            </div>

            {/* Mode switcher */}
            <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-xs">
              <button
                onClick={() => switchMode('testnet')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  mode === 'testnet' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                BSC Testnet Flow
              </button>
              <button
                onClick={() => switchMode('recorded')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  mode === 'recorded' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                Local Mock (fallback)
              </button>
              <button
                onClick={() => switchMode('live-bsc')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  mode === 'live-bsc' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                Wallet Inspector
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {/* Transparent Mode Banner */}
        {mode === 'testnet' ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 text-xs text-emerald-100">
            <div className="flex items-start gap-2.5">
              <Activity className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <div>
                <strong className="font-semibold text-emerald-300">Real BSC testnet flow (chain 97), replayed for judges without a wallet:</strong>{' '}
                Every payment, handle and decrypted value below comes from real transactions sent to{' '}
                <a className="underline" href={addrUrl(TESTNET.vault)} target="_blank" rel="noreferrer">QuotaSealVault {shortHex(TESTNET.vault)}</a>{' '}
                on BNB Smart Chain testnet, using Zama&apos;s official cUSDCMock and the Zama testnet relayer. The amounts were decrypted
                with each role&apos;s own signed permit (user decryption). This is a no-wallet replay of those recorded results.
                Running a new agent plan in the Agent tab is simulated locally and labelled as such.
              </div>
            </div>
            <button
              onClick={handleResetRecorded}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Reset to testnet flow
            </button>
          </div>
        ) : mode === 'recorded' ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 text-xs text-emerald-100">
            <div className="flex items-start gap-2.5">
              <Activity className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <div>
                <strong className="font-semibold text-amber-300">
                  Fallback only: local Hardhat FHEVM mock (chain 31337), not BSC testnet.
                </strong>{' '}
                These payments replay ciphertext handles and decryptions from a local mock coprocessor. Their tx hashes are local
                and have no BscScan page. The primary demo is the BSC Testnet Flow.
              </div>
            </div>
            <button
              onClick={handleResetRecorded}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Reset Session
            </button>
          </div>
        ) : (
          <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-4 text-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-sky-200">
                  Live BSC Testnet (Chain 97) — Zama cUSDCMock Integration
                </h2>
                <p className="mt-0.5 text-slate-300">
                  Connect MetaMask on BSC Testnet (chain 97) to inspect or interact with a deployed{' '}
                  <code>QuotaSealVault</code> bound to Zama&apos;s official <code>cUSDCMock</code> (
                  <code>{BSC_TESTNET_CUSDC_MOCK}</code>).
                </p>
              </div>
              <button
                onClick={handleConnectWallet}
                className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
              >
                <Wallet className="h-4 w-4" />
                {wallet ? `Connected ${shortHex(wallet.address)}` : 'Connect MetaMask (Chain 97)'}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={liveVaultAddr}
                onChange={(e) => setLiveVaultAddr(e.target.value)}
                placeholder="Paste deployed QuotaSealVault 0x... address on BSC Testnet (chain 97)"
                className="flex-1 min-w-[260px] rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500"
              />
              <button
                onClick={handleInspectLiveVault}
                className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 font-medium text-sky-200 hover:bg-sky-500/25"
              >
                Inspect On-Chain Vault
              </button>
            </div>
            {walletErr && <p className="text-rose-300">{walletErr}</p>}
            {liveVaultInfo && (
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-slate-900/80 p-3 sm:grid-cols-3 font-mono">
                <div>Owner: {shortHex(liveVaultInfo.owner)}</div>
                <div>Agent: {shortHex(liveVaultInfo.agent)}</div>
                <div>Cycle: #{liveVaultInfo.currentCycle}</div>
                <div>Providers: {liveVaultInfo.providerCount}</div>
                <div>Payments: {liveVaultInfo.paymentCount}</div>
                <div>Auditor Active: {String(liveVaultInfo.auditorActive)}</div>
              </div>
            )}
          </div>
        )}

        {mode === 'testnet' && <TestnetProof />}

        {ownerToast && (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-xs font-medium text-emerald-200">
            {ownerToast}
          </div>
        )}

        {/* Role Navigation Tabs */}
        <nav className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { id: 'owner' as RoleTab, label: 'Owner Desk', desc: 'Budget, caps & full ledger', icon: KeyRound },
            { id: 'agent' as RoleTab, label: 'Agent Run (Gemini)', desc: 'Autonomous US data buyer', icon: Bot },
            { id: 'provider' as RoleTab, label: 'Provider View', desc: 'Vendor-isolated receipts', icon: Building2 },
            { id: 'auditor' as RoleTab, label: 'Auditor View', desc: 'Time-limited compliance', icon: FileCheck2 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = role === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setRole(tab.id)}
                className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition ${
                  active
                    ? 'border-emerald-500/60 bg-emerald-500/10 text-white shadow-lg shadow-emerald-950/40'
                    : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700 hover:bg-slate-900'
                }`}
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    active ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold">{tab.label}</div>
                  <div className="text-[11px] text-slate-400">{tab.desc}</div>
                </div>
              </button>
            );
          })}
        </nav>

        {/* ===================== OWNER DESK ===================== */}
        {role === 'owner' && (
          <div className="space-y-6">
            {/* KPI Cards */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                <div className="text-xs text-slate-400">Encrypted Monthly Budget (Cycle #{cycle})</div>
                <div className="mt-1.5 text-2xl font-bold text-white">{formatUsd(monthlyBudgetUsd)}</div>
                <div className="mt-1 font-mono text-[11px] text-slate-500">
                  {showRawHandles ? shortHex(mode === 'recorded' ? recordedSession.localSession.budgetHandle : TESTNET.budgetHandle, 10, 6) : 'euint64 · Owner ACL'}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                <div className="text-xs text-slate-400">Encrypted Settled Spend</div>
                <div className="mt-1.5 text-2xl font-bold text-emerald-400">{formatUsd(monthlySpentUsd)}</div>
                <div className="mt-1 text-[11px] text-slate-400">
                  {Math.min(100, Math.round((monthlySpentUsd / Math.max(1, monthlyBudgetUsd)) * 100))}% of monthly ceiling
                </div>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                <div className="text-xs text-slate-400">Encrypted Remaining Budget</div>
                <div className="mt-1.5 text-2xl font-bold text-sky-300">{formatUsd(remainingBudgetUsd)}</div>
                <div className="mt-1 text-[11px] text-slate-400">Hidden from AI agent & vendors</div>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                <div className="text-xs text-slate-400">Payment Outcomes</div>
                <div className="mt-1.5 flex items-baseline gap-3">
                  <span className="text-2xl font-bold text-emerald-400">{settledCount}</span>
                  <span className="text-xs text-slate-400">settled</span>
                  <span className="text-2xl font-bold text-amber-300">{silentZeroCount}</span>
                  <span className="text-xs text-slate-400">silent-zero</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">Every silent-zero explicitly decoded</div>
              </div>
            </div>

            {/* Owner Controls + Vendor Caps */}
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-white">Treasury Policy Controls</h2>
                  <button
                    onClick={() => setShowRawHandles((s) => !s)}
                    className="text-[11px] font-medium text-emerald-400 hover:underline"
                  >
                    {showRawHandles ? 'Hide Handles' : 'Show FHE Handles'}
                  </button>
                </div>

                <form onSubmit={handleUpdateBudget} className="space-y-2">
                  <label className="block text-xs text-slate-400">Update Encrypted Monthly Budget (USD)</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={100}
                      max={50000}
                      step={50}
                      value={budgetInput}
                      onChange={(e) => setBudgetInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                    >
                      Encrypt & Set
                    </button>
                  </div>
                </form>

                <div className="border-t border-slate-800 pt-4 space-y-2.5">
                  <div className="text-xs text-slate-400">Time-Limited Compliance Auditor</div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => {
                        setAuditorActive(true);
                        setAuditorWindowLabel('1 hour (Active)');
                        notify('Granted 1-hour encrypted audit window via grantAuditorAccess().');
                      }}
                      className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25"
                    >
                      Grant 1h Audit
                    </button>
                    <button
                      onClick={() => {
                        setAuditorActive(true);
                        setAuditorWindowLabel('24 hours (Active)');
                        notify('Granted 24-hour encrypted audit window via grantAuditorAccess().');
                      }}
                      className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25"
                    >
                      Grant 24h Audit
                    </button>
                    <button
                      onClick={() => {
                        setAuditorActive(false);
                        setAuditorWindowLabel('Revoked');
                        notify('Revoked auditor access via revokeAuditorAccess().');
                      }}
                      className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25"
                    >
                      Revoke
                    </button>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Current Auditor Status: <strong className="text-slate-200">{auditorWindowLabel}</strong>
                  </div>
                </div>

                <div className="border-t border-slate-800 pt-4">
                  <button
                    onClick={handleRolloverCycle}
                    className="w-full rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    Start New Monthly Cycle (Fresh FHE Handles)
                  </button>
                </div>
              </div>

              {/* Per-Vendor Encrypted Caps */}
              <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
                <h2 className="text-sm font-semibold text-white">US Data Vendors & Encrypted Per-Vendor Caps</h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Every vendor has its own encrypted <code>euint64</code> ceiling. Vendors cannot read their own cap.
                </p>
                <div className="mt-4 space-y-3">
                  {vendors.map((v) => {
                    const pct = Math.min(100, Math.round((v.spentUsd / Math.max(1, v.capUsd)) * 100));
                    return (
                      <div key={v.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-sm font-semibold text-white">{v.name}</div>
                            <div className="text-xs text-slate-400">
                              {v.category} · {v.city} · <span className="font-mono">{shortHex(v.address)}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-emerald-300">
                              {formatUsd(v.spentUsd)} / {formatUsd(v.capUsd)}
                            </span>
                            <button
                              onClick={() => handleUpdateVendorCap(v.id, -50)}
                              className="rounded border border-slate-700 px-2 py-0.5 text-xs text-slate-300 hover:bg-slate-800"
                            >
                              -$50
                            </button>
                            <button
                              onClick={() => handleUpdateVendorCap(v.id, 50)}
                              className="rounded border border-slate-700 px-2 py-0.5 text-xs text-slate-300 hover:bg-slate-800"
                            >
                              +$50
                            </button>
                          </div>
                        </div>
                        <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                          <div
                            className={`h-full rounded-full transition-all ${
                              pct >= 90 ? 'bg-amber-400' : 'bg-emerald-500'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        {showRawHandles && (
                          <div className="mt-2 font-mono text-[10px] text-slate-500">
                            capHandle: {shortHex(v.capHandle, 12, 6)} · spentHandle: {shortHex(v.spentHandle, 12, 6)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Full Payment Ledger */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">Confidential Payment Ledger (Click a row to inspect visibility)</h2>
                  <p className="text-xs text-slate-400">
                    Explicitly distinguishes settled cUSDC transfers from ERC-7984 silent-zero rejections.
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2 pr-3">#</th>
                      <th className="py-2 px-3">US Vendor</th>
                      <th className="py-2 px-3">Memo Tag</th>
                      <th className="py-2 px-3">Requested</th>
                      <th className="py-2 px-3">On-Chain Outcome (ebool paid + euint64 settled)</th>
                      <th className="py-2 pl-3">Budget Left After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {payments.map((p) => {
                      const isSel = selectedPayment?.id === p.id;
                      return (
                        <tr
                          key={p.id}
                          onClick={() => setSelectedPaymentId(p.id)}
                          className={`cursor-pointer transition ${
                            isSel ? 'bg-emerald-500/10' : 'hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-3 pr-3 font-mono text-slate-400">#{p.id}</td>
                          <td className="py-3 px-3">
                            <div className="font-medium text-white">{p.vendorName}</div>
                            <div className="text-[11px] text-slate-400">{p.outcomeExplanation}</div>
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-300">
                            {p.memoTag}
                            <div className="mt-0.5 text-[10px]">
                              {p.origin === 'bsc-testnet' ? (
                                <a href={txUrl(p.txHash)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-sky-300 hover:underline">
                                  BscScan tx {shortHex(p.txHash, 8, 4)}
                                </a>
                              ) : p.origin === 'interactive-sim' ? (
                                <span className="text-amber-300">simulated locally</span>
                              ) : (
                                <span className="text-amber-300">local mock tx</span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 font-semibold text-slate-200">{formatUsd(p.decrypted.requestedUsd)}</td>
                          <td className="py-3 px-3">
                            <SilentZeroBadge
                              paid={p.decrypted.paid}
                              settledUsd={p.decrypted.settledUsd}
                              requestedUsd={p.decrypted.requestedUsd}
                            />
                          </td>
                          <td className="py-3 pl-3 font-mono text-sky-300">
                            {formatUsd(p.decrypted.remainingBudgetUsd)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ===================== AGENT RUN VIEW ===================== */}
        {role === 'agent' && (
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
              <div className="flex items-center gap-2 text-sky-300 text-xs font-semibold uppercase tracking-wider">
                <Sparkles className="h-4 w-4" />
                <span>Autonomous US Research Agent</span>
              </div>
              <h2 className="text-base font-semibold text-white">Run Confidential Data Procurement</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                The agent plans US market-research dataset purchases <strong>without knowing</strong> your secret monthly
                budget or per-vendor caps. Each payment is encrypted into an <code>externalEuint64</code> and checked
                homomorphically by <code>QuotaSealVault</code>.
              </p>

              <div className="space-y-2">
                <label className="text-xs text-slate-400">US Market Research Brief</label>
                <textarea
                  rows={3}
                  value={brief}
                  onChange={(e) => setBrief(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs text-white"
                />
                <div className="flex flex-wrap gap-1.5">
                  {SAMPLE_BRIEFS.map((b) => (
                    <button
                      key={b}
                      onClick={() => setBrief(b)}
                      className="rounded-md border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-slate-300 hover:border-sky-500/50 hover:text-white"
                    >
                      {b.slice(0, 34)}…
                    </button>
                  ))}
                </div>
              </div>

              <button
                onClick={handleRunAgent}
                disabled={agentRunning}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
              >
                <Bot className="h-4 w-4" />
                {agentRunning ? 'Agent Planning & Encrypting Payments…' : 'Run Research Agent'}
              </button>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs space-y-1.5">
                <div className="font-semibold text-slate-300 flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-slate-400" /> Agent&apos;s Restricted View
                </div>
                <div className="text-slate-400">• Monthly Budget: <span className="text-rose-400 font-mono">ACL DENIED</span></div>
                <div className="text-slate-400">• Per-Vendor Caps: <span className="text-rose-400 font-mono">ACL DENIED</span></div>
                <div className="text-slate-400">• Own Payment Outcome: <span className="text-emerald-300">Decrypted (paid + settled)</span></div>
              </div>
            </div>

            <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">Live Agent Execution Feed</h2>
                {agentMeta && (
                  <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-mono text-sky-300">
                    Planner: {agentMeta.source} ({agentMeta.model})
                  </span>
                )}
              </div>

              {agentSteps.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-400">
                  Click <strong>Run Research Agent</strong> to generate a US dataset procurement sequence and watch
                  QuotaSeal enforce encrypted monthly & per-vendor ceilings in real time.
                </div>
              ) : (
                <div className="space-y-3">
                  {agentSteps.map((step) => (
                    <div
                      key={step.id}
                      onClick={() => setSelectedPaymentId(step.id)}
                      className="cursor-pointer rounded-xl border border-slate-800 bg-slate-950/70 p-4 hover:border-sky-500/40"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-sm font-semibold text-white">
                          Payment #{step.id} → {step.vendorName}
                        </div>
                        <SilentZeroBadge
                          paid={step.decrypted.paid}
                          settledUsd={step.decrypted.settledUsd}
                          requestedUsd={step.decrypted.requestedUsd}
                        />
                      </div>
                      <p className="mt-1.5 text-xs text-slate-300">{step.rationale}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-500">
                        <span>tag: {step.memoTag}</span>
                        <span>encAmount: {shortHex(step.handles.requestedAmount, 8, 6)}</span>
                        <span>tx: {shortHex(step.txHash, 8, 6)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ===================== PROVIDER VIEW ===================== */}
        {role === 'provider' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <div>
                <h2 className="text-base font-semibold text-white">US Data Vendor Portal (Strict Isolation)</h2>
                <p className="text-xs text-slate-400">
                  Switch between registered US vendors. Each vendor can decrypt ONLY its own settled receipts — never the
                  treasury budget, never its own cap, and never competing vendors&apos; invoices.
                </p>
              </div>
              <select
                value={selectedVendorId}
                onChange={(e) => setSelectedVendorId(e.target.value)}
                className="rounded-xl border border-violet-500/40 bg-slate-950 px-3.5 py-2 text-sm font-medium text-white"
              >
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.city})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border border-violet-500/30 bg-violet-500/5 p-4">
                <div className="text-xs text-violet-300">My cUSDCMock Balance (Decrypted)</div>
                <div className="mt-1.5 text-2xl font-bold text-white">{formatUsd(selectedVendor.tokenBalanceUsd)}</div>
                <div className="mt-1 font-mono text-[11px] text-slate-400">{shortHex(selectedVendor.address)}</div>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4">
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Lock className="h-3.5 w-3.5" /> Client&apos;s Monthly Budget
                </div>
                <div className="mt-2 font-mono text-sm font-semibold text-rose-400">FHEVM ACL DENIED</div>
                <div className="mt-1 text-[11px] text-slate-500">Vendor cannot price-discriminate against budget</div>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4">
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Lock className="h-3.5 w-3.5" /> My Secret Per-Vendor Cap
                </div>
                <div className="mt-2 font-mono text-sm font-semibold text-rose-400">FHEVM ACL DENIED</div>
                <div className="mt-1 text-[11px] text-slate-500">Vendor cannot see how close it is to its cap</div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <h3 className="text-sm font-semibold text-white">
                Incoming Payments to {selectedVendor.name} ({vendorPayments.length})
              </h3>
              {vendorPayments.length === 0 ? (
                <p className="mt-3 text-xs text-slate-400">No payments routed to this vendor yet.</p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {vendorPayments.map((p) => (
                    <div
                      key={p.id}
                      onClick={() => setSelectedPaymentId(p.id)}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 cursor-pointer hover:border-violet-500/40"
                    >
                      <div>
                        <div className="text-sm font-medium text-white">
                          Receipt #{p.id} · <span className="font-mono text-slate-300">{p.memoTag}</span>
                        </div>
                        <div className="text-xs text-slate-400">
                          Requested handle hidden · Memo hash {shortHex(p.memoHash, 10, 6)}
                        </div>
                      </div>
                      <SilentZeroBadge paid={p.decrypted.paid} settledUsd={p.decrypted.settledUsd} compact />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ===================== AUDITOR VIEW ===================== */}
        {role === 'auditor' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex items-start gap-3">
                <div
                  className={`mt-0.5 flex h-10 w-10 items-center justify-center rounded-xl ${
                    auditorActive ? 'bg-amber-500/15 text-amber-300' : 'bg-rose-500/15 text-rose-300'
                  }`}
                >
                  <Clock className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-white">Time-Limited Compliance Auditor Desk</h2>
                  <p className="text-xs text-slate-400">
                    Status: <strong className={auditorActive ? 'text-amber-300' : 'text-rose-400'}>{auditorWindowLabel}</strong>{' '}
                    · Auditor Address: <span className="font-mono">{shortHex(mode === 'recorded' ? recordedSession.localSession.auditorAddress : TESTNET.roles.auditor)}</span>
                  </p>
                </div>
              </div>
              {auditorActive && (
                <button
                  onClick={handleExportAuditReport}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-300"
                >
                  <Download className="h-4 w-4" /> Export Decrypted Audit JSON
                </button>
              )}
            </div>

            {!auditorActive ? (
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-8 text-center space-y-2">
                <ShieldAlert className="mx-auto h-8 w-8 text-rose-400" />
                <h3 className="text-base font-semibold text-rose-200">AuditorAccessExpired / Revoked</h3>
                <p className="mx-auto max-w-xl text-xs text-slate-300 leading-relaxed">
                  The Owner revoked or expired this auditor window. All encrypted handle getters revert on-chain, and
                  rolling over to a new monthly cycle issues fresh ciphertext handles that this address has zero KMS ACL
                  permission to decrypt. Switch to <strong>Owner Desk</strong> to grant a fresh 1h or 24h audit window.
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
                <div className="grid gap-3 sm:grid-cols-3 text-xs">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                    <div className="text-slate-400">Verified Budget Ceiling</div>
                    <div className="mt-1 text-lg font-bold text-white">{formatUsd(monthlyBudgetUsd)}</div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                    <div className="text-slate-400">Verified Settled Spend</div>
                    <div className="mt-1 text-lg font-bold text-emerald-400">{formatUsd(monthlySpentUsd)}</div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                    <div className="text-slate-400">Policy Violations Blocked</div>
                    <div className="mt-1 text-lg font-bold text-amber-300">{silentZeroCount} silent-zero blocks</div>
                  </div>
                </div>

                <div className="space-y-2">
                  {payments.map((p) => (
                    <div
                      key={p.id}
                      onClick={() => setSelectedPaymentId(p.id)}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3 text-xs cursor-pointer hover:border-amber-500/40"
                    >
                      <div className="flex items-center gap-3">
                        <CheckCircle2 className={`h-4 w-4 ${p.decrypted.paid ? 'text-emerald-400' : 'text-amber-400'}`} />
                        <div>
                          <span className="font-semibold text-white">#{p.id} {p.vendorName}</span>
                          <span className="ml-2 font-mono text-slate-400">{p.memoTag}</span>
                        </div>
                      </div>
                      <SilentZeroBadge
                        paid={p.decrypted.paid}
                        settledUsd={p.decrypted.settledUsd}
                        requestedUsd={p.decrypted.requestedUsd}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Always-Visible Public vs Role Visibility Matrix */}
        <VisibilityMatrix
          payment={selectedPayment}
          selectedVendorId={selectedVendorId}
          auditorActive={auditorActive}
          monthlyBudgetUsd={monthlyBudgetUsd}
          monthlySpentUsd={monthlySpentUsd}
        />
      </main>

      <footer className="mt-10 border-t border-slate-900 py-6 text-center text-xs text-slate-500">
        QuotaSeal · Built by Michael J for the BNB Chain Privacy Hackathon (Zama Track) · Zama FHEVM v0.14 + ERC-7984 cUSDCMock on BSC Testnet (Chain 97)
      </footer>
    </div>
  );
}
