"use client";

import { cn } from "@/lib/utils";
import {
  CHARGE_SHORT_LABELS,
  CHARGE_TONES,
  nonZeroChargeTypes,
} from "@/lib/charges";
import { formatMoney } from "./types";
import {
  invoiceCharges,
  invoicePriorPaid,
  invoiceRemaining,
  type InvoiceAllocationFields,
} from "./payment-allocation";

type Props = {
  invoice: InvoiceAllocationFields & {
    totalAmount: number;
    paidAmount: number;
    balance: number;
  };
  /** Dense row for table cells / picker lists. */
  compact?: boolean;
  /** Emphasize remaining as the primary figure (picker / banner). */
  emphasizeDue?: boolean;
  className?: string;
  align?: "left" | "right";
};

/**
 * Full invoice money picture: Total · Paid · Remaining,
 * plus one lane per charge when the invoice carries more than one.
 */
export function InvoiceDueSummary({
  invoice,
  compact = false,
  emphasizeDue = false,
  className,
  align = "left",
}: Props) {
  const charges = invoiceCharges(invoice);
  const types = nonZeroChargeTypes(charges);
  const lanes =
    types.length > 1
      ? { charges, paid: invoicePriorPaid(invoice), due: invoiceRemaining(invoice) }
      : null;

  const laneRows = lanes && (
    <div
      className={cn(
        "space-y-0.5 leading-snug",
        emphasizeDue ? "mt-1" : "mt-0.5 text-slate-500",
        compact ? "text-[9px]" : "text-[10px]",
        align === "right" && "text-right",
      )}
    >
      {types.map((t) => (
        <p key={t}>
          <span className={cn("font-medium", CHARGE_TONES[t].text)}>
            {CHARGE_SHORT_LABELS[t]}
          </span>{" "}
          <span className="text-slate-500">{formatMoney(lanes.charges[t])}</span>
          <span className="mx-1 text-slate-300">·</span>
          <span className="text-emerald-700">paid {formatMoney(lanes.paid[t])}</span>
          <span className="mx-1 text-slate-300">·</span>
          <span className="text-amber-700">due {formatMoney(lanes.due[t])}</span>
        </p>
      ))}
    </div>
  );

  if (emphasizeDue) {
    return (
      <div
        className={cn(
          "tabular-nums",
          align === "right" && "text-right",
          className,
        )}
      >
        <p
          className={cn(
            "font-semibold text-slate-900",
            compact ? "text-sm" : "text-base",
          )}
        >
          {formatMoney(invoice.balance)}
        </p>
        <p
          className={cn(
            "mt-0.5 leading-snug text-slate-500",
            compact ? "text-[10px]" : "text-xs",
          )}
        >
          <span className="text-slate-600">
            Total {formatMoney(invoice.totalAmount)}
          </span>
          <span className="mx-1 text-slate-300">·</span>
          <span className="text-emerald-700">
            Paid {formatMoney(invoice.paidAmount)}
          </span>
          <span className="mx-1 text-slate-300">·</span>
          <span className="text-amber-700">
            Due {formatMoney(invoice.balance)}
          </span>
        </p>
        {laneRows}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "tabular-nums",
        align === "right" && "text-right",
        className,
      )}
    >
      <p
        className={cn(
          "leading-snug text-slate-600",
          compact ? "text-[10px]" : "text-xs",
        )}
      >
        <span>
          Total{" "}
          <span className="font-medium text-slate-800">
            {formatMoney(invoice.totalAmount)}
          </span>
        </span>
        <span className="mx-1 text-slate-300">·</span>
        <span className="text-emerald-700">
          Paid{" "}
          <span className="font-medium">{formatMoney(invoice.paidAmount)}</span>
        </span>
        <span className="mx-1 text-slate-300">·</span>
        <span className="text-amber-700">
          Due{" "}
          <span className="font-medium">{formatMoney(invoice.balance)}</span>
        </span>
      </p>
      {laneRows}
    </div>
  );
}
