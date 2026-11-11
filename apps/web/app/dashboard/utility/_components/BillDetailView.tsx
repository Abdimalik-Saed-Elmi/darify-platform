"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Calendar,
  CheckCircle2,
  CreditCard,
  Droplets,
  Edit,
  FileText,
  Printer,
  Send,
  Trash2,
  User,
  Zap,
} from "lucide-react";

import { DownloadBillPdfButton } from "@/components/pdf-html";
import { PrintRoot } from "@/components/print/PrintRoot";
import { useAutoPrint } from "@/components/print/useAutoPrint";
import { useUtilityPdfContext } from "@/components/pdf-html/useUtilityPdfContext";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/data-table-cells";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { formatUnitContext } from "@/lib/format-unit-label";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";
import { StatCard } from "@/app/dashboard/admin/financial/_components/StatCard";
import { BillPrintDocument } from "./BillPrintDocument";
import { BillAutoDeliver } from "./bills/BillAutoDeliver";
import { UtilityBillReminderDialog } from "./bills/UtilityBillReminderDialog";
import {
  BILL_STATUS_BADGE,
  UTILITY_TYPE_BADGE,
  formatMoney,
  isUtilityBillUnpaid,
  type UtilityBill,
} from "./types";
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
  bill: UtilityBill;
  autoPrint?: boolean;
};

