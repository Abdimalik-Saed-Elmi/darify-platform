"use client";

import { cn } from "@/lib/utils";
import {
  CHARGE_LABELS,
  CHARGE_TONES,
  invoiceChargeAmounts,
  invoiceCollectedCharges,
  nonZeroChargeTypes,
  remainingCharges,
  type InvoiceCollectedFields,
} from "@/lib/charges";
import { meterReadingLines, type InvoiceUtilityCharge } from "@/lib/utility-readings";
import {
  formatPeriodRange,
  invoiceChargePeriods,
  invoiceRentLines,
  type InvoiceRentPeriod,
} from "@/lib/billing-period";
import { formatMoney } from "./types";

type Props = {
  invoice: InvoiceCollectedFields & {
    /** Electricity/water lines show previous → current reading from these. */
    utilityCharges?: InvoiceUtilityCharge[] | null;
    /** Rent period; with these, each tile shows its own Billing Period. */
    periodStartDate?: string;
    periodEndDate?: string;
    /** Back rent + current on one invoice: one rent line per period. */
    rentPeriods?: InvoiceRentPeriod[] | null;
  };
  /** Show paid / due per charge (needs collected data or paidAmount). */
  showPaid?: boolean;
  className?: string;
};

/** One tile per non-zero charge on an Invoice: total, paid, due. */
export function InvoiceChargeLines({ invoice, showPaid = true, className }: Props) {
  const charges = invoiceChargeAmounts(invoice);
  const collected = invoiceCollectedCharges(invoice);
  const due = remainingCharges(charges, collected);
  const types = nonZeroChargeTypes(charges);
  if (types.length === 0) return null;
  const periods =
    invoice.periodStartDate && invoice.periodEndDate
      ? invoiceChargePeriods({
          ...invoice,
          periodStartDate: invoice.periodStartDate,
          periodEndDate: invoice.periodEndDate,
        })
      : {};
  const rentLines = invoiceRentLines(invoice);

  return (
    <div className={cn("grid grid-cols-1 gap-2 sm:grid-cols-2", className)}>
      {types.map((t) => {
        const tone = CHARGE_TONES[t];
        return (
          <div
            key={t}
            className={cn("rounded-lg border px-3 py-2", tone.border, tone.bg)}
          >
            <p
              className={cn(
                "text-[10px] font-semibold uppercase tracking-wide",
                tone.text,
              )}
            >
              {CHARGE_LABELS[t]}
            </p>
            <p className="mt-0.5 text-xs tabular-nums text-slate-700">
              Total {formatMoney(charges[t])}
              {showPaid && (
                <>
                  <span className="mx-1 text-slate-300">·</span>
                  Paid {formatMoney(collected[t])}
                  <span className="mx-1 text-slate-300">·</span>
                  <span className="font-semibold text-amber-800">
                    Due {formatMoney(due[t])}
                  </span>
                </>
              )}
            </p>
            {t === "RENT" && rentLines
              ? rentLines.map((line) => (
                  <p
                    key={line.key}
                    className="mt-0.5 flex justify-between gap-2 text-[11px] tabular-nums text-slate-500"
                  >
                    <span>
                      {line.label} · {formatPeriodRange(line.period.start, line.period.end)}
                    </span>
                    <span className="font-medium text-slate-700">{formatMoney(line.amount)}</span>
                  </p>
                ))
              : periods[t] && (
              <p className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                {formatPeriodRange(periods[t]!.start, periods[t]!.end)}
              </p>
            )}
            {meterReadingLines(invoice.utilityCharges, t).map((line, i) => (
              <p key={i} className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                {line}
              </p>
            ))}
          </div>
        );
      })}
    </div>
  );
}
