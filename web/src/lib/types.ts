export type RoleTab = 'owner' | 'agent' | 'provider' | 'auditor';
export type AppMode = 'testnet' | 'recorded' | 'live-bsc';

export interface VendorRecord {
  id: string;
  name: string;
  category: string;
  city: string;
  address: string;
  capHandle: string;
  spentHandle: string;
  balanceHandle: string;
  capUsd: number;
  spentUsd: number;
  tokenBalanceUsd: number;
}

export interface PaymentRecordItem {
  id: number;
  cycle: number;
  vendorId: string;
  vendorName: string;
  vendorAddress: string;
  memoTag: string;
  invoiceRef: string;
  memoHash: string;
  rationale: string;
  outcomeExplanation: string;
  txHash: string;
  blockNumber: string;
  gasUsed: string;
  origin: 'recorded-fhevm' | 'interactive-sim' | 'bsc-testnet';
  handles: {
    requestedAmount: string;
    settledAmount: string;
    paid: string;
    remainingBudgetAfter: string;
    remainingProviderCapAfter: string;
  };
  decrypted: {
    requestedUsd: number;
    settledUsd: number;
    paid: boolean;
    remainingBudgetUsd: number;
    remainingVendorCapUsd: number;
  };
}

export interface BscLiveStatus {
  connected: boolean;
  chainId: number;
  blockNumber?: string;
  cUSDCMock: string;
  tokenSymbol?: string;
  tokenDecimals?: number;
  error?: string;
}

export function formatUsd(n: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

export function shortHex(hex: string, left = 6, right = 4): string {
  if (!hex || hex.length <= left + right + 2) return hex;
  return `${hex.slice(0, left + 2)}…${hex.slice(-right)}`;
}

export function deterministicHex(seed: string): string {
  let h1 = 0xdeadbeef ^ seed.length;
  let h2 = 0x41c6ce57 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  const parts: string[] = [];
  for (let k = 0; k < 8; k++) {
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    parts.push(((h1 >>> 0) ^ (h2 >>> 0)).toString(16).padStart(8, '0'));
  }
  return '0x' + parts.join('');
}
