"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  CHARGE_LABELS,
  CHARGE_TONES,
  round2,
  totalOfCharges,
} from "@/lib/charges";
import { formatMoney } from "./types";
import {
  defaultSplitDraft,
  invoiceRemaining,
  parseSplitDraft,
  splitChargeTypes,
  syncSplitDraftOnEdit,
  type ChargeSplitDraft,
  type InvoiceAllocationFields,
} from "./payment-allocation";

type Props = {
  invoice: InvoiceAllocationFields;
  amount: number;
  draft: ChargeSplitDraft;
  onChange: (draft: ChargeSplitDraft) => void;
  error?: string | null;
  compact?: boolean;
  className?: string;
};

/** Per-charge inputs for splitting a payment across an invoice's charges. */
export function ChargeSplitFields({
  invoice,
  amount,
  draft,
  onChange,
  error,
  compact = false,
  className,
}: Props) {
  const types = splitChargeTypes(invoice);
  const remaining = invoiceRemaining(invoice);
  const P = Number.isFinite(amount) && amount > 0 ? round2(amount) : 0;
  const allocated = totalOfCharges(parseSplitDraft(draft));
  const unallocated = round2(P - allocated);

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
          Apply payment to
        </p>
        <button
          type="button"
          className="text-[11px] font-medium text-sky-700 hover:underline"
          onClick={() => onChange(defaultSplitDraft(invoice, P))}
        >
          Reset to default
        </button>
      </div>
      <div
        className={cn(
          "grid gap-3",
          compact ? "grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3",
        )}
      >
        {types.map((t) => (
          <div key={t} className="space-y-1">
            <Label className={cn("text-sm font-medium", CHARGE_TONES[t].text)}>
              {CHARGE_LABELS[t]}
            </Label>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={draft[t]}
              onChange={(e) =>
                onChange(syncSplitDraftOnEdit(invoice, P, draft, t, e.target.value))
              }
              className="tabular-nums"
            />
            <p className="text-[11px] tabular-nums text-slate-500">
              Owes {formatMoney(remaining[t])}
              {t === "RENT" ? " · takes any overpayment" : ""}
            </p>
          </div>
        ))}
      </div>
      {error ? (
        <p className="text-xs text-amber-700">{error}</p>
      ) : Math.abs(unallocated) > 0.009 ? (
        <p className="text-xs tabular-nums text-amber-700">
          {unallocated > 0
            ? `${formatMoney(unallocated)} not yet assigned`
            : `${formatMoney(-unallocated)} over the payment amount`}
        </p>
      ) : null}
    </div>
  );
}