export function BillDetailView({ bill, autoPrint = false }: Props) {
  const queryClient = useQueryClient();
  const { isLoading: pdfContextLoading } = useUtilityPdfContext();
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [sendDialogOpen, setSendDialogOpen] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const canEdit =
    bill.status === "DRAFT" ||
    bill.status === "SENT" ||
    bill.status === "PAID";
  const canSend =
    bill.status === "DRAFT" || bill.status === "SENT";
  const canDelete =
    bill.status === "DRAFT" ||
    bill.status === "SENT" ||
    bill.status === "PAID";
  const deleteRequiresStrongConfirm = bill.status !== "DRAFT";
  const isUnpaid = isUtilityBillUnpaid(bill.status);

  const statusBadge = BILL_STATUS_BADGE[bill.status];
  const typeBadge = UTILITY_TYPE_BADGE[bill.utilityCompany.type];
  const isWaste = bill.utilityCompany.type === "WASTE";
  const TypeIcon =
    bill.utilityCompany.type === "ELECTRICITY"
      ? Zap
      : bill.utilityCompany.type === "WATER"
        ? Droplets
        : Trash2;

  const unitLabel = bill.unit
    ? formatUnitContext(bill.unit.building.name, bill.unit.unitNumber)
    : bill.utilityCustomer.houseNo;

  const periodLabel =
    bill.billingPeriodStart && bill.billingPeriodEnd
      ? `${new Date(bill.billingPeriodStart).toLocaleDateString()} – ${new Date(bill.billingPeriodEnd).toLocaleDateString()}`
      : new Date(bill.issueDate).toLocaleDateString();

  const actionMutation = useMutation({
    mutationFn: async (action: "paid") => {
      const res = await apiFetch(`/api/v1/utility/bills/${bill.id}/mark-paid`, {
        method: "POST",
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["utility-bill", bill.id] });
      await queryClient.invalidateQueries({ queryKey: ["utility-bills"] });
      await queryClient.invalidateQueries({ queryKey: ["utility-dashboard"] });
      setPaymentDialogOpen(false);
      adminToast({ title: "Payment recorded" });
    },
    onError: (err: Error) =>
      adminToast({ title: "Failed", description: err.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/utility/bills/${bill.id}`, {
        method: "DELETE",
      });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: "Bill cancelled" });
      await queryClient.invalidateQueries({ queryKey: ["utility-bills"] });
      await queryClient.invalidateQueries({ queryKey: ["utility-dashboard"] });
      window.location.href = "/dashboard/utility/bills";
    },
    onError: (err: Error) =>
      adminToast({ title: "Delete failed", description: err.message, variant: "destructive" }),
  });

  useAutoPrint(autoPrint, !pdfContextLoading);

  return (
    <div className="space-y-6 pb-10">
      <BillAutoDeliver bill={bill} />
      <div className="print:hidden">
        <nav className="text-sm text-slate-500">
          <Link
            href="/dashboard/utility/bills"
            className="transition-colors hover:text-slate-900"
          >
            Bills
          </Link>
          <span className="mx-2 text-slate-300">/</span>
          <span className="font-medium text-slate-900">{bill.billNumber}</span>
        </nav>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="h-1.5 bg-linear-to-r from-teal-600 via-emerald-500 to-cyan-500" />

          <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-start md:justify-between md:px-8 md:py-6">
            <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-teal-50 to-emerald-50 shadow-sm ring-1 ring-teal-100 md:h-[72px] md:w-[72px]">
                <TypeIcon className="h-8 w-8 text-teal-600" />
              </div>

              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill label={statusBadge.label} tone={statusBadge.tone} />
                  <span
                    className={cn(
                      "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold",
                      typeBadge.tone,
                    )}
                  >
                    {typeBadge.label}
                  </span>
                </div>
                <h1 className="text-xl font-bold tracking-tight text-slate-900 md:text-2xl">
                  {bill.billNumber}
                </h1>
                <p className="text-sm text-slate-500">
                  {bill.utilityCustomer.customerName} · {unitLabel}
                </p>
                <p className="text-xs text-slate-400">{bill.utilityCompany.name}</p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              <DownloadBillPdfButton bill={bill} label="View PDF" />
              <Button variant="outline" size="sm" onClick={() => window.print()}>
                <Printer className="mr-1.5 h-4 w-4" />
                Print
              </Button>
              {canEdit && (
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/dashboard/utility/bills/${bill.id}/edit`}>
                    <Edit className="mr-1.5 h-4 w-4" />
                    Edit
                  </Link>
                </Button>
              )}
              {canSend && (
                <Button
                  variant="outline"
                  size="sm"
                  className="border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                  onClick={() => setSendDialogOpen(true)}
                >
                  <Send className="mr-1.5 h-4 w-4" />
                  {bill.status === "DRAFT" ? "Send" : "Resend"}
                </Button>
              )}
              {bill.status === "SENT" && (
                <Button
                  variant="outline"
                  size="sm"
                  className="border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                  onClick={() => setReminderOpen(true)}
                >
                  <Bell className="mr-1.5 h-4 w-4" />
                  Remind
                </Button>
              )}
              {isUnpaid && (
                <Button
                  size="sm"
                  className="bg-linear-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-sm"
                  disabled={actionMutation.isPending}
                  onClick={() => setPaymentDialogOpen(true)}
                >
                  <CreditCard className="mr-1.5 h-4 w-4" />
                  Record payment
                </Button>
              )}
              {canDelete && (
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={deleteMutation.isPending}
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2 className="mr-1.5 h-4 w-4" />
                  Delete
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Amount due"
            value={
              bill.status === "PAID" ? formatMoney(0) : formatMoney(bill.totalAmount)
            }
            icon={CreditCard}
            iconClass="bg-red-50 [&_svg]:text-red-600"
          />
          <StatCard
            label="Total"
            value={formatMoney(bill.totalAmount)}
            icon={FileText}
            iconClass="bg-slate-100 [&_svg]:text-slate-600"
          />
          <StatCard
            label="Usage"
            value={
              isWaste
                ? "Fixed fee"
                : `${bill.unitsUsed.toLocaleString()} ${bill.unitLabel}`
            }
            icon={TypeIcon}
            iconClass="bg-teal-50 [&_svg]:text-teal-600"
          />
          <StatCard
            label="Due date"
            value={
              bill.dueDate
                ? new Date(bill.dueDate).toLocaleDateString()
                : "—"
            }
            sub={periodLabel}
            icon={Calendar}
            iconClass="bg-blue-50 [&_svg]:text-blue-600"
          />
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Section
              title="Customer & Location"
              description="Tenant and service address"
              icon={User}
              iconColor="text-blue-600"
              iconBg="bg-blue-50"
              headerGradient="bg-linear-to-r from-blue-50/50 to-white"
            >
              <dl>
                <DetailRow label="Customer" value={bill.utilityCustomer.customerName} />
                <DetailRow label="House / ID" value={bill.utilityCustomer.houseNo} />
                <DetailRow label="Area" value={bill.utilityCustomer.area} />
                <DetailRow label="Unit" value={unitLabel} />
                {bill.unit && (
                  <DetailRow label="Floor" value={String(bill.unit.floorNumber)} />
                )}
              </dl>
            </Section>

            <Section
              title="Billing details"
              description="Meter readings and charges"
              icon={TypeIcon}
              iconColor="text-teal-600"
              iconBg="bg-teal-50"
              headerGradient="bg-linear-to-r from-teal-50/50 to-white"
            >
              <dl>
                <DetailRow
                  label="Issue date"
                  value={new Date(bill.issueDate).toLocaleDateString()}
                />
                <DetailRow label="Billing period" value={periodLabel} />
                {!isWaste && (
                  <>
                    <DetailRow
                      label="Previous reading"
                      value={bill.previousReading.toLocaleString()}
                    />
                    <DetailRow
                      label="Current reading"
                      value={bill.currentReading.toLocaleString()}
                    />
                    <DetailRow
                      label="Units used"
                      value={`${bill.unitsUsed.toLocaleString()} ${bill.unitLabel}`}
                    />
                    <DetailRow
                      label="Rate"
                      value={`${formatMoney(bill.ratePerUnit)} / ${bill.unitLabel}`}
                    />
                    <DetailRow label="Usage cost" value={formatMoney(bill.usageCost)} />
                  </>
                )}
                {isWaste && (
                  <DetailRow label="Fixed fee" value={formatMoney(bill.usageCost)} />
                )}
                <DetailRow
                  label="Previous balance"
                  value={formatMoney(bill.previousBalance)}
                />
                <DetailRow label="Total" value={formatMoney(bill.totalAmount)} />
                {bill.notes && <DetailRow label="Notes" value={bill.notes} />}
                {bill.paidAt && (
                  <DetailRow
                    label="Paid on"
                    value={new Date(bill.paidAt).toLocaleDateString()}
                  />
                )}
              </dl>
            </Section>
          </div>

          <Section
            title="Quick actions"
            icon={Edit}
            iconColor="text-teal-600"
            iconBg="bg-teal-50"
            headerGradient="bg-linear-to-r from-teal-50/50 to-white"
          >
            <div className="flex flex-col gap-2.5">
              <DownloadBillPdfButton
                bill={bill}
                className="justify-start"
                label="Download PDF"
              />
              <Button
                variant="outline"
                className="justify-start"
                onClick={() => window.print()}
              >
                <Printer className="mr-2 h-4 w-4 text-slate-500" />
                Print bill
              </Button>
              {canEdit && (
                <Button variant="outline" className="justify-start" asChild>
                  <Link href={`/dashboard/utility/bills/${bill.id}/edit`}>
                    <Edit className="mr-2 h-4 w-4" />
                    Edit bill
                  </Link>
                </Button>
              )}
              {canSend && (
                <Button
                  variant="outline"
                  className="justify-start border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                  onClick={() => setSendDialogOpen(true)}
                >
                  <Send className="mr-2 h-4 w-4" />
                  {bill.status === "DRAFT" ? "Send bill" : "Resend bill"}
                </Button>
              )}
              {bill.status === "SENT" && (
                <Button
                  variant="outline"
                  className="justify-start border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                  onClick={() => setReminderOpen(true)}
                >
                  <Bell className="mr-2 h-4 w-4" />
                  Remind
                </Button>
              )}
              {isUnpaid && (
                <Button
                  className="justify-start bg-linear-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500"
                  disabled={actionMutation.isPending}
                  onClick={() => setPaymentDialogOpen(true)}
                >
                  <CreditCard className="mr-2 h-4 w-4" />
                  Record payment
                </Button>
              )}
              <Button variant="ghost" className="justify-start" asChild>
                <Link href="/dashboard/utility/bills">
                  <FileText className="mr-2 h-4 w-4 text-slate-500" />
                  All bills
                </Link>
              </Button>
              {canDelete && (
                <Button
                  variant="destructive"
                  className="justify-start"
                  disabled={deleteMutation.isPending}
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete bill
                </Button>
              )}
            </div>
          </Section>
        </div>

        <Section
          title="Bill preview"
          description="Print-ready service bill document"
          icon={FileText}
          iconColor="text-teal-600"
          iconBg="bg-teal-50"
          headerGradient="bg-linear-to-r from-teal-50/50 to-white"
          action={
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="mr-1.5 h-4 w-4" />
              Print
            </Button>
          }
        >
          <BillPrintDocument bill={bill} preview />
        </Section>
      </div>

      <PrintRoot>
        <BillPrintDocument bill={bill} />
      </PrintRoot>

      <AlertDialog open={paymentDialogOpen} onOpenChange={setPaymentDialogOpen}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            </div>
            <AlertDialogTitle>Record payment?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-left text-sm text-slate-600">
                <p>
                  Confirm that payment has been received. The bill will be marked
                  as <strong className="text-slate-900">Paid</strong>.
                </p>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Bill</span>
                    <span className="font-semibold">{bill.billNumber}</span>
                  </div>
                  <div className="mt-1.5 flex justify-between">
                    <span className="text-slate-500">Customer</span>
                    <span className="font-medium text-slate-800">
                      {bill.utilityCustomer.customerName}
                    </span>
                  </div>
                  <div className="mt-1.5 flex justify-between border-t border-slate-200 pt-1.5">
                    <span className="text-slate-500">Amount</span>
                    <span className="text-lg font-bold tabular-nums text-emerald-700">
                      {formatMoney(bill.totalAmount)}
                    </span>
                  </div>
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={actionMutation.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                actionMutation.mutate("paid");
              }}
              disabled={actionMutation.isPending}
              className="bg-emerald-600 hover:bg-emerald-700"
            >
              {actionMutation.isPending ? "Recording…" : "Yes, record payment"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteRequiresStrongConfirm
                ? `Cancel ${statusBadge.label.toLowerCase()} bill?`
                : `Cancel bill #${bill.billNumber}?`}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-slate-600">
                <p>
                  Bill <strong>{bill.billNumber}</strong> will be marked as cancelled.
                </p>
                {deleteRequiresStrongConfirm && (
                  <p className="text-amber-800">
                    This bill is <strong>{statusBadge.label.toLowerCase()}</strong>. Cancelling may affect
                    records and tenant history.
                  </p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Keep bill</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                deleteMutation.mutate();
              }}
              disabled={deleteMutation.isPending}
              className="bg-red-600 hover:bg-red-700"
            >
              {deleteMutation.isPending ? "Cancelling…" : "Yes, cancel bill"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <UtilityBillReminderDialog
        billId={bill.id}
        open={sendDialogOpen}
        onOpenChange={setSendDialogOpen}
        mode="send"
      />

      <UtilityBillReminderDialog
        billId={bill.id}
        open={reminderOpen}
        onOpenChange={setReminderOpen}
        mode="reminder"
      />
    </div>
  );
}
