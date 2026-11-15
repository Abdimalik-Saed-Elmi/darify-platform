"use client";

import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Building2,
  Calendar,
  CreditCard,
  Edit,
  FileText,
  Printer,
  Smartphone,
  User,
  Trash2,
  XCircle,
} from "lucide-react";

import { DownloadInvoicePdfButton } from "@/components/pdf-html";
import { PrintRoot } from "@/components/print/PrintRoot";
import { useAutoPrint } from "@/components/print/useAutoPrint";
import { useCompanyPdfContext } from "@/components/pdf-html/useCompanyPdfContext";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { HardDeleteConfirmDialog } from "@/components/hard-delete-confirm-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateFinancialInvoiceCaches } from "@/lib/admin-query-invalidation";
import { cn } from "@/lib/utils";
import { ReminderDialog } from "../../_components/ReminderDialog";
import { StatCard } from "../../_components/StatCard";
import { InvoiceStatusDisplay } from "../../_components/InvoiceStatusDisplay";
import type { InvoiceRow } from "../../_components/types";
import {
  RENT_PERIOD_LABELS,
  formatMoney,
  formatRentPeriodWithMonths,
  rentPeriodMonths,
} from "../../_components/types";
import { allocatePaymentHistory } from "../../_components/payment-allocation";
import {
  PaymentAllocationBreakdown,
  allocationHasSplit,
} from "../../_components/PaymentAllocationBreakdown";
import { InvoiceChargeLines } from "../../_components/InvoiceChargeLines";
import {
  CHARGE_SHORT_LABELS,
  invoiceChargeAmounts,
  invoiceCollectedCharges,
  nonZeroChargeTypes,
} from "@/lib/charges";
import { WaafiPayPayDialog } from "@/app/dashboard/_components/WaafiPayPayDialog";
import { InvoicePrintDocument } from "./InvoicePrintDocument";
import {
  formatPeriodSummary,
  hasMixedChargePeriods,
  invoicePeriodSummary,
  invoiceRentLines,
} from "@/lib/billing-period";
import { CurrencyIcon } from "@/components/ui/currency-icon";

type InvoiceDetail = InvoiceRow & {
  allowWaafiPay?: boolean;
  payments?: Array<{
    id: string;
    amount: number;
    receiptNumber: string;
    paidAt: string;
    createdAt?: string;
    status?: string | null;
    allocatedRent?: number | null;
    allocatedDeposit?: number | null;
    allocatedWater?: number | null;
    allocatedElectricity?: number | null;
    allocatedWaste?: number | null;
    paymentMethod: { name: string };
    account: { name: string };
  }>;
};

function DetailRow({
  label,
  value,
}: {
  label: string;
  value?: string | number | null;
}) {
  if (value == null || value === "" || value === "—") return null;
  return (
    <div className="flex flex-col gap-1 border-b border-slate-100 py-3 last:border-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <dt className="shrink-0 text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </dt>
      <dd className="text-sm font-medium text-slate-900 wrap-break-word sm:text-right">
        {value}
      </dd>
    </div>
  );
}

