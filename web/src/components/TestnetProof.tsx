import { ExternalLink } from 'lucide-react';
import { TESTNET, txUrl, addrUrl } from '../data/testnetSession';
import { formatUsd, shortHex } from '../lib/types';

function TxLink({ hash }: { hash: string }) {
  return (
    <a href={txUrl(hash)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-sky-300 hover:underline">
      {shortHex(hash, 10, 6)} <ExternalLink className="h-3 w-3" />
    </a>
  );
}

function AddrLink({ address }: { address: string }) {
  return (
    <a href={addrUrl(address)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-sky-300 hover:underline">
      {address} <ExternalLink className="h-3 w-3" />
    </a>
  );
}

const ROLE_LABEL: Record<string, string> = {
  owner: 'Owner',
  auditor: 'Auditor',
  agent: 'AI agent',
  meridian: 'Meridian (provider)',
  clearsky: 'ClearSky (provider)',
  pulsegrid: 'PulseGrid (provider)',
};

function cell(view: any, field: 'requestedUsd' | 'settledUsd' | 'paid' | 'remainingBudgetUsd') {
  if (!view || view.getter !== 'allowed') return <span className="text-rose-300">getter reverts: UnauthorizedRole</span>;
  const v = view[field];
  if (v === null || v === undefined) return <span className="text-slate-500">hidden (handle zeroed, no ACL)</span>;
  if (field === 'paid') return v ? <span className="text-emerald-300">true · settled</span> : <span className="text-amber-300">false · silent zero</span>;
  return <span>{formatUsd(v)}</span>;
}

export function TestnetProof() {
  const roles = ['owner', 'auditor', 'agent', 'meridian', 'clearsky', 'pulsegrid'];
  const exp = TESTNET.auditor.expiresAtIso as string;
  return (
    <section id="testnet-proof" className="space-y-5 rounded-2xl border border-emerald-500/30 bg-slate-900/70 p-5 shadow-xl">
      <div>
        <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400">On-chain proof · BNB Smart Chain testnet (chain 97)</div>
        <h2 className="mt-1 text-lg font-semibold text-white">Real testnet transactions and per-role user decryption</h2>
      </div>

      <div className="grid gap-3 text-xs md:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="text-slate-400">QuotaSealVault (verified on Sourcify, exact match)</div>
          <AddrLink address={TESTNET.vault} />
          <div className="mt-1 text-slate-400">Deploy tx</div>
          <TxLink hash={TESTNET.deployTx} />
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-1">
          <div><span className="text-slate-400">Zama cUSDCMock (ERC-7984): </span><AddrLink address={TESTNET.cUSDCMock} /></div>
          <div><span className="text-slate-400">Underlying USDCMock: </span><AddrLink address={TESTNET.usdcMock} /></div>
          <div><span className="text-slate-400">Auditor grant: </span><span className="text-slate-200">7 days, expires {exp.replace('T', ' ').replace('.000Z', '')} UTC</span></div>
        </div>
      </div>

      <div className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
        {Object.entries(TESTNET.roles).map(([role, address]) => (
          <div key={role} className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
            <div className="text-slate-400">{ROLE_LABEL[role] ?? role}</div>
            <a href={addrUrl(address)} target="_blank" rel="noreferrer" className="font-mono text-sky-300 hover:underline">{shortHex(address, 10, 6)}</a>
          </div>
        ))}
      </div>

      <div>
        <h3 className="mb-2 text-sm font-semibold text-white">Transaction log ({TESTNET.txs.length + 1} transactions, all successful)</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-3">Step</th>
                <th className="py-2 px-3">Sender</th>
                <th className="py-2 px-3">Block</th>
                <th className="py-2 px-3">Gas used</th>
                <th className="py-2 pl-3">BscScan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              <tr>
                <td className="py-2 pr-3 text-slate-200">Deploy QuotaSealVault (agent set in constructor)</td>
                <td className="py-2 px-3 text-slate-400">owner</td>
                <td className="py-2 px-3 font-mono text-slate-400">151497376</td>
                <td className="py-2 px-3 font-mono text-slate-400">2,365,487</td>
                <td className="py-2 pl-3"><TxLink hash={TESTNET.deployTx} /></td>
              </tr>
              {TESTNET.txs.map((t) => (
                <tr key={t.txHash}>
                  <td className="py-2 pr-3 text-slate-200">{t.step}</td>
                  <td className="py-2 px-3 text-slate-400">{t.role}</td>
                  <td className="py-2 px-3 font-mono text-slate-400">{t.blockNumber}</td>
                  <td className="py-2 px-3 font-mono text-slate-400">{Number(t.gasUsed).toLocaleString('en-US')}</td>
                  <td className="py-2 pl-3"><TxLink hash={t.txHash} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 className="mb-1 text-sm font-semibold text-white">What each role decrypted (user decryption via Zama relayer, signed permit per role)</h3>
        <p className="mb-2 text-xs text-slate-400">
          Owner and auditor decrypted the budget: {formatUsd(TESTNET.budgetUsd)} budget, {formatUsd(TESTNET.spentUsd)} spent.
          Agent budget getter: {String(TESTNET.roleBudgetAccess.agent.budgetGetter)}. Meridian budget getter: {String(TESTNET.roleBudgetAccess.meridian.budgetGetter)}.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-3">Payment</th>
                {roles.map((r) => <th key={r} className="py-2 px-3">{ROLE_LABEL[r]}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {TESTNET.rawPayments.map((p) => (
                <tr key={p.id}>
                  <td className="py-2 pr-3 text-slate-200">#{p.id} <span className="font-mono text-slate-400">{p.memoTag}</span></td>
                  {roles.map((r) => {
                    const v = p.views[r];
                    return (
                      <td key={r} className="py-2 px-3 align-top">
                        {v && v.getter === 'allowed' ? (
                          <div className="space-y-0.5">
                            <div>{cell(v, 'paid')}</div>
                            <div className="text-slate-300">settled {v.settledUsd === null ? '—' : formatUsd(v.settledUsd)}</div>
                            <div className="text-slate-500">requested {v.requestedUsd === null ? 'hidden' : formatUsd(v.requestedUsd)}</div>
                          </div>
                        ) : (
                          <span className="text-rose-300">UnauthorizedRole</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
          {TESTNET.providers.map((v) => (
            <div key={v.id} className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
              <div className="text-slate-300">{v.name}</div>
              <div className="text-slate-400">cUSDCMock balance decrypted by provider: <span className="text-emerald-300">{formatUsd(TESTNET.balances[v.id].balanceUsd)}</span></div>
              <div className="text-slate-500">Provider decrypting its own cap: {v.providerCanDecryptOwnCap ? 'allowed' : 'denied by ACL'}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
