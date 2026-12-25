"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Building2,
  Calendar,
  ChevronLeft,
  CreditCard,
  FileText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/data-table-cells";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import {
  formatMoney,
  PAYMENT_STATUS_LABELS,
  paymentStatusTone,
  type InvoiceRow,
} from "@/app/dashboard/admin/financial/_components/types";
import { InvoiceStatusDisplay } from "@/app/dashboard/admin/financial/_components/InvoiceStatusDisplay";
import { InvoiceChargeLines } from "@/app/dashboard/admin/financial/_components/InvoiceChargeLines";
import { invoiceChargeAmounts } from "@/lib/charges";
import {
  formatPeriodSummary,
  hasMixedChargePeriods,
  invoicePeriodSummary,
  invoiceRentLines,
} from "@/lib/billing-period";
import { TenantPageShell } from "../../_components/TenantPageShell";
import { StatCard } from "../../_components/StatCard";
import { TenantWaafiPaySection } from "./TenantWaafiPaySection";
import { CurrencyIcon } from "@/components/ui/currency-icon";

type InvoicePayment = {
  id: string;
  amount: number;
  receiptNumber: string;
  paidAt: string;
  status: "PAID" | "PARTIAL" | "REFUNDED";
  gatewayReference?: string | null;
  notes?: string | null;
  paymentMethod: { name: string };
};

type InvoiceDetail = InvoiceRow & {
  allowWaafiPay?: boolean;
  payments?: InvoicePayment[];
};

