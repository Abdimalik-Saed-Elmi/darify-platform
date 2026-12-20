"use client";

import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Calendar,
  CreditCard,
  FileText,
  Loader2,
  Printer,
  Receipt,
  RotateCcw,
  Send,
  Ban,
  User,
  Wallet,
} from "lucide-react";
import { ReceiptSendDialog } from "../../_components/ReceiptSendDialog";

import { DownloadPaymentReceiptPdfButton } from "@/components/pdf-html";
import { PrintRoot } from "@/components/print/PrintRoot";
import { useAutoPrint } from "@/components/print/useAutoPrint";
import { useCompanyPdfContext } from "@/components/pdf-html/useCompanyPdfContext";
import { CancelWithReasonDialog } from "@/components/cancel-with-reason-dialog";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { StatusPill } from "@/components/ui/data-table-cells";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { waafiCheckingMessage } from "@/lib/waafipay-errors";
import { WaafiSettleForm } from "../../../../_components/WaafiSettleForm";
import { invalidateFinancialPaymentCaches } from "@/lib/admin-query-invalidation";
import { cn } from "@/lib/utils";
import { decodeHtmlEntities } from "@/lib/decode-html-entities";
import { StatCard } from "../../_components/StatCard";
import type { FinancialPaymentDetail } from "../../_components/types";
import {
  CANCELLED_TONE,
  PAYMENT_STATUS_LABELS,
  formatMoney,
  paymentStatusTone,
} from "../../_components/types";
import { recordedPaymentAllocation } from "../../_components/payment-allocation";
import {
  PaymentAllocationBreakdown,
  allocationHasSplit,
} from "../../_components/PaymentAllocationBreakdown";
import {
  CHARGE_LABELS,
  nonZeroChargeTypes,
  paymentChargeSplit,
} from "@/lib/charges";
import { PaymentReceiptDocument } from "./PaymentReceiptDocument";
import { CurrencyIcon } from "@/components/ui/currency-icon";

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

function formatDiscount(
  type?: FinancialPaymentDetail["discountType"],
  value?: number | null,
): string | null {
  if (!type || type === "NONE" || value == null) return null;
  if (type === "PERCENTAGE") return `${value}%`;
  return formatMoney(value);
}

type Props = {
  payment: FinancialPaymentDetail;
  autoPrint?: boolean;
};

