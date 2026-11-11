"use client";

// Follows: app/dashboard/admin/financial/payments/_components/PaymentDetailView.tsx (catalogue rows 11, 12 and 18)
// Hero with status above the receipt number, actions on the right (Cancel, Correct, Download PDF, Print Receipt),
// StatCards, two columns of Sections, a receipt preview, and the same receipt inside PrintRoot for window.print().
// `Section` and `DetailRow` are copied locally from that file, as every detail view does (catalogue section 0, finding 3).

import Link from "@/lib/portal-link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Building2, Calendar, CreditCard, FileText, Loader2, Pencil, Printer, Receipt, User, Wallet } from "lucide-react";

import { PrintRoot } from "@/components/print/PrintRoot";
import { useAutoPrint } from "@/components/print/useAutoPrint";
import { useCompanyPdfContext } from "@/components/pdf-html/useCompanyPdfContext";
import { CancelWithReasonDialog } from "@/components/cancel-with-reason-dialog";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/data-table-cells";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";
import type { LevyReceiptPrintable } from "@/lib/association-levy-documents";
import { cn } from "@/lib/utils";
import { useAssociationUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";
import { StatCard } from "@/app/dashboard/admin/financial/_components/StatCard";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { CorrectLevyPaymentDialog, type LevyCorrection } from "./CorrectLevyPaymentDialog";
import { DownloadLevyReceiptPdfButton } from "./DownloadLevyReceiptPdfButton";
import { LevyReceiptDocument } from "./LevyReceiptDocument";
import { ReopenedBadge, ReopeningLines } from "./ReopenedBadge";
import { levyHref, levyPaths, useLevies, useLevyPayments, usePaymentMethodNames } from "./levy-api";
import { CANCELLED_TONE, LEVY_PAYMENT_PAID_TONE, levyKeys, moneyMinor, type LevyPaymentRow } from "./levy-types";

function DetailRow({ label, value }: { label: string; value?: string | number | null }) {
  if (value == null || value === "" || value === "—") return null;
  return (
    <div className="flex flex-col gap-1 border-b border-slate-100 py-3 last:border-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <dt className="shrink-0 text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="text-sm font-medium text-slate-900 wrap-break-word sm:text-right">{value}</dd>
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
      <header className={cn("flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4", headerGradient)}>
        <div className="flex min-w-0 items-center gap-3">
          {Icon && (
            <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", iconBg)}>
              <Icon className={cn("h-4 w-4", iconColor)} />
            </div>
          )}
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900">{title}</h2>
            {description && <p className="truncate text-xs text-slate-500">{description}</p>}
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

export function LevyPaymentDetailView({
  associationId,
  paymentId,
  autoPrint = false,
}: {
  associationId: string;
  paymentId: string;
  autoPrint?: boolean;
}) {
  const { readOnly } = useAssociationUse();
  const queryClient = useQueryClient();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [correctOpen, setCorrectOpen] = useState(false);
  const { isLoading: pdfContextLoading } = useCompanyPdfContext();
  const { data: payments = [] } = useLevyPayments(associationId);
  const { data: levies = [] } = useLevies(associationId);
  const { data: methods = [] } = usePaymentMethodNames();
  const payment: LevyPaymentRow | undefined = payments.find((p) => p.id === paymentId);

  const receiptQuery = useQuery({
    queryKey: levyKeys.receipt(associationId, paymentId),
    enabled: !!paymentId,
    queryFn: async () => {
      const res = await apiFetch<LevyReceiptPrintable>(levyPaths.receipt(associationId, paymentId));
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to fetch receipt");
      if (!res.data) throw new Error("Receipt not found");
      return res.data;
    },
  });
  const receipt = receiptQuery.data;

  useAutoPrint(autoPrint, !pdfContextLoading && !!receipt);
  const handlePrint = () => window.print();

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: levyKeys.payments(associationId) }),
      queryClient.invalidateQueries({ queryKey: levyKeys.receipt(associationId, paymentId) }),
      queryClient.invalidateQueries({ queryKey: levyKeys.levies(associationId) }),
      queryClient.invalidateQueries({ queryKey: ["levy-arrears", associationId] }),
    ]);
  };

  const cancelMutation = useMutation({
    mutationFn: async (reason: string) => {
      const res = await apiFetch(`${levyPaths.payment(associationId, paymentId)}/correct`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: async () => {
      setCancelOpen(false);
      adminToast({ title: "Payment cancelled" });
      await refresh();
    },
    onError: (e) =>
      adminToast({ title: "Cancel failed", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  const correctMutation = useMutation({
    mutationFn: async (c: LevyCorrection) => {
      const res = await apiFetch(`${levyPaths.payment(associationId, paymentId)}/correct`, {
        method: "POST",
        body: JSON.stringify(c),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: async () => {
      setCorrectOpen(false);
      adminToast({ title: "Payment corrected" });
      await refresh();
    },
    onError: (e) =>
      adminToast({ title: "Correction failed", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  if (!receipt || !payment) {
    return null;
  }

  const r = receipt.receipt;
  const cancelled = r.status === "CANCELLED";
  const methodName = payment.paymentMethodId ? methods.find((m) => m.id === payment.paymentMethodId)?.name ?? null : null;
  const leviesById = new Map(levies.map((l) => [l.id, l]));
  const replacedBy = payments.find((p) => p.replacesLevyPaymentId === payment.id);

  return (
    <div className="space-y-6 pb-10">
      <nav className="text-sm text-slate-500 print:hidden">
        <Link href="/dashboard/admin/associations" className="transition-colors hover:text-slate-900">
          Associations
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <Link href={levyHref.association(associationId)} className="transition-colors hover:text-slate-900">
          {receipt.association.name}
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <Link href={levyHref.payments(associationId)} className="transition-colors hover:text-slate-900">
          Payments
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">{r.receiptNumber}</span>
      </nav>

      <div className="print:hidden">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="h-1.5 bg-linear-to-r from-emerald-500 via-teal-500 to-cyan-500" />

          <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-start md:justify-between md:px-8 md:py-6">
            <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-emerald-50 to-teal-50 shadow-sm ring-1 ring-emerald-100 md:h-[72px] md:w-[72px]">
                <Receipt className="h-8 w-8 text-emerald-600" />
              </div>

              <div className="min-w-0 space-y-2">
                {cancelled ? (
                  <StatusPill label="Cancelled" tone={CANCELLED_TONE} />
                ) : (
                  <StatusPill label="Paid" tone={LEVY_PAYMENT_PAID_TONE} />
                )}
                {cancelled && r.cancelReason && (
                  <p className="text-sm text-rose-700">
                    Cancelled{r.cancelledAt ? ` on ${formatOwnerInvoiceDate(r.cancelledAt)}` : ""}: {r.cancelReason}
                  </p>
                )}
                <h1 className="font-mono text-xl font-bold tracking-tight text-slate-900 md:text-2xl">{r.receiptNumber}</h1>
                <p className="text-2xl font-bold tabular-nums text-emerald-700 md:text-3xl">{moneyMinor(r.amountMinor)}</p>
                <p className="text-sm text-slate-500">
                  {receipt.owner.name} · {receipt.association.name}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              {!cancelled && !readOnly && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-red-200 text-red-700 hover:bg-red-50"
                    onClick={() => setCancelOpen(true)}
                    disabled={cancelMutation.isPending}
                  >
                    {cancelMutation.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Ban className="mr-1.5 h-4 w-4" />}
                    Cancel payment
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setCorrectOpen(true)} disabled={correctMutation.isPending}>
                    <Pencil className="mr-1.5 h-4 w-4" />
                    Correct payment
                  </Button>
                </>
              )}
              <DownloadLevyReceiptPdfButton receipt={receipt} label="Download PDF" />
              <Button variant="outline" size="sm" onClick={handlePrint}>
                <Printer className="mr-1.5 h-4 w-4" />
                Print Receipt
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href={levyHref.payments(associationId)}>Back</Link>
              </Button>
            </div>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Amount" value={moneyMinor(r.amountMinor)} icon={CurrencyIcon} iconClass="bg-emerald-50 [&_svg]:text-emerald-600" />
          <StatCard
            label="Status"
            value={cancelled ? "Cancelled" : "Paid"}
            icon={CreditCard}
            iconClass={cancelled ? "bg-amber-50 [&_svg]:text-amber-600" : "bg-emerald-50 [&_svg]:text-emerald-600"}
          />
          <StatCard
            label="Date received"
            value={formatOwnerInvoiceDate(r.paidAt)}
            icon={Calendar}
            iconClass="bg-blue-50 [&_svg]:text-blue-600"
          />
          <StatCard
            label="Held as credit"
            value={moneyMinor(r.unappliedMinor)}
            sub={r.unappliedMinor > 0 ? "Applied to no levy" : "Fully applied"}
            icon={Wallet}
            iconClass="bg-purple-50 [&_svg]:text-purple-600"
          />
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Section
              title="Owner & Association"
              description="Who paid and which association it was paid to"
              icon={User}
              iconColor="text-blue-600"
              iconBg="bg-blue-50"
              headerGradient="bg-linear-to-r from-blue-50/50 to-white"
            >
              <dl>
                <DetailRow label="Owner" value={receipt.owner.name} />
                <DetailRow label="Association" value={receipt.association.name} />
                <DetailRow label="Issued by" value={receipt.company.name} />
              </dl>
            </Section>

            <Section
              title="Applied To"
              description="The levies this payment paid, oldest due first"
              icon={FileText}
              iconColor="text-indigo-600"
              iconBg="bg-indigo-50"
              headerGradient="bg-linear-to-r from-indigo-50/50 to-white"
              badge={r.allocations.length}
            >
              {r.allocations.length === 0 ? (
                <p className="text-sm text-slate-500">Applied to no levy: the whole amount is held as credit for the owner.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {r.allocations.map((a) => {
                    const levy = payment.allocations.find((x) => x.sequence === a.sequence);
                    const full = levy ? leviesById.get(levy.levyId) : undefined;
                    return (
                      <li key={a.sequence} className="py-3 first:pt-0 last:pb-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-medium text-slate-900">
                            {a.sequence}. {a.levyNumber}
                            <span className="ml-2 text-xs font-normal text-slate-500">{a.periodStart ? formatOwnerInvoiceDate(a.periodStart) : ""}</span>
                            {full && <ReopenedBadge className="ml-2" reopened={full.reopened} reopenedOn={full.reopenedOn} />}
                          </span>
                          <span className="text-sm font-semibold tabular-nums text-slate-900">{moneyMinor(a.amountMinor)}</span>
                        </div>
                        {full && <ReopeningLines reopenings={full.reopenings} />}
                      </li>
                    );
                  })}
                </ul>
              )}
              {cancelled && (
                <p className="mt-3 text-xs text-amber-700">
                  Cancelling this payment reopened the levies above. They stay marked as reopened, with the date, so a true statement is not
                  corrected by hand.
                </p>
              )}
            </Section>

            <Section
              title="Payment Details"
              description="Amount, date and metadata"
              icon={CreditCard}
              iconColor="text-emerald-600"
              iconBg="bg-emerald-50"
              headerGradient="bg-linear-to-r from-emerald-50/50 to-white"
            >
              <dl>
                <DetailRow label="Amount received" value={moneyMinor(r.amountMinor)} />
                <DetailRow label="Applied to levies" value={moneyMinor(payment.appliedMinor)} />
                <DetailRow label="Held as credit" value={r.unappliedMinor > 0 ? moneyMinor(r.unappliedMinor) : null} />
                <DetailRow label="Payment date" value={formatOwnerInvoiceDate(r.paidAt)} />
                <DetailRow label="Notes" value={payment.notes} />
                <DetailRow label="Replaces" value={payment.replacesLevyPaymentId ? "A cancelled payment (this is its correction)" : null} />
                <DetailRow label="Replaced by" value={replacedBy ? replacedBy.receiptNumber : null} />
              </dl>
            </Section>

            <Section
              title="Received Into (Cash & Bank)"
              description="The association's own account"
              icon={Building2}
              iconColor="text-teal-600"
              iconBg="bg-teal-50"
              headerGradient="bg-linear-to-r from-teal-50/50 to-white"
            >
              <dl>
                <DetailRow label="Cash & Bank Account" value="The association's own Cash & Bank Account" />
                <DetailRow label="Payment method" value={methodName} />
              </dl>
            </Section>
          </div>

          <Section
            title="Quick Actions"
            icon={Printer}
            iconColor="text-indigo-600"
            iconBg="bg-indigo-50"
            headerGradient="bg-linear-to-r from-indigo-50/50 to-white"
          >
            <div className="flex flex-col gap-2.5">
              <DownloadLevyReceiptPdfButton receipt={receipt} className="justify-start" label="Download PDF" />
              <Button variant="outline" className="justify-start" onClick={handlePrint}>
                <Printer className="mr-2 h-4 w-4 text-slate-500" />
                Print Receipt
              </Button>
              <Button variant="ghost" className="justify-start" asChild>
                <Link href={levyHref.payments(associationId)}>
                  <Receipt className="mr-2 h-4 w-4 text-slate-500" />
                  All Payments
                </Link>
              </Button>
            </div>
          </Section>
        </div>

        <div className="mt-6">
          <Section
            title="Receipt Preview"
            description="Print-ready levy receipt"
            icon={Receipt}
            iconColor="text-emerald-600"
            iconBg="bg-emerald-50"
            headerGradient="bg-linear-to-r from-emerald-50/50 to-white"
            action={
              <Button variant="outline" size="sm" onClick={handlePrint}>
                <Printer className="mr-1.5 h-4 w-4" />
                Print
              </Button>
            }
          >
            <LevyReceiptDocument receipt={receipt} preview />
          </Section>
        </div>
      </div>

      <PrintRoot>
        <LevyReceiptDocument receipt={receipt} />
      </PrintRoot>

      <CancelWithReasonDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={`Cancel payment ${r.receiptNumber}?`}
        description={
          <>
            <p>
              {moneyMinor(r.amountMinor)}{" "}
              comes back out of the association&apos;s Cash &amp; Bank Account and the levies it paid are reopened.
            </p>
            <p className="mt-1 text-xs text-slate-500">The payment stays on record as Cancelled with your reason.</p>
          </>
        }
        confirmLabel="Cancel payment"
        pending={cancelMutation.isPending}
        onConfirm={(reason) => cancelMutation.mutate(reason)}
      />

      <CorrectLevyPaymentDialog
        open={correctOpen}
        onOpenChange={setCorrectOpen}
        payment={payment}
        pending={correctMutation.isPending}
        onConfirm={(c) => correctMutation.mutate(c)}
      />
    </div>
  );
}
