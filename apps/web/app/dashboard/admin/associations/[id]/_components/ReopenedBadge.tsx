"use client";

// Follows: app/dashboard/admin/financial/_components/InvoiceStatusDisplay.tsx:38-50 (the secondary badge beside the primary
// status) and components/pdf-html/AssocLevyNoticePdfTemplate.tsx:59-67 (the "Reopened {date}" mark). Catalogue row 18.
// A levy reopened by a cancelled payment is marked, with the date, so nobody "fixes" a true statement by hand.

import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";
import { cn } from "@/lib/utils";
import { moneyMinor, type LevyReopening } from "./levy-types";

/** The amber secondary badge ("waiting or owed" tone, pattern 14); renders nothing for a levy never reopened. */
export function ReopenedBadge({
  reopened,
  reopenedOn,
  className,
}: {
  reopened: boolean;
  reopenedOn: string | null;
  className?: string;
}) {
  if (!reopened) return null;
  return (
    <span
      className={cn(
        "inline-flex rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800 ring-1 ring-amber-600/20",
        className,
      )}
    >
      Reopened {formatOwnerInvoiceDate(reopenedOn)}
    </span>
  );
}

/** Each reopening in a `text-[11px]` line under the badge: which receipt was cancelled, for how much, and why. */
export function ReopeningLines({ reopenings }: { reopenings: LevyReopening[] }) {
  if (!reopenings.length) return null;
  return (
    <div className="mt-1 space-y-0.5">
      {reopenings.map((r, i) => (
        <p key={`${r.receiptNumber}-${i}`} className="text-[11px] text-slate-500">
          {formatOwnerInvoiceDate(r.reopenedAt)}: receipt {r.receiptNumber} ({moneyMinor(r.amountMinor)}) was cancelled
          {r.reason ? `: ${r.reason}` : ""}
        </p>
      ))}
    </div>
  );
}
