"use client";

import { cn } from "@/lib/utils";
import {
  CHARGE_SHORT_LABELS,
  CHARGE_TONES,
  nonZeroChargeTypes,
} from "@/lib/charges";
import { formatMoney } from "./types";
import type { PaymentAllocation } from "./payment-allocation";

type Props = {
  allocation: PaymentAllocation;
  /** Compact chips under table inputs. */
  compact?: boolean;
  className?: string;
};

/** True when the invoice carries more than one charge, so a breakdown adds information. */
export function allocationHasSplit(allocation: PaymentAllocation): boolean {
  return nonZeroChargeTypes(allocation.charges, allocation.fromThis).length > 1;
}

/**
 * Per-charge share of a payment: one coloured chip per charge it covers,
 * muted "unpaid" for charges on the invoice this payment left owing.
 */
export function PaymentAllocationBreakdown({
  allocation,
  compact = false,
  className,
}: Props) {
  const { fromThis, stillDueAfter } = allocation;
  const types = nonZeroChargeTypes(allocation.charges, fromThis);
  if (types.length === 0) return null;

  const items = types
    .map((t) => {
      const tone = CHARGE_TONES[t];
      const label = CHARGE_SHORT_LABELS[t];
      if (fromThis[t] > 0) {
        return (
          <span
            key={t}
            className={cn(
              "font-medium tabular-nums",
              tone.text,
              compact
                ? ""
                : cn("inline-flex items-center rounded-md px-1.5 py-0.5 ring-1", tone.bg, tone.ring),
            )}
          >
            {label} {formatMoney(fromThis[t])}
          </span>
        );
      }
      if (stillDueAfter[t] > 0) {
        return (
          <span key={t} className="tabular-nums text-slate-400">
            {label} unpaid
            {!compact ? ` · still due ${formatMoney(stillDueAfter[t])}` : ""}
          </span>
        );
      }
      return null;
    })
    .filter(Boolean);

  if (items.length === 0) return null;

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-1.5 gap-y-0.5",
        compact ? "mt-1 text-[10px] leading-tight" : "mt-1.5 text-xs",
        className,
      )}
    >
      {items.map((item, i) => (
        <span key={i} className="contents">
          {i > 0 && (
            <span className="text-slate-300" aria-hidden>
              ·
            </span>
          )}
          {item}
        </span>
      ))}
    </div>
  );
}