export function TenantInvoiceDetailView() {
  const params = useParams();
  const searchParams = useSearchParams();
  const invoiceId = params?.id as string;
  const openWaafi = searchParams.get("pay") === "waafi";

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["tenant-invoice", invoiceId],
    queryFn: async () => {
      const res = await apiFetch<InvoiceDetail>(
        `/api/v1/tenant/invoices/${invoiceId}`,
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load invoice");
      }
      const waafiPayAvailable = Boolean(
        (res as { waafiPayAvailable?: boolean }).waafiPayAvailable,
      );
      return { invoice: res.data, waafiPayAvailable };
    },
    enabled: !!invoiceId,
  });

  if (!invoiceId) return null;

  if (isLoading) {
    return (
      <TenantPageShell maxWidth="max-w-5xl">
        <div className="animate-pulse space-y-4">
          <div className="h-8 w-48 rounded bg-slate-200" />
          <div className="h-32 rounded-xl bg-slate-100" />
        </div>
      </TenantPageShell>
    );
  }

  if (error || !data) {
    return (
      <TenantPageShell maxWidth="max-w-5xl">
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {(error as Error)?.message || "Invoice not found"}
        </div>
        <Button variant="outline" className="mt-4" asChild>
          <Link href="/dashboard/tenant/invoices">
            <ChevronLeft className="mr-1.5 h-4 w-4" />
            Back to invoices
          </Link>
        </Button>
      </TenantPageShell>
    );
  }

  const { invoice, waafiPayAvailable } = data;
  const canPayWaafi =
    waafiPayAvailable &&
    invoice.allowWaafiPay !== false &&
    !["PAID", "CANCELLED"].includes(invoice.status) &&
    invoice.balance > 0;

  // Several Billing Periods (back rent, utilities month): "Rent: Aug – Oct 2026 · Utilities: Sep 2026".
  const periodLabel =
    hasMixedChargePeriods(invoice) || invoiceRentLines(invoice)
      ? formatPeriodSummary(invoicePeriodSummary(invoice))
      : `${new Date(invoice.periodStartDate).toLocaleDateString()} – ${new Date(invoice.periodEndDate).toLocaleDateString()}`;

  return (
    <TenantPageShell maxWidth="max-w-5xl">
      <div className="space-y-6">
        <nav className="flex items-center gap-2 text-sm text-slate-500">
          <Link href="/dashboard/tenant" className="hover:text-slate-900">
            Home
          </Link>
          <span className="text-slate-300">/</span>
          <Link href="/dashboard/tenant/invoices" className="hover:text-slate-900">
            Invoices
          </Link>
          <span className="text-slate-300">/</span>
          <span className="font-medium text-slate-900">{invoice.invoiceNumber}</span>
        </nav>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="h-1 bg-linear-to-r from-teal-500 to-emerald-500" />
          <div className="flex flex-col gap-4 p-5 md:flex-row md:items-start md:justify-between md:p-6">
            <div className="space-y-2">
              <InvoiceStatusDisplay
                status={invoice.status}
                dueDate={invoice.dueDate}
              />
              <h1 className="text-xl font-bold text-slate-900 md:text-2xl">
                {invoice.invoiceNumber}
              </h1>
              <p className="text-sm text-slate-500">
                {invoice.unit.building.name} · {invoice.unit.unitNumber}
              </p>
            </div>
            <Button variant="outline" className="shrink-0 border-slate-200" asChild>
              <Link href="/dashboard/tenant/invoices">
                <ChevronLeft className="mr-1.5 h-4 w-4" />
                All invoices
              </Link>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Amount due"
            value={formatMoney(invoice.balance)}
            icon={CurrencyIcon}
            iconClass="bg-red-50 [&_svg]:text-red-600"
          />
          <StatCard
            label="Total"
            value={formatMoney(invoice.totalAmount)}
            icon={CurrencyIcon}
          />
          <StatCard
            label="Paid"
            value={formatMoney(invoice.paidAmount)}
            icon={CreditCard}
            iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
          />
          <StatCard
            label="Due date"
            value={new Date(invoice.dueDate).toLocaleDateString()}
            sub={periodLabel}
            icon={Calendar}
            iconClass="bg-blue-50 [&_svg]:text-blue-600"
          />
        </div>

        {canPayWaafi && (
          <TenantWaafiPaySection
            invoiceId={invoice.id}
            invoiceNumber={invoice.invoiceNumber}
            balance={invoice.balance}
            defaultPhone={invoice.tenant?.contactPhone}
            defaultExpanded={openWaafi}
            onSuccess={() => void refetch()}
          />
        )}

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <Building2 className="h-4 w-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">Billing details</h2>
          </div>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs uppercase text-slate-500">Invoice date</dt>
              <dd className="font-medium">
                {new Date(invoice.invoiceDate).toLocaleDateString()}
              </dd>
            </div>
            {invoiceChargeAmounts(invoice).RENT > 0 && (
              <div>
                <dt className="text-xs uppercase text-slate-500">Rent period</dt>
                <dd className="font-medium">{invoice.rentPeriod}</dd>
              </div>
            )}
            <div className="sm:col-span-2">
              <dt className="mb-1.5 text-xs uppercase text-slate-500">Charges</dt>
              <dd>
                <InvoiceChargeLines
                  invoice={invoice}
                  showPaid={invoice.collected != null}
                />
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-slate-500">Period</dt>
              <dd className="font-medium">{periodLabel}</dd>
            </div>
            {invoice.notes && (
              <div className="sm:col-span-2">
                <dt className="text-xs uppercase text-slate-500">Notes</dt>
                <dd className="font-medium">{invoice.notes}</dd>
              </div>
            )}
          </dl>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-900">Payment history</h2>
            </div>
            <Button variant="outline" size="sm" className="border-slate-200" asChild>
              <Link href="/dashboard/tenant/payments">View all payments</Link>
            </Button>
          </div>
          {invoice.payments && invoice.payments.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="pb-2 pr-4 font-semibold">Receipt</th>
                    <th className="pb-2 pr-4 font-semibold">Date</th>
                    <th className="pb-2 pr-4 font-semibold">Method</th>
                    <th className="pb-2 pr-4 font-semibold">Status</th>
                    <th className="pb-2 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invoice.payments.map((p) => (
                    <tr key={p.id} className="text-slate-700">
                      <td className="py-3 pr-4 font-medium text-slate-900">
                        {p.receiptNumber}
                      </td>
                      <td className="py-3 pr-4">
                        {new Date(p.paidAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 pr-4">{p.paymentMethod.name}</td>
                      <td className="py-3 pr-4">
                        <StatusPill
                          label={PAYMENT_STATUS_LABELS[p.status]}
                          tone={paymentStatusTone(p.status)}
                        />
                      </td>
                      <td
                        className={`py-3 text-right font-semibold tabular-nums ${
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
          ) : (
            <p className="py-6 text-center text-sm text-slate-500">
              No payments recorded for this invoice yet.
            </p>
          )}
        </section>
      </div>
    </TenantPageShell>
  );
}
