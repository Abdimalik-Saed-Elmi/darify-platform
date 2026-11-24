"use client";

import { StatusPill } from "@/components/ui/data-table-cells";
import { cn } from "@/lib/utils";
import type { InvoiceRow } from "./types";
import {
  INVOICE_STATUS_LABELS,
  invoiceStatusTone,
  isInvoiceOverdue,
} from "./types";

type Props = {
  status: InvoiceRow["status"] | string;
  dueDate?: string | Date | null;
  className?: string;
  /** Compact overdue pill next to primary status. */
  showOverdueBadge?: boolean;
};

/**
 * Primary status: Unpaid / Partially paid / Paid.
 * Overdue is a secondary red badge, never the primary label.
 */
export function InvoiceStatusDisplay({
  status,
  dueDate,
  className,
  showOverdueBadge = true,
}: Props) {
  const label =
    status === "PARTIALLY_PAID"
      ? "Partially paid"
      : status in INVOICE_STATUS_LABELS
        ? INVOICE_STATUS_LABELS[status as InvoiceRow["status"]]
        : String(status).replace(/_/g, " ");
  const overdue = showOverdueBadge && isInvoiceOverdue(status, dueDate);

  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1", className)}>
      <StatusPill label={label} tone={invoiceStatusTone(status)} />
      {overdue && status !== "PARTIALLY_PAID" && (
        <span className="inline-flex rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-red-700 ring-1 ring-red-600/20">
          Overdue
        </span>
      )}
      {overdue && status === "PARTIALLY_PAID" && (
        <span className="inline-flex rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-red-700 ring-1 ring-red-600/20">
          Balance due
        </span>
      )}
    </span>
  );
}