function Section({
  title,
  description,
  icon: Icon,
  iconColor = "text-slate-600",
  iconBg = "bg-slate-100",
  badge,
  action,
  headerGradient,
  children,
}: {
  title: string;
  description?: string;
  icon?: React.ElementType;
  iconColor?: string;
  iconBg?: string;
  badge?: string | number;
  action?: React.ReactNode;
  headerGradient?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header
        className={cn(
          "flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4",
          headerGradient,
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          {Icon && (
            <div
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                iconBg,
              )}
            >
              <Icon className={cn("h-4 w-4", iconColor)} />
            </div>
          )}
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900">
              {title}
            </h2>
            {description && (
              <p className="truncate text-xs text-slate-500">{description}</p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {badge != null && (
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              {badge}
            </span>
          )}
          {action}
        </div>
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

type Props = {
  invoice: InvoiceDetail;
  autoPrint?: boolean;
};

export function InvoiceDetailView({ invoice, autoPrint = false }: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isLoading: pdfContextLoading } = useCompanyPdfContext();
  const [reminderOpen, setReminderOpen] = useState(false);
  const [waafiOpen, setWaafiOpen] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const { data: waafiAvailable } = useQuery({
    queryKey: ["waafipay-availability"],
    queryFn: async () => {
      const res = await apiFetch<{ available: boolean }>(
        "/api/v1/admin/financial/waafipay/availability",
      );
      if (!res.success) return false;
      return res.data?.available ?? false;
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async () => {
      // The owner, 16 November 2026: a cancelled invoice is money the company said it was owed and
      // then said it was not, so it says why. The API refuses an empty reason; the dialog's confirm
      // is disabled until there is one, so the refusal is a backstop and not the normal path.
      const res = await apiFetch(
        `/api/v1/admin/financial/invoices/${invoice.id}/cancel`,
        { method: "POST", body: JSON.stringify({ reason: cancelReason.trim() }) },
      );
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      setCancelConfirmOpen(false);
      setCancelReason("");
      adminToast({ title: "Invoice cancelled" });
      await invalidateFinancialInvoiceCaches(queryClient, {
        invoiceId: invoice.id,
        tenantId: invoice.tenant.id,
      });
    },
    onError: (e) =>
      adminToast({
        title: "Error",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(
        `/api/v1/admin/financial/invoices/${invoice.id}`,
        { method: "DELETE" },
      );
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      setDeleteConfirmOpen(false);
      adminToast({ title: "Invoice permanently deleted" });
      await invalidateFinancialInvoiceCaches(queryClient, {
        tenantId: invoice.tenant.id,
      });
      router.push("/dashboard/admin/financial/invoices");
    },
    onError: (e) =>
      adminToast({
        title: "Delete failed",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  const rentLines = invoiceRentLines(invoice);
  const periodLabel =
    hasMixedChargePeriods(invoice) || rentLines
    ? // Charges cover different Billing Periods: "Rent: Aug – Oct 2026 · Utilities: Sep 2026".
      formatPeriodSummary(invoicePeriodSummary(invoice))
    : `${new Date(invoice.periodStartDate).toLocaleDateString()} – ${new Date(invoice.periodEndDate).toLocaleDateString()}`;
  const canPay =
    invoice.status !== "PAID" && invoice.status !== "CANCELLED";
  const canWaafiPay =
    canPay &&
    waafiAvailable &&
    invoice.allowWaafiPay !== false &&
    invoice.balance > 0;

  const allocatedPayments = (() => {
    const payments = invoice.payments ?? [];
    if (payments.length === 0) return [];
    // Allocate oldest first (paidAt, then id — same as the server), then show newest first.
    // Refunded payments carry no split.
    const chronological = payments
      .filter((p) => p.status !== "REFUNDED")
      .sort((a, b) => {
        const diff = new Date(a.paidAt).getTime() - new Date(b.paidAt).getTime();
        return diff || a.id.localeCompare(b.id);
      });
    const allocated = new Map(
      allocatePaymentHistory(invoice, chronological).map((p) => [p.id, p.allocation]),
    );
    return [...payments]
      .sort((a, b) => {
        const aAt = new Date(a.createdAt ?? a.paidAt).getTime();
        const bAt = new Date(b.createdAt ?? b.paidAt).getTime();
        return bAt - aAt;
      })
      .map((p) => ({ ...p, allocation: allocated.get(p.id) ?? null }));
  })();

  const invoiceCharges = invoiceChargeAmounts(invoice);
  const collectedCharges = invoiceCollectedCharges(invoice);
  const chargeTypes = nonZeroChargeTypes(invoiceCharges);
  const canCancel =
    invoice.status !== "CANCELLED" && invoice.status !== "PAID";
  const canEdit = invoice.status !== "CANCELLED";

  useAutoPrint(autoPrint, !pdfContextLoading);

  return (
    <div className="space-y-6 pb-10">
      <div className="print:hidden">
      {/* Breadcrumb */}
      <nav className="text-sm text-slate-500">
        <Link
          href="/dashboard/admin/financial/invoices"
          className="transition-colors hover:text-slate-900"
        >
          Invoices
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">
          {invoice.invoiceNumber}
        </span>
      </nav>

      {/* Header Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm print:shadow-none print:border-0">
        <div className="h-1.5 bg-linear-to-r from-indigo-500 via-purple-500 to-pink-500" />

        <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-start md:justify-between md:px-8 md:py-6">
          <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-indigo-50 to-purple-50 shadow-sm ring-1 ring-indigo-100 md:h-[72px] md:w-[72px]">
              <FileText className="h-8 w-8 text-indigo-500" />
            </div>

            <div className="min-w-0 space-y-2">
              <InvoiceStatusDisplay
                status={invoice.status}
                dueDate={invoice.dueDate}
              />
              <h1 className="text-xl font-bold tracking-tight text-slate-900 md:text-2xl">
                {invoice.invoiceNumber}
              </h1>
              <p className="text-sm text-slate-500">
                {invoice.tenant.displayName} · {invoice.unit.building.name} ·
                {invoice.unit.unitNumber}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap gap-2 print:hidden">
            {canEdit && (
              <Button variant="outline" size="sm" asChild>
                <Link
                  href={`/dashboard/admin/financial/invoices/${invoice.id}/edit`}
                >
                  <Edit className="mr-1.5 h-4 w-4" />
                  Edit
                </Link>
              </Button>
            )}
            <DownloadInvoicePdfButton invoice={invoice} label="Download PDF" />
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="mr-1.5 h-4 w-4" />
              Print
            </Button>
            {canPay && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                  onClick={() => setReminderOpen(true)}
                >
                  <Bell className="mr-1.5 h-4 w-4" />
                  Reminder
                </Button>
                {canWaafiPay && (
                  <Button
                    size="sm"
                    className="bg-teal-600 hover:bg-teal-700 shadow-sm"
                    onClick={() => setWaafiOpen(true)}
                  >
                    <Smartphone className="mr-1.5 h-4 w-4" />
                    Collect via Waafi Pay
                  </Button>
                )}
                <Button
                  size="sm"
                  className="bg-linear-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-sm"
                  onClick={() =>
                    router.push(
                      `/dashboard/admin/financial/payments/record?invoiceId=${invoice.id}`,
                    )
                  }
                >
                  <CreditCard className="mr-1.5 h-4 w-4" />
                  Record Payment
                </Button>
              </>
            )}
            {canCancel && (
              <Button
                variant="destructive"
                size="sm"
                disabled={cancelMutation.isPending}
                onClick={() => setCancelConfirmOpen(true)}
              >
                <XCircle className="mr-1.5 h-4 w-4" />
                Cancel
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              className="border-red-200 text-red-700 hover:bg-red-50"
              disabled={deleteMutation.isPending}
              onClick={() => setDeleteConfirmOpen(true)}
            >
              <Trash2 className="mr-1.5 h-4 w-4" />
              Delete
            </Button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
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
          iconClass="bg-slate-100 [&_svg]:text-slate-600"
        />
        <StatCard
          label="Paid"
          value={formatMoney(invoice.paidAmount)}
          sub={
            chargeTypes.length > 1 && invoice.paidAmount > 0
              ? nonZeroChargeTypes(collectedCharges)
                  .map(
                    (t) =>
                      `${CHARGE_SHORT_LABELS[t]} ${formatMoney(collectedCharges[t])}`,
                  )
                  .join(" · ")
              : undefined
          }
          icon={CurrencyIcon}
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

      {/* Main Content */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Section
            title="Tenant & Property"
            description="Contact and location details"
            icon={User}
            iconColor="text-blue-600"
            iconBg="bg-blue-50"
            headerGradient="bg-linear-to-r from-blue-50/50 to-white"
          >
            <dl>
              <DetailRow label="Tenant" value={invoice.tenant.displayName} />
              <DetailRow label="Email" value={invoice.tenant.contactEmail} />
              <DetailRow label="Phone" value={invoice.tenant.contactPhone} />
              <DetailRow label="Property" value={invoice.unit.building.name} />
              <DetailRow label="Unit" value={invoice.unit.unitNumber} />
            </dl>
          </Section>

          <Section
            title="Billing"
            description="Amounts and dates"
            icon={Building2}
            iconColor="text-emerald-600"
            iconBg="bg-emerald-50"
            headerGradient="bg-linear-to-r from-emerald-50/50 to-white"
          >
            <dl>
              <DetailRow
                label="Invoice date"
                value={new Date(invoice.invoiceDate).toLocaleDateString()}
              />
              {invoiceCharges.RENT > 0 ? (
                <>
                  <DetailRow
                    label="Rent period"
                    value={
                      RENT_PERIOD_LABELS[invoice.rentPeriod] ??
                      invoice.rentPeriod
                    }
                  />
                  {rentLines && rentLines.length > 1 ? (
                    <DetailRow
                      label="Rent periods"
                      value={`${rentLines.length} (${rentLines.filter((l) => l.kind === "BACK_RENT").length} back rent)`}
                    />
                  ) : null}
                  <DetailRow
                    label="Payment months"
                    value={(() => {
                      const months = rentPeriodMonths(invoice.rentPeriod);
                      return months != null
                        ? `${months} ${months === 1 ? "month" : "months"}`
                        : null;
                    })()}
                  />
                </>
              ) : null}
              <div className="border-b border-slate-100 py-3">
                <dt className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                  Charges
                </dt>
                <dd>
                  <InvoiceChargeLines invoice={invoice} />
                </dd>
              </div>
              <DetailRow label="Total" value={formatMoney(invoice.totalAmount)} />
              {invoice.lease?.paymentFrequency ? (
                <DetailRow
                  label="Lease payment"
                  value={formatRentPeriodWithMonths(
                    invoice.lease.paymentFrequency,
                  )}
                />
              ) : null}
              <DetailRow label="Period" value={periodLabel} />
              <DetailRow
                label="Due date"
                value={new Date(invoice.dueDate).toLocaleDateString()}
              />
              {invoice.notes ? (
                <DetailRow label="Notes" value={invoice.notes} />
              ) : null}
              {waafiAvailable && (
                <DetailRow
                  label="Online payment"
                  value={
                    invoice.allowWaafiPay !== false
                      ? "Waafi Pay enabled"
                      : "Manual only"
                  }
                />
              )}
            </dl>
          </Section>

          {allocatedPayments.length > 0 && (
            <Section
              title="Payment History"
              description={`${allocatedPayments.length} payment(s) recorded`}
              icon={CreditCard}
              iconColor="text-purple-600"
              iconBg="bg-purple-50"
              headerGradient="bg-linear-to-r from-purple-50/50 to-white"
              badge={allocatedPayments.length}
            >
              <ul className="space-y-2">
                {allocatedPayments.map((p) => (
                  <li
                    key={p.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-linear-to-r from-slate-50 to-white px-4 py-3 text-sm transition-colors hover:border-slate-200"
                  >
                    <div className="min-w-0">
                      <Link
                        href={`/dashboard/admin/financial/payments/${p.id}`}
                        className="font-semibold text-sky-700 hover:text-sky-800 hover:underline"
                      >
                        {p.receiptNumber}
                      </Link>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {p.paymentMethod.name} · {p.account.name} ·{" "}
                        {new Date(p.paidAt).toLocaleDateString()}
                      </p>
                      {p.allocation && allocationHasSplit(p.allocation) && (
                        <PaymentAllocationBreakdown
                          allocation={p.allocation}
                          compact
                          className="mt-1"
                        />
                      )}
                    </div>
                    <span className="shrink-0 text-base font-bold tabular-nums text-emerald-700">
                      {formatMoney(p.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>

        {/* Sidebar - Quick Actions */}
        <Section
          title="Quick Actions"
          icon={Edit}
          iconColor="text-indigo-600"
          iconBg="bg-indigo-50"
          headerGradient="bg-linear-to-r from-indigo-50/50 to-white"
        >
          <div className="flex flex-col gap-2.5">
            {canEdit && (
              <Button variant="outline" className="justify-start" asChild>
                <Link
                  href={`/dashboard/admin/financial/invoices/${invoice.id}/edit`}
                >
                  <Edit className="mr-2 h-4 w-4 text-indigo-500" />
                  Edit Invoice
                </Link>
              </Button>
            )}
            <DownloadInvoicePdfButton
              invoice={invoice}
              className="justify-start"
              label="Download PDF"
            />
            <Button
              variant="outline"
              className="justify-start"
              onClick={() => window.print()}
            >
              <Printer className="mr-2 h-4 w-4 text-slate-500" />
              Print Invoice
            </Button>
            {canPay && (
              <>
                <Button
                  variant="outline"
                  className="justify-start border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                  onClick={() => setReminderOpen(true)}
                >
                  <Bell className="mr-2 h-4 w-4" />
                  Send Reminder
                </Button>
                {canWaafiPay && (
                  <Button
                    className="justify-start bg-teal-600 hover:bg-teal-700"
                    onClick={() => setWaafiOpen(true)}
                  >
                    <Smartphone className="mr-2 h-4 w-4" />
                    Collect via Waafi Pay
                  </Button>
                )}
                <Button
                  className="justify-start bg-linear-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500"
                  onClick={() =>
                    router.push(
                      `/dashboard/admin/financial/payments/record?invoiceId=${invoice.id}`,
                    )
                  }
                >
                  <CreditCard className="mr-2 h-4 w-4" />
                  Record Payment
                </Button>
              </>
            )}
            {canCancel && (
              <Button
                variant="destructive"
                className="justify-start"
                disabled={cancelMutation.isPending}
                onClick={() => setCancelConfirmOpen(true)}
              >
                <XCircle className="mr-2 h-4 w-4" />
                Cancel Invoice
              </Button>
            )}
            <Button
              variant="outline"
              className="justify-start border-red-200 text-red-700 hover:bg-red-50"
              disabled={deleteMutation.isPending}
              onClick={() => setDeleteConfirmOpen(true)}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete permanently
            </Button>
            <Button variant="ghost" className="justify-start" asChild>
              <Link href="/dashboard/admin/financial/invoices">
                <FileText className="mr-2 h-4 w-4 text-slate-500" />
                All Invoices
              </Link>
            </Button>
          </div>
        </Section>
      </div>

      <Section
        title="Invoice Preview"
        description="Print-ready invoice document"
        icon={FileText}
        iconColor="text-indigo-600"
        iconBg="bg-indigo-50"
        headerGradient="bg-linear-to-r from-indigo-50/50 to-white"
        action={
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="mr-1.5 h-4 w-4" />
            Print
          </Button>
        }
      >
        <InvoicePrintDocument invoice={invoice} preview />
      </Section>
      </div>

      <PrintRoot>
        <InvoicePrintDocument invoice={invoice} />
      </PrintRoot>

      <ReminderDialog
        invoiceId={invoice.id}
        open={reminderOpen}
        onOpenChange={setReminderOpen}
      />

      <WaafiPayPayDialog
        open={waafiOpen}
        onOpenChange={setWaafiOpen}
        invoiceId={invoice.id}
        invoiceNumber={invoice.invoiceNumber}
        balance={invoice.balance}
        defaultPhone={invoice.tenant.contactPhone}
        mode="admin"
        onSuccess={async () => {
          await invalidateFinancialInvoiceCaches(queryClient, {
            invoiceId: invoice.id,
            tenantId: invoice.tenant.id,
          });
        }}
      />

      <ConfirmActionDialog
        open={cancelConfirmOpen}
        onOpenChange={setCancelConfirmOpen}
        description={
          <>
            <p>
              This will cancel invoice{" "}
              <span className="font-semibold text-slate-900">
                {invoice.invoiceNumber}
              </span>
              . The invoice will no longer be payable, and it stays on the record as cancelled.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="cancel-reason" className="text-sm font-medium text-slate-700">
                Why is it being cancelled? <span className="text-red-500">*</span>
              </Label>
              <Textarea
                id="cancel-reason"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g. Billed to the wrong tenant"
                rows={2}
                disabled={cancelMutation.isPending}
              />
              <p className="text-xs text-slate-500">
                Kept with the entry that reverses it, so anyone who asks later can read it.
              </p>
            </div>
          </>
        }
        confirmLabel="Yes, cancel invoice"
        tone="destructive"
        confirmDisabled={!cancelReason.trim()}
        loading={cancelMutation.isPending}
        loadingLabel="Cancelling…"
        preventAutoClose
        onConfirm={() => cancelMutation.mutate()}
      />

      <HardDeleteConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        title="Permanently delete invoice?"
        description={
          <>
            <p>
              Invoice{" "}
              <span className="font-semibold text-slate-900">{invoice.invoiceNumber}</span> will be
              removed from the database. This cannot be undone.
            </p>
            {(invoice.payments?.length ?? 0) > 0 ? (
              <p className="text-amber-800">
                Linked payments will be reversed (account &amp; owner balances).
                WaafiPay gateway payments must be refunded before delete.
              </p>
            ) : (
              <p className="text-xs text-slate-500">
                Related reminders and WaafiPay transaction rows will also be removed.
              </p>
            )}
          </>
        }
        confirmText={invoice.invoiceNumber}
        confirmLabel="Delete permanently"
        loading={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  );
}
