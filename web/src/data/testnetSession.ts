import flow from './bscTestnetFlow.json';
import type { PaymentRecordItem, VendorRecord } from '../lib/types';

type AnyRec = Record<string, any>;
const f = flow as unknown as AnyRec;

export const TESTNET = {
  chainId: 97,
  vault: '0x67400C535591d8Dd6cF7211a89A2eb816Fd45040',
  deployTx: '0x777b30f42a04bd1ea5b72b225f6a2d7e638cd1b4ac4dc7097bee8d87ae0426d5',
  cUSDCMock: '0xbD875FBC6048461f703691793049Da082CeF9e78',
  usdcMock: '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC',
  sourcify: 'https://repo.sourcify.dev/97/0x67400C535591d8Dd6cF7211a89A2eb816Fd45040',
  roles: f.roles as Record<string, string>,
  txs: f.txs as AnyRec[],
  auditor: f.decryption.auditor as AnyRec,
  budgetUsd: f.decryption.roles.owner.budgetUsd as number,
  spentUsd: f.decryption.roles.owner.spentUsd as number,
  budgetHandle: f.decryption.roles.owner.budgetHandle as string,
  spentHandle: f.decryption.roles.owner.spentHandle as string,
  roleBudgetAccess: f.decryption.roles as AnyRec,
  providers: f.decryption.providers as AnyRec[],
  balances: f.decryption.balances as AnyRec,
  rawPayments: f.decryption.payments as AnyRec[],
};

export const txUrl = (h: string) => 'https://testnet.bscscan.com/tx/' + h;
export const addrUrl = (a: string) => 'https://testnet.bscscan.com/address/' + a;

const META: Record<string, { city: string; category: string }> = {
  meridian: { city: 'New York, NY', category: 'US Equities & 10-K/10-Q' },
  clearsky: { city: 'Chicago, IL', category: 'US Supply Chain & Weather' },
  pulsegrid: { city: 'Austin, TX', category: 'US Consumer Analytics' },
};

const RATIONALE: Record<number, { rationale: string; invoiceRef: string; explanation: string }> = {
  0: {
    rationale: 'Pull Q4 2026 SEC 10-K filings for top 12 US retail chains to benchmark inventory turns.',
    invoiceRef: 'US-MERIDIAN-2026-1041',
    explanation: 'Settled: $260 is within the $1,200 monthly budget and Meridian\'s $400 cap.',
  },
  1: {
    rationale: 'Acquire I-80 and I-10 Midwest-to-West-Coast truckload spot rates and winter weather delays.',
    invoiceRef: 'US-CLEARSKY-2026-8820',
    explanation: 'Settled: $480 is within the remaining $940 budget and ClearSky\'s $550 cap.',
  },
  2: {
    rationale: 'Deep-dive SEC 8-K M&A feed ($220).',
    invoiceRef: 'US-MERIDIAN-2026-1049',
    explanation: 'Blocked (silent zero): $220 exceeds Meridian\'s remaining $140 cap, though $460 of budget was left.',
  },
  3: {
    rationale: 'December US metro shopping-center foot-traffic panel across 25 US MSAs.',
    invoiceRef: 'US-PULSEGRID-2026-3315',
    explanation: 'Settled: $310 is within the remaining $460 budget and PulseGrid\'s $450 cap.',
  },
  4: {
    rationale: 'US rail intermodal rate history ($200).',
    invoiceRef: 'US-CLEARSKY-2026-8831',
    explanation: 'Blocked (silent zero): $200 exceeds the remaining $150 monthly budget, though ClearSky had $70 of cap left.',
  },
};

function paymentTx(i: number): AnyRec {
  return TESTNET.txs.find((t) => String(t.step).startsWith('Agent payment #' + i + ':'))!;
}

export function testnetPayments(): PaymentRecordItem[] {
  return TESTNET.rawPayments.map((p) => {
    const o = p.views.owner;
    const tx = paymentTx(p.id);
    const m = RATIONALE[p.id];
    return {
      id: p.id,
      cycle: p.cycle,
      vendorId: p.provider,
      vendorName: TESTNET.providers.find((v) => v.id === p.provider)?.name ?? p.provider,
      vendorAddress: p.providerAddress,
      memoTag: p.memoTag,
      invoiceRef: m.invoiceRef,
      memoHash: p.memoHash,
      rationale: m.rationale,
      outcomeExplanation: m.explanation,
      txHash: tx.txHash,
      blockNumber: tx.blockNumber,
      gasUsed: tx.gasUsed,
      origin: 'bsc-testnet' as const,
      handles: o.handles,
      decrypted: {
        requestedUsd: o.requestedUsd,
        settledUsd: o.settledUsd,
        paid: o.paid,
        remainingBudgetUsd: o.remainingBudgetUsd,
        remainingVendorCapUsd: o.remainingProviderCapUsd,
      },
    };
  });
}

export function testnetVendors(): VendorRecord[] {
  return TESTNET.providers.map((v) => ({
    id: v.id,
    name: v.name,
    category: META[v.id].category,
    city: META[v.id].city,
    address: v.address,
    capHandle: v.capHandle,
    spentHandle: v.spentHandle,
    balanceHandle: TESTNET.balances[v.id].handle,
    capUsd: v.capUsd,
    spentUsd: v.spentUsd,
    tokenBalanceUsd: TESTNET.balances[v.id].balanceUsd,
  }));
}