export function PaymentDetailView({ payment, autoPrint = false }: Props) {
  const router = useRouter();
  const [receiptDialogOpen, setReceiptDialogOpen] = useState(false);
  const [refundConfirmOpen, setRefundConfirmOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [refundResultOpen, setRefundResultOpen] = useState(false);
  const [refundResult, setRefundResult] = useState<{
    success: boolean;
    message: string;
    /** Being checked with WaafiPay: an administrator can settle it. */
    checking?: boolean;
  } | null>(null);
  const queryClient = useQueryClient();
  const { isLoading: pdfContextLoading } = useCompanyPdfContext();
  const discountLabel = formatDiscount(
    payment.discountType,
    payment.discountValue,
  );

  const canRefundWaafi = payment.waafiRefund?.canRefund === true;
  const waafiReference =
    payment.waafiRefund?.referenceId ?? payment.gatewayReference;
  const canDelete =
    !payment.isCancelled &&
    !(payment.gatewayReference && payment.status !== "REFUNDED");

  const deleteMutation = useMutation({
    mutationFn: async (reason: string) => {
      const res = await apiFetch(
        `/api/v1/admin/financial/payments/${payment.id}/cancel`,
        { method: "POST", body: JSON.stringify({ reason }) },
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: async () => {
      setDeleteConfirmOpen(false);
      adminToast({ title: "Payment cancelled" });
      await invalidateFinancialPaymentCaches(queryClient, {
        invoiceId: payment.invoice?.id,
        tenantId: payment.tenant.id,
        paymentId: payment.id,
      });
      router.refresh();
    },
    onError: (e) =>
      adminToast({
        title: "Cancel failed",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  const refundMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<{
        paymentId: string;
        amount: number;
        status: "REFUNDED";
        invoiceBalance?: number;
        payment?: FinancialPaymentDetail;
      }>(`/api/v1/admin/financial/payments/${payment.id}/refund-waafi`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (!res.success) {
        const plain = waafiCheckingMessage(res.code);
        throw Object.assign(
          new Error(plain ?? (formatApiError(res.error) || "Refund failed")),
          { checking: !!plain },
        );
      }
      return res;
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["financial-payment", payment.id] });
      queryClient.invalidateQueries({ queryKey: ["financial-payments"] });
      if (payment.invoice?.id) {
        queryClient.invalidateQueries({
          queryKey: ["financial-invoice", payment.invoice.id],
        });
      }
      setRefundConfirmOpen(false);
      setRefundResult({
        success: true,
        message:
          res.message ||
          "Refund processed — payment cancelled. The invoice balance has been restored.",
      });
      setRefundResultOpen(true);
      adminToast({ title: "Refund processed — payment cancelled" });
    },
    onError: (error) => {
      setRefundConfirmOpen(false);
      const message =
        error instanceof Error ? error.message : "Refund could not be processed";
      setRefundResult({
        success: false,
        message,
        checking: (error as { checking?: boolean }).checking,
      });
      setRefundResultOpen(true);
      adminToast({ title: "Refund failed", description: message, variant: "destructive" });
    },
  });

  useAutoPrint(autoPrint, !pdfContextLoading);

  const handlePrint = () => window.print();

  const chargeSplit = paymentChargeSplit(payment);
  const paymentAllocation =
    payment.invoice && payment.invoice.totalAmount != null
      ? recordedPaymentAllocation(
          {
            includesSecurityDeposit:
              payment.invoice.includesSecurityDeposit ??
              (payment.invoice.securityDepositAmount ?? 0) > 0,
            rentAmount: payment.invoice.rentAmount,
            securityDepositAmount: payment.invoice.securityDepositAmount,
            waterAmount: payment.invoice.waterAmount,
            electricityAmount: payment.invoice.electricityAmount,
            wasteAmount: payment.invoice.wasteAmount,
            totalAmount: payment.invoice.totalAmount,
          },
          chargeSplit,
        )
      : null;
  const showSplit = paymentAllocation != null && allocationHasSplit(paymentAllocation);

  return (
    <div className="space-y-6 pb-10">
      <nav className="text-sm text-slate-500 print:hidden">
        <Link
          href="/dashboard/admin/financial/payments"
          className="transition-colors hover:text-slate-900"
        >
          Payments
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">
          {payment.receiptNumber}
        </span>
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
                {payment.isCancelled ? (
                  <StatusPill label="Cancelled" tone={CANCELLED_TONE} />
                ) : (
                  <StatusPill
                    label={PAYMENT_STATUS_LABELS[payment.status]}
                    tone={paymentStatusTone(payment.status)}
                  />
                )}
                {payment.isCancelled && payment.cancelReason && (
                  <p className="text-sm text-rose-700">
                    Cancelled
                    {payment.cancelledAt
                      ? ` on ${new Date(payment.cancelledAt).toLocaleDateString("en-GB")}`
                      : ""}
                    : {payment.cancelReason}
                  </p>
                )}
                <h1 className="font-mono text-xl font-bold tracking-tight text-slate-900 md:text-2xl">
                  {payment.receiptNumber}
                </h1>
                <p className="text-2xl font-bold tabular-nums text-emerald-700 md:text-3xl">
                  {formatMoney(payment.amount)}
                </p>
                {paymentAllocation && showSplit && (
                  <PaymentAllocationBreakdown
                    allocation={paymentAllocation}
                    className="mt-1"
                  />
                )}
                <p className="text-sm text-slate-500">
                  {payment.tenant.displayName}
                  {payment.unit
                    ? ` · ${payment.unit.building.name} · ${payment.unit.unitNumber}`
                    : ""}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              {canRefundWaafi && (
                <Button
                  size="sm"
                  variant="outline"
                  className="border-amber-200 text-amber-800 hover:bg-amber-50"
                  onClick={() => setRefundConfirmOpen(true)}
                  disabled={refundMutation.isPending}
                >
                  {refundMutation.isPending ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <RotateCcw className="mr-1.5 h-4 w-4" />
                  )}
                  Refund WaafiPay
                </Button>
              )}
              {canDelete && (
                <Button
                  size="sm"
                  variant="outline"
                  className="border-red-200 text-red-700 hover:bg-red-50"
                  onClick={() => setDeleteConfirmOpen(true)}
                  disabled={deleteMutation.isPending}
                >
                  {deleteMutation.isPending ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Ban className="mr-1.5 h-4 w-4" />
                  )}
                  Cancel payment
                </Button>
              )}
              <Button
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700"
                onClick={() => setReceiptDialogOpen(true)}
              >
                <Send className="mr-1.5 h-4 w-4" />
                Send Receipt
              </Button>
              <DownloadPaymentReceiptPdfButton
                payment={payment}
                label="Download PDF"
              />
              <Button variant="outline" size="sm" onClick={handlePrint}>
                <Printer className="mr-1.5 h-4 w-4" />
                Print Receipt
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/dashboard/admin/financial/payments">
                  Back
                </Link>
              </Button>
            </div>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Amount"
            value={formatMoney(payment.amount)}
            icon={CurrencyIcon}
            iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
          />
          <StatCard
            label="Status"
            value={PAYMENT_STATUS_LABELS[payment.status]}
            icon={CreditCard}
            iconClass={
              payment.status === "PAID"
                ? "bg-emerald-50 [&_svg]:text-emerald-600"
                : "bg-amber-50 [&_svg]:text-amber-600"
            }
          />
          <StatCard
            label="Date received"
            value={new Date(payment.paidAt).toLocaleDateString()}
            sub={payment.paymentMonth}
            icon={Calendar}
            iconClass="bg-blue-50 [&_svg]:text-blue-600"
          />
          <StatCard
            label="Payment method"
            value={payment.paymentMethod.name}
            icon={Wallet}
            iconClass="bg-purple-50 [&_svg]:text-purple-600"
          />
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-3">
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
                <DetailRow label="Tenant" value={payment.tenant.displayName} />
                <DetailRow label="Email" value={payment.tenant.contactEmail} />
                <DetailRow label="Phone" value={payment.tenant.contactPhone} />
                {payment.unit && (
                  <>
                    <DetailRow
                      label="Property"
                      value={payment.unit.building.name}
                    />
                    <DetailRow label="Unit" value={payment.unit.unitNumber} />
                  </>
                )}
              </dl>
            </Section>

            {payment.invoice && (
              <Section
                title="Linked Invoice"
                description="Invoice this payment was applied to"
                icon={FileText}
                iconColor="text-indigo-600"
                iconBg="bg-indigo-50"
                headerGradient="bg-linear-to-r from-indigo-50/50 to-white"
                action={
                  <Button variant="outline" size="sm" asChild>
                    <Link
                      href={`/dashboard/admin/financial/invoices/${payment.invoice.id}`}
                    >
                      View invoice
                    </Link>
                  </Button>
                }
              >
                <dl>
                  <DetailRow
                    label="Invoice number"
                    value={payment.invoice.invoiceNumber}
                  />
                  <DetailRow
                    label="Invoice status"
                    value={payment.invoice.status.replace(/_/g, " ")}
                  />
                  <DetailRow
                    label="Remaining balance"
                    value={formatMoney(payment.invoice.balance)}
                  />
                </dl>
              </Section>
            )}

            <Section
              title="Payment Details"
              description="Amount, discounts, and metadata"
              icon={CreditCard}
              iconColor="text-emerald-600"
              iconBg="bg-emerald-50"
              headerGradient="bg-linear-to-r from-emerald-50/50 to-white"
            >
              <dl>
                <DetailRow
                  label="Amount received"
                  value={formatMoney(payment.amount)}
                />
                {showSplit &&
                  nonZeroChargeTypes(chargeSplit).map((t) => (
                    <DetailRow
                      key={t}
                      label={`Applied to ${CHARGE_LABELS[t].toLowerCase()}`}
                      value={formatMoney(chargeSplit[t])}
                    />
                  ))}
                {payment.billedAmount != null && (
                  <DetailRow
                    label="Billed amount"
                    value={formatMoney(payment.billedAmount)}
                  />
                )}
                {discountLabel && (
                  <DetailRow label="Discount" value={discountLabel} />
                )}
                <DetailRow
                  label="Payment date"
                  value={new Date(payment.paidAt).toLocaleDateString()}
                />
                <DetailRow label="Payment month" value={decodeHtmlEntities(payment.paymentMonth)} />
                {payment.paymentPeriod && (
                  <DetailRow label="Period" value={decodeHtmlEntities(payment.paymentPeriod)} />
                )}
                {payment.recordedBy && (
                  <DetailRow
                    label="Recorded by"
                    value={payment.recordedBy.name}
                  />
                )}
                {payment.notes && (
                  <DetailRow label="Notes" value={decodeHtmlEntities(payment.notes)} />
                )}
                {waafiReference && (
                  <DetailRow label="WaafiPay reference" value={waafiReference} />
                )}
              </dl>
            </Section>

            <Section
              title="Received Into (Cash & Bank)"
              description="Company cash/bank account for this payment"
              icon={Building2}
              iconColor="text-teal-600"
              iconBg="bg-teal-50"
              headerGradient="bg-linear-to-r from-teal-50/50 to-white"
            >
              <dl>
                <DetailRow label="Cash & Bank Account" value={payment.account.name} />
                {payment.account.type && (
                  <DetailRow label="Type" value={payment.account.type} />
                )}
                <DetailRow
                  label="Payment method"
                  value={payment.paymentMethod.name}
                />
              </dl>
            </Section>

            {payment.ownerAccount && (
              <Section
                title="Owner Account Credited"
                description="Owner ledger credit after fees"
                icon={Wallet}
                iconColor="text-slate-700"
                iconBg="bg-slate-100"
                headerGradient="bg-linear-to-r from-slate-50 to-white"
                action={
                  <Button variant="outline" size="sm" asChild>
                    <Link
                      href={`/dashboard/admin/owners/${payment.ownerAccount.owner.id}`}
                    >
                      View owner
                    </Link>
                  </Button>
                }
              >
                <dl>
                  <DetailRow
                    label="Owner account"
                    value={payment.ownerAccount.owner.name}
                  />
                  <DetailRow
                    label="Email"
                    value={payment.ownerAccount.owner.email}
                  />
                  <DetailRow
                    label="Rent credited"
                    value={formatMoney(payment.ownerAccount.creditedAmount)}
                  />
                  <DetailRow
                    label="Fees deducted"
                    value={formatMoney(payment.ownerAccount.feesTotal)}
                  />
                  <DetailRow
                    label="Net to owner"
                    value={formatMoney(payment.ownerAccount.netAmount)}
                  />
                </dl>
              </Section>
            )}
          </div>

          <Section
            title="Quick Actions"
            icon={Printer}
            iconColor="text-indigo-600"
            iconBg="bg-indigo-50"
            headerGradient="bg-linear-to-r from-indigo-50/50 to-white"
          >
            <div className="flex flex-col gap-2.5">
              {canRefundWaafi && (
                <Button
                  variant="outline"
                  className="justify-start border-amber-200 text-amber-800 hover:bg-amber-50"
                  onClick={() => setRefundConfirmOpen(true)}
                  disabled={refundMutation.isPending}
                >
                  {refundMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <RotateCcw className="mr-2 h-4 w-4" />
                  )}
                  Refund WaafiPay
                </Button>
              )}
              <Button
                className="justify-start bg-emerald-600 hover:bg-emerald-700"
                onClick={() => setReceiptDialogOpen(true)}
              >
                <Send className="mr-2 h-4 w-4" />
                Send Receipt
              </Button>
              <DownloadPaymentReceiptPdfButton
                payment={payment}
                className="justify-start"
                label="Download PDF"
              />
              <Button
                variant="outline"
                className="justify-start"
                onClick={handlePrint}
              >
                <Printer className="mr-2 h-4 w-4 text-slate-500" />
                Print Receipt
              </Button>
              {payment.invoice && (
                <Button variant="outline" className="justify-start" asChild>
                  <Link
                    href={`/dashboard/admin/financial/invoices/${payment.invoice.id}`}
                  >
                    <FileText className="mr-2 h-4 w-4 text-slate-500" />
                    View Invoice
                  </Link>
                </Button>
              )}
              <Button variant="ghost" className="justify-start" asChild>
                <Link href="/dashboard/admin/financial/payments">
                  <Receipt className="mr-2 h-4 w-4 text-slate-500" />
                  All Payments
                </Link>
              </Button>
            </div>
          </Section>
        </div>

        <Section
          title="Receipt Preview"
          description="Print-ready payment receipt"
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
          <PaymentReceiptDocument payment={payment} preview />
        </Section>
      </div>

      <PrintRoot>
        <PaymentReceiptDocument payment={payment} />
      </PrintRoot>

      <ReceiptSendDialog
        paymentId={payment.id}
        open={receiptDialogOpen}
        onOpenChange={setReceiptDialogOpen}
      />

      <AlertDialog open={refundConfirmOpen} onOpenChange={setRefundConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-slate-600">
                <p>
                  This will refund{" "}
                  <span className="font-semibold text-slate-900">
                    {formatMoney(payment.amount)}
                  </span>{" "}
                  to the customer&apos;s wallet and cancel this payment record.
                </p>
                <p>
                  WaafiPay can only return the whole payment. To give back a
                  part, hand it over in cash and record that.
                </p>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-left">
                  <p>
                    <span className="font-medium text-slate-700">Tenant:</span>{" "}
                    {payment.tenant.displayName}
                  </p>
                  <p>
                    <span className="font-medium text-slate-700">Receipt:</span>{" "}
                    {payment.receiptNumber}
                  </p>
                  {waafiReference && (
                    <p>
                      <span className="font-medium text-slate-700">Reference:</span>{" "}
                      {waafiReference}
                    </p>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  The linked invoice balance will be increased by this amount.
                  This action cannot be undone.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={refundMutation.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-amber-600 hover:bg-amber-700"
              disabled={refundMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                refundMutation.mutate();
              }}
            >
              {refundMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Processing refund...
                </>
              ) : (
                "Yes, refund payment"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={refundResultOpen}
        onOpenChange={setRefundResultOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {refundResult?.success
                ? "Refund processed — payment cancelled"
                : "Refund failed"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {refundResult?.message}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {refundResult?.checking && payment.invoice?.id && waafiReference && (
            <WaafiSettleForm
              invoiceId={payment.invoice.id}
              referenceId={waafiReference}
              of="refund"
              onSettled={() => {
                setRefundResultOpen(false);
                router.refresh();
              }}
            />
          )}
          <AlertDialogFooter>
            <AlertDialogAction onClick={() => setRefundResultOpen(false)}>
              OK
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CancelWithReasonDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        title={`Cancel payment ${payment.receiptNumber}?`}
        description={
          <>
            <p>
              {formatMoney(payment.amount)} comes back out of the Cash &amp; Bank
              Account, the Owner Ledger share is taken back, and the invoice is
              reopened.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              The payment stays on record as Cancelled with your reason. WaafiPay
              payments are refunded instead.
            </p>
          </>
        }
        confirmLabel="Cancel payment"
        pending={deleteMutation.isPending}
        onConfirm={(reason) => deleteMutation.mutate(reason)}
      />
    </div>
  );
}
