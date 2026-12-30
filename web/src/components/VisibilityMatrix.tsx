import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { formatUsd, shortHex, type PaymentRecordItem } from '../lib/types';

interface Props {
  payment: PaymentRecordItem | null;
  selectedVendorId: string;
  auditorActive: boolean;
  monthlyBudgetUsd: number;
  monthlySpentUsd: number;
}

export function VisibilityMatrix({
  payment,
  selectedVendorId,
  auditorActive,
  monthlyBudgetUsd,
  monthlySpentUsd,
}: Props) {
  if (!payment) return null;

  const isSelectedVendorRecipient = payment.vendorId === selectedVendorId;

  const rows = [
    {
      field: 'Monthly Budget & Total Spent',
      publicChain: 'Opaque 32-byte euint64 handle',
      owner: `${formatUsd(monthlyBudgetUsd)} budget / ${formatUsd(monthlySpentUsd)} spent`,
      agent: 'ACL DENIED (UnauthorizedRole)',
      provider: 'ACL DENIED (UnauthorizedRole)',
      auditor: auditorActive
        ? `${formatUsd(monthlyBudgetUsd)} budget / ${formatUsd(monthlySpentUsd)} spent`
        : 'EXPIRED / REVOKED',
    },
    {
      field: 'Vendor Address, Timestamp & Memo Tag',
      publicChain: `${shortHex(payment.vendorAddress)} · ${payment.memoTag}`,
      owner: `${payment.vendorName} · ${payment.memoTag}`,
      agent: `${payment.vendorName} · ${payment.memoTag}`,
      provider: `${payment.vendorName} · ${payment.memoTag}`,
      auditor: `${payment.vendorName} · ${payment.memoTag}`,
    },
    {
      field: 'Requested Amount (euint64)',
      publicChain: shortHex(payment.handles.requestedAmount, 10, 6),
      owner: formatUsd(payment.decrypted.requestedUsd),
      agent: formatUsd(payment.decrypted.requestedUsd),
      provider: 'HIDDEN (0x0000… handle zeroed)',
      auditor: auditorActive ? formatUsd(payment.decrypted.requestedUsd) : 'EXPIRED / REVOKED',
    },
    {
      field: 'Settled Amount (euint64)',
      publicChain: shortHex(payment.handles.settledAmount, 10, 6),
      owner: formatUsd(payment.decrypted.settledUsd),
      agent: formatUsd(payment.decrypted.settledUsd),
      provider: isSelectedVendorRecipient
        ? formatUsd(payment.decrypted.settledUsd)
        : 'ACL DENIED (Different vendor)',
      auditor: auditorActive ? formatUsd(payment.decrypted.settledUsd) : 'EXPIRED / REVOKED',
    },
    {
      field: 'Funds Actually Moved? (ebool paid)',
      publicChain: shortHex(payment.handles.paid, 10, 6),
      owner: payment.decrypted.paid ? 'true (SETTLED)' : 'false (SILENT ZERO)',
      agent: payment.decrypted.paid ? 'true (SETTLED)' : 'false (SILENT ZERO)',
      provider: isSelectedVendorRecipient
        ? payment.decrypted.paid
          ? 'true (SETTLED)'
          : 'false (SILENT ZERO)'
        : 'ACL DENIED (Different vendor)',
      auditor: auditorActive
        ? payment.decrypted.paid
          ? 'true (SETTLED)'
          : 'false (SILENT ZERO)'
        : 'EXPIRED / REVOKED',
    },
    {
      field: 'Remaining Budget & Vendor Cap After Tx',
      publicChain: shortHex(payment.handles.remainingBudgetAfter, 10, 6),
      owner: `Budget ${formatUsd(payment.decrypted.remainingBudgetUsd)} · Cap ${formatUsd(payment.decrypted.remainingVendorCapUsd)}`,
      agent: 'HIDDEN (prevents budget probing)',
      provider: 'HIDDEN (cannot infer client budget)',
      auditor: auditorActive
        ? `Budget ${formatUsd(payment.decrypted.remainingBudgetUsd)} · Cap ${formatUsd(payment.decrypted.remainingVendorCapUsd)}`
        : 'EXPIRED / REVOKED',
    },
  ];

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold uppercase tracking-wider">
            <ShieldCheck className="h-4 w-4" />
            <span>Confidentiality & Threat Model Inspector</span>
          </div>
          <h2 className="mt-1 text-lg font-semibold text-white">
            What the Public Chain Sees vs. What Each Role Sees — Payment #{payment.id} ({payment.memoTag})
          </h2>
        </div>
        <div className="text-xs text-slate-400 font-mono">
          tx: {shortHex(payment.txHash, 10, 8)}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-2.5 pr-4 font-semibold">On-Chain Field</th>
              <th className="py-2.5 px-3 font-semibold">
                <span className="inline-flex items-center gap-1 text-slate-300">
                  <EyeOff className="h-3.5 w-3.5 text-slate-400" /> Public BscScan
                </span>
              </th>
              <th className="py-2.5 px-3 font-semibold text-emerald-300">
                <span className="inline-flex items-center gap-1">
                  <Eye className="h-3.5 w-3.5" /> Owner
                </span>
              </th>
              <th className="py-2.5 px-3 font-semibold text-sky-300">AI Agent</th>
              <th className="py-2.5 px-3 font-semibold text-violet-300">
                Provider ({isSelectedVendorRecipient ? 'Recipient' : 'Other'})
              </th>
              <th className="py-2.5 pl-3 font-semibold text-amber-300">
                Auditor ({auditorActive ? 'Active' : 'Expired'})
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {rows.map((r) => (
              <tr key={r.field} className="hover:bg-slate-800/30">
                <td className="py-2.5 pr-4 font-medium text-slate-200">{r.field}</td>
                <td className="py-2.5 px-3 font-mono text-slate-400">{r.publicChain}</td>
                <td className="py-2.5 px-3 text-emerald-200">{r.owner}</td>
                <td className="py-2.5 px-3 text-sky-200">
                  {r.agent.includes('DENIED') || r.agent.includes('HIDDEN') ? (
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <Lock className="h-3 w-3" /> {r.agent}
                    </span>
                  ) : (
                    r.agent
                  )}
                </td>
                <td className="py-2.5 px-3 text-violet-200">
                  {r.provider.includes('DENIED') || r.provider.includes('HIDDEN') ? (
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <Lock className="h-3 w-3" /> {r.provider}
                    </span>
                  ) : (
                    r.provider
                  )}
                </td>
                <td className="py-2.5 pl-3 text-amber-200">
                  {r.auditor.includes('EXPIRED') ? (
                    <span className="inline-flex items-center gap-1 text-rose-400">
                      <Lock className="h-3 w-3" /> {r.auditor}
                    </span>
                  ) : (
                    r.auditor
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-xs text-slate-400 leading-relaxed">
        <strong className="text-slate-300">Honest leakage disclosure:</strong> BNB Smart Chain still reveals{' '}
        <em>that</em> a transaction occurred, its timestamp, the agent and vendor addresses, gas used, and the non-sensitive{' '}
        <code>memoTag</code>. Every dollar figure (monthly budget, per-vendor cap, requested amount, settled amount, and whether
        a transfer silently zeroed out) remains encrypted end-to-end under Zama FHEVM ACL.
      </p>
    </section>
  );
}
