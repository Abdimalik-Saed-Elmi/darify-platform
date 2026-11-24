"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { CreditCard } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { StatusPill } from "@/components/ui/data-table-cells";
import {
  formatMoney,
  PAYMENT_STATUS_LABELS,
  paymentStatusTone,
} from "@/app/dashboard/admin/financial/_components/types";

export type TenantPaymentRow = {
  id: string;
  amount: number;
  receiptNumber: string;
  paidAt: string;
  status: "PAID" | "PARTIAL" | "REFUNDED";
  gatewayReference?: string | null;
  notes?: string | null;
  paymentMethod: { name: string };
  invoice: { id: string; invoiceNumber: string } | null;
  unit: {
    unitNumber: string;
    building: { name: string };
  } | null;
};

export function TenantPaymentHistoryList() {
  const { data: payments = [], isLoading, error } = useQuery({
    queryKey: ["tenant-payments"],
    queryFn: async () => {
      const res = await apiFetch<TenantPaymentRow[]>("/api/v1/tenant/payments");
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load payments");
      }
      return res.data ?? [];
    },
    staleTime: 30_000,
  });

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {(error as Error).message}
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="p-4">
        <DataTableSkeleton />
      </div>
    );
  }

  if (payments.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
          <CreditCard className="h-6 w-6 text-slate-400" />
        </div>
        <h2 className="text-sm font-medium text-slate-900">No payments yet</h2>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          Your payment history will appear here after you pay an invoice.
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/80 text-left text-[11px] uppercase tracking-wide text-slate-500">
            <th className="px-4 py-3 font-semibold">Receipt</th>
            <th className="px-4 py-3 font-semibold">Invoice</th>
            <th className="px-4 py-3 font-semibold">Property</th>
            <th className="px-4 py-3 font-semibold">Date</th>
            <th className="px-4 py-3 font-semibold">Method</th>
            <th className="px-4 py-3 font-semibold">Status</th>
            <th className="px-4 py-3 text-right font-semibold">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {payments.map((p) => (
            <tr key={p.id} className="hover:bg-slate-50/60">
              <td className="px-4 py-3.5 font-medium text-slate-900">
                {p.receiptNumber}
              </td>
              <td className="px-4 py-3.5">
                {p.invoice ? (
                  <Link
                    href={`/dashboard/tenant/invoices/${p.invoice.id}`}
                    className="font-medium text-sky-700 hover:underline"
                  >
                    {p.invoice.invoiceNumber}
                  </Link>
                ) : (
                  <span className="text-slate-400">—</span>
                )}
              </td>
              <td className="px-4 py-3.5 text-slate-600">
                {p.unit
                  ? `${p.unit.building.name} · ${p.unit.unitNumber}`
                  : "—"}
              </td>
              <td className="px-4 py-3.5 text-slate-600">
                {new Date(p.paidAt).toLocaleDateString()}
              </td>
              <td className="px-4 py-3.5 text-slate-600">{p.paymentMethod.name}</td>
              <td className="px-4 py-3.5">
                <StatusPill
                  label={PAYMENT_STATUS_LABELS[p.status]}
                  tone={paymentStatusTone(p.status)}
                />
              </td>
              <td
                className={`px-4 py-3.5 text-right font-semibold tabular-nums ${
                  p.status === "REFUNDED"
                    ? "text-slate-500 line-through"
                    : "text-emerald-700"
                }`}
              >
                {formatMoney(p.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
