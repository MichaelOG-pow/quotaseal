import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { formatUsd } from '../lib/types';

interface Props {
  paid: boolean;
  settledUsd: number;
  requestedUsd?: number;
  compact?: boolean;
}

export function SilentZeroBadge({ paid, settledUsd, requestedUsd, compact = false }: Props) {
  if (paid) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>
          SETTLED — {formatUsd(settledUsd)} moved
        </span>
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-200"
      title="In Zama FHE / ERC-7984, over-budget or over-cap payments succeed on-chain without reverting, transferring encrypted 0 so the failure reason never leaks publicly. QuotaSeal decrypts ebool(paid) = false so you know $0.00 moved."
    >
      <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
      <span>
        {compact
          ? 'SILENT ZERO — $0.00'
          : `BLOCKED (SILENT ZERO) — $0.00 moved${requestedUsd ? ` (req ${formatUsd(requestedUsd)})` : ''}`}
      </span>
    </span>
  );
}
