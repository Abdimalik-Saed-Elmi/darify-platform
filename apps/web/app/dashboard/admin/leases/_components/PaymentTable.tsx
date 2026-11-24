"use client";

import Link from "@/lib/portal-link";
import type { LeasePaymentRow } from "./types";
import {
  LEASE_PAYMENT_STATUS_LABELS,
  formatCurrency,
  formatDate,
  paymentStatusTone,
} from "./types";

type Props = {
  currency: string;
  rows: LeasePaymentRow[];
};

/**
 * Read-only list of the lease's Payments. Payments are only recorded against
 * Invoices (Financial > Payments), never from the lease itself.
 */
export function PaymentTable({ currency, rows }: Props) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
          <tr>
            <th className="px-3 py-2">Receipt</th>
            <th className="px-3 py-2">Paid at</th>
            <th className="px-3 py-2">Amount</th>
            <th className="px-3 py-2">Method</th>
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2">Invoice</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                No payments recorded for this lease yet.
              </td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={r.id} className="border-t border-slate-100">
                <td className="px-3 py-2">
                  <Link
                    href={`/dashboard/admin/financial/payments/${r.id}`}
                    className="font-mono text-xs font-medium text-primary hover:underline"
                  >
                    {r.receiptNumber || `${r.id.slice(0, 8)}…`}
                  </Link>
                </td>
                <td className="px-3 py-2">{formatDate(r.paidAt)}</td>
                <td className="px-3 py-2 font-medium">
                  {formatCurrency(r.amount, currency)}
                </td>
                <td className="px-3 py-2">{r.paymentMethod?.name ?? "—"}</td>
                <td className="px-3 py-2">
                  <span
                    className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${paymentStatusTone(r.status)}`}
                  >
                    {LEASE_PAYMENT_STATUS_LABELS[r.status] ?? r.status}
                  </span>
                </td>
                <td className="px-3 py-2">
                  {r.invoice ? (
                    <Link
                      href={`/dashboard/admin/financial/invoices/${r.invoice.id}`}
                      className="font-mono text-xs text-primary hover:underline"
                    >
                      {r.invoice.invoiceNumber}
                    </Link>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
