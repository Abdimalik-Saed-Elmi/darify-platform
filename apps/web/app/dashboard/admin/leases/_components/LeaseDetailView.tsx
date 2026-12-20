"use client";

import { useMemo, useState } from "react";
import Link from "@/lib/portal-link";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Building2,
  Calendar,
  CalendarRange,
  CheckCircle2,
  Copy,
  CreditCard,
  Edit,
  Eye,
  FileText,
  Hash,
  Home,
  Mail,
  Paperclip,
  Phone,
  Power,
  Printer,
  Receipt,
  RefreshCw,
  Shield,
  User,
  Wallet,
} from "lucide-react";

import { DocumentPreviewDialog } from "@/app/dashboard/global/(pages)/companies/_components/DocumentPreviewDialog";
import type { CompanyDocumentItem } from "@/app/dashboard/global/(pages)/companies/_components/DocumentsSlider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatLeaseLabel } from "@/lib/lease-display";
import { leaseContractValue, rentAfterDiscount } from "@/lib/lease-discount";
import {
  tenantDisplayEmail,
  tenantDisplayName,
  tenantDisplayPhone,
} from "@/lib/tenant-display";

import { ChangeUnitDialog } from "./ChangeUnitDialog";
import { SwapUnitsDialog } from "./SwapUnitsDialog";
import type { LeaseDetailResponse, LeaseStatus } from "./types";
import {
  calcLeaseDurationMonths,
  formatCurrency,
  formatDate,
  formatFileSize,
  LEASE_STATUS_LABELS,
  billingPeriodLabel,
  resolveBillingPeriodMonths,
  leaseStatusTone,
  periodRentAmount,
  LEASE_PAYMENT_STATUS_LABELS,
} from "./types";
import { getActiveCurrency } from "@/lib/money";
import { CircleCurrencyIcon } from "@/components/ui/currency-icon";

function rentPeriodLabel(months: number): string {
  if (months === 1) return "Monthly rent";
  return `Period rent (${months} months)`;
}

function StatusBadge({ status }: { status: LeaseStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
        leaseStatusTone(status),
      )}
    >
      {status === "ACTIVE" && <CheckCircle2 className="h-3 w-3" />}
      {LEASE_STATUS_LABELS[status]}
    </span>
  );
}

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  iconBg,
  iconColor,
}: {
  label: string;
  value: string;
  hint?: string;
  icon: React.ElementType;
  iconBg: string;
  iconColor: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
          {label}
        </p>
        <div
          className={cn(
            "flex h-8 w-8 items-center justify-center rounded-lg",
            iconBg,
          )}
        >
          <Icon className={cn("h-4 w-4", iconColor)} />
        </div>
      </div>
      <p className="mt-3 text-2xl font-semibold tabular-nums text-slate-900">
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function SectionCard({
  title,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  icon: React.ElementType;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100">
            <Icon className="h-4 w-4 text-slate-600" />
          </div>
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        </div>
        {action}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

function InfoRow({
  label,
  value,
  emphasis,
}: {
  label: string;
  value: React.ReactNode;
  emphasis?: "positive" | "negative";
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd
        className={cn(
          "text-right text-sm font-medium tabular-nums text-slate-900",
          emphasis === "positive" && "text-emerald-600",
          emphasis === "negative" && "text-rose-600",
        )}
      >
        {value || "—"}
      </dd>
    </div>
  );
}

function TermItem({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon: React.ElementType;
}) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50/40 px-4 py-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white shadow-sm ring-1 ring-slate-200">
        <Icon className="h-4 w-4 text-slate-500" />
      </div>
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
          {label}
        </p>
        <p className="mt-0.5 text-sm font-semibold text-slate-900">{value}</p>
      </div>
    </div>
  );
}

type Props = {
  data: LeaseDetailResponse;
};

export function LeaseDetailView({ data }: Props) {
  const { lease, outstandingBalance, rentOutstanding, depositOutstanding, recentPayments, documents } = data;
  const currency = getActiveCurrency(); // Company currency
  const primary =
    lease.tenants.find((t) => t.role === "PRIMARY") || lease.tenants[0];
  const tenantName = primary ? tenantDisplayName(primary.tenant) : "—";
  const tenantId = primary?.tenant.id;

  const [docOpen, setDocOpen] = useState(false);
  const [docIndex, setDocIndex] = useState(0);
  const [changeUnitOpen, setChangeUnitOpen] = useState(false);
  const [swapUnitsOpen, setSwapUnitsOpen] = useState(false);

  const previewDocs: CompanyDocumentItem[] = useMemo(
    () =>
      documents
        .filter((d) => Boolean(d.url))
        .map((d) => ({
          id: d.id,
          name: d.name,
          type: d.type,
          status: d.status,
          url: d.url,
          uploadedAt: d.uploadedAt,
          fileSize: d.fileSize ?? undefined,
          fileType: d.fileType ?? undefined,
        })),
    [documents],
  );

  const openDocument = (docId: string) => {
    const sorted = [...previewDocs].sort((a, b) => {
      const da = new Date(a.uploadedAt || 0).getTime();
      const db = new Date(b.uploadedAt || 0).getTime();
      return db - da;
    });
    const idx = sorted.findIndex((d) => d.id === docId);
    setDocIndex(idx >= 0 ? idx : 0);
    setDocOpen(true);
  };

  const totalPaid = recentPayments
    .filter((p) => p.status !== "REFUNDED")
    .reduce((s, p) => s + p.amount, 0);

  const months = lease.numberOfMonths ?? lease.leasePeriodMonths ?? monthsBetweenFallback(lease.startDate, lease.endDate);
  const billingMonths = resolveBillingPeriodMonths(
    lease.billingPeriodMonths,
    lease.paymentFrequency,
  );
  const totalValue = leaseContractValue({ ...lease, months, periodMonths: billingMonths });
  const periodRent = periodRentAmount(lease.rentAmount, billingMonths);
  const duration = calcLeaseDurationMonths(lease.startDate, lease.endDate);
  const freqLabel = billingPeriodLabel(billingMonths);
  const rentDue = rentOutstanding ?? Math.max(0, outstandingBalance - (depositOutstanding ?? 0));
  const depositDue = depositOutstanding ?? 0;
  const canTerminate = lease.status === "ACTIVE";
  const leaseLabel = formatLeaseLabel({
    tenantName: primary ? tenantDisplayName(primary.tenant) : null,
    unitNumber: lease.unit.unitNumber,
  });

  function monthsBetweenFallback(start: string, end?: string | null): number {
    if (!end) return 12;
    const s = new Date(start);
    const e = new Date(end);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 12;
    return Math.max(
      1,
      (e.getFullYear() - s.getFullYear()) * 12 + (e.getMonth() - s.getMonth()),
    );
  }

  return (
    <div className="space-y-6 pb-12">
      <nav className="flex items-center text-sm text-slate-500">
        <Link
          href="/dashboard/admin/leases"
          className="hover:text-slate-900"
        >
          Leases
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">{leaseLabel}</span>
      </nav>

      <header className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-5 px-6 py-6 md:flex-row md:items-start md:justify-between md:px-8 md:py-7">
          <div className="flex min-w-0 gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
              <FileText className="h-7 w-7" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl font-semibold tracking-tight text-slate-900 md:text-2xl">
                  {leaseLabel}
                </h1>
                <StatusBadge status={lease.status} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-slate-400" />
                  {tenantName}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5 text-slate-400" />
                  {lease.unit.building.name} · {lease.unit.unitNumber}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Hash className="h-3.5 w-3.5 text-slate-400" />
                  Floor {lease.unit.floorNumber}
                </span>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button variant="outline" className="border-slate-200" asChild>
              <Link href="/dashboard/admin/leases">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Back
              </Link>
            </Button>
            <Button variant="outline" className="border-slate-200" asChild>
              <Link href={`/dashboard/admin/leases/${lease.id}/manage`}>
                <CreditCard className="mr-2 h-4 w-4" />
                Payments
              </Link>
            </Button>
            {lease.status !== "TERMINATED" &&
              lease.status !== "CANCELLED" &&
              lease.status !== "EXPIRED" && (
                <Button
                  variant="outline"
                  className="border-slate-200"
                  onClick={() => setChangeUnitOpen(true)}
                >
                  <Home className="mr-2 h-4 w-4" />
                  Change unit
                </Button>
              )}
            {lease.status === "ACTIVE" && (
              <Button
                variant="outline"
                className="border-slate-200"
                onClick={() => setSwapUnitsOpen(true)}
              >
                <ArrowLeftRight className="mr-2 h-4 w-4" />
                Swap units
              </Button>
            )}
            <Button className="bg-slate-900 hover:bg-slate-800" asChild>
              <Link href={`/dashboard/admin/leases/${lease.id}/edit`}>
                <Edit className="mr-2 h-4 w-4" />
                Edit lease
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={rentPeriodLabel(billingMonths)}
          value={formatCurrency(lease.rentAmount, currency)}
          hint={`${freqLabel} billing`}
          icon={CircleCurrencyIcon}
          iconBg="bg-blue-50"
          iconColor="text-blue-600"
        />
        <StatCard
          label="Security deposit"
          value={formatCurrency(lease.securityDeposit ?? 0, currency)}
          hint="Held on file"
          icon={Shield}
          iconBg="bg-emerald-50"
          iconColor="text-emerald-600"
        />
        <StatCard
          label="Total paid"
          value={formatCurrency(totalPaid, currency)}
          hint={`${recentPayments.filter((p) => p.status !== "REFUNDED").length} recent payments`}
          icon={Wallet}
          iconBg="bg-slate-100"
          iconColor="text-slate-700"
        />
        <StatCard
          label="Outstanding"
          value={formatCurrency(outstandingBalance, currency)}
          hint={
            outstandingBalance > 0
              ? [
                  rentDue > 0 ? `Rent ${formatCurrency(rentDue, currency)}` : null,
                  depositDue > 0
                    ? `Security deposit ${formatCurrency(depositDue, currency)}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Action needed"
              : "All current"
          }
          icon={Receipt}
          iconBg={outstandingBalance > 0 ? "bg-rose-50" : "bg-emerald-50"}
          iconColor={outstandingBalance > 0 ? "text-rose-600" : "text-emerald-600"}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <SectionCard title="Lease terms" icon={CalendarRange}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <TermItem
                label="Start date"
                value={formatDate(lease.startDate)}
                icon={Calendar}
              />
              <TermItem
                label="End date"
                value={lease.endDate ? formatDate(lease.endDate) : "Open-ended"}
                icon={Calendar}
              />
              <TermItem label="Duration" value={duration} icon={CalendarRange} />
              <TermItem
                label="Billing every"
                value={freqLabel}
                icon={RefreshCw}
              />
              <TermItem
                label="Period rent"
                value={formatCurrency(periodRent, currency)}
                icon={CircleCurrencyIcon}
              />
              <TermItem
                label="Auto-renew"
                value={lease.autoRenew ? "Enabled" : "Disabled"}
                icon={RefreshCw}
              />
              <TermItem
                label="Estimated contract"
                value={formatCurrency(totalValue, currency)}
                icon={CircleCurrencyIcon}
              />
            </div>
            {(lease.termsAndConditions || lease.notes || lease.additionalNotes) && (
              <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50/40 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Terms & notes
                </p>
                <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
                  {lease.termsAndConditions ||
                    lease.additionalNotes ||
                    lease.notes}
                </p>
              </div>
            )}
          </SectionCard>

          <div className="grid gap-6 md:grid-cols-2">
            <SectionCard
              title="Tenant"
              icon={User}
              action={
                tenantId ? (
                  <Button variant="ghost" size="sm" className="h-7 px-2 text-slate-500 hover:text-slate-900" asChild>
                    <Link href={`/dashboard/admin/tenants/${tenantId}`}>
                      View
                      <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                    </Link>
                  </Button>
                ) : null
              }
            >
              <dl className="divide-y divide-slate-100">
                <InfoRow label="Name" value={tenantName} />
                <InfoRow
                  label="Phone"
                  value={
                    primary && tenantDisplayPhone(primary.tenant) ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="h-3 w-3 text-slate-400" />
                        {tenantDisplayPhone(primary.tenant)}
                      </span>
                    ) : (
                      "—"
                    )
                  }
                />
                <InfoRow
                  label="Email"
                  value={
                    primary ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Mail className="h-3 w-3 text-slate-400" />
                        {tenantDisplayEmail(primary.tenant)}
                      </span>
                    ) : (
                      "—"
                    )
                  }
                />
                <InfoRow
                  label="Role"
                  value={primary?.role.replace("_", " ") ?? "—"}
                />
              </dl>
            </SectionCard>

            <SectionCard
              title="Unit"
              icon={Home}
              action={
                <div className="flex items-center gap-1">
                  {lease.status !== "TERMINATED" &&
                    lease.status !== "CANCELLED" &&
                    lease.status !== "EXPIRED" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-slate-500 hover:text-slate-900"
                        onClick={() => setChangeUnitOpen(true)}
                      >
                        Change
                      </Button>
                    )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-slate-500 hover:text-slate-900"
                    asChild
                  >
                    <Link href={`/dashboard/admin/units/${lease.unit.id}`}>
                      View
                      <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </div>
              }
            >
              <dl className="divide-y divide-slate-100">
                <InfoRow label="Building" value={lease.unit.building.name} />
                <InfoRow label="Unit" value={lease.unit.unitNumber} />
                <InfoRow label="Floor" value={String(lease.unit.floorNumber)} />
                <InfoRow
                  label="Status"
                  value={
                    <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                      {lease.unit.status}
                    </span>
                  }
                />
              </dl>
            </SectionCard>
          </div>

          <SectionCard title="Financial summary" icon={CircleCurrencyIcon}>
            <dl className="divide-y divide-slate-100">
              <InfoRow
                label="Monthly rent"
                value={formatCurrency(lease.rentAmount, currency)}
              />
              <InfoRow
                label={rentPeriodLabel(billingMonths)}
                value={formatCurrency(periodRent, currency)}
              />
              <InfoRow
                label="Estimated contract"
                value={formatCurrency(totalValue, currency)}
              />
              <InfoRow
                label="Security deposit"
                value={formatCurrency(lease.securityDeposit ?? 0, currency)}
              />
              {lease.discountType && lease.discountType !== "NONE" && (
                <InfoRow
                  label={
                    lease.discountType === "PERCENTAGE"
                      ? "Discount (%)"
                      : "Discount"
                  }
                  value={String(lease.discountAmount ?? 0)}
                  emphasis="negative"
                />
              )}
              {(lease.discountAmount ?? 0) > 0 && (
                <InfoRow
                  label="Monthly rent after discount"
                  value={formatCurrency(rentAfterDiscount({ ...lease, months }, 1), currency)}
                />
              )}
              {(lease.discountAmount ?? 0) > 0 && billingMonths > 1 && (
                <InfoRow
                  label="Period rent after discount"
                  value={formatCurrency(rentAfterDiscount({ ...lease, months }, billingMonths), currency)}
                />
              )}
              <InfoRow
                label="Total paid"
                value={formatCurrency(totalPaid, currency)}
                emphasis="positive"
              />
              <InfoRow
                label="Rent outstanding"
                value={formatCurrency(rentDue, currency)}
                emphasis={rentDue > 0 ? "negative" : undefined}
              />
              <InfoRow
                label="Deposit outstanding"
                value={formatCurrency(depositDue, currency)}
                emphasis={depositDue > 0 ? "negative" : undefined}
              />
              <InfoRow
                label="Outstanding"
                value={formatCurrency(outstandingBalance, currency)}
                emphasis={outstandingBalance > 0 ? "negative" : undefined}
              />
            </dl>
          </SectionCard>

          <SectionCard
            title="Recent payments"
            icon={Receipt}
            action={
              recentPayments.length > 0 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-slate-500 hover:text-slate-900"
                  asChild
                >
                  <Link href={`/dashboard/admin/leases/${lease.id}/manage?tab=payments`}>
                    View all
                    <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                  </Link>
                </Button>
              ) : null
            }
          >
            {recentPayments.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                No payments recorded yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {recentPayments.slice(0, 6).map((p) => (
                  <li
                    key={p.id}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      </div>
                      <div className="min-w-0">
                        <Link
                          href={`/dashboard/admin/financial/payments/${p.id}`}
                          className="text-sm font-semibold text-slate-900 hover:underline"
                        >
                          {formatCurrency(p.amount, currency)}
                        </Link>
                        <p className="text-xs text-slate-500">
                          {formatDate(p.paidAt)}
                          {p.paymentMethod?.name ? ` · ${p.paymentMethod.name}` : ""}
                          {p.receiptNumber ? ` · ${p.receiptNumber}` : ""}
                          {p.invoice ? ` · ${p.invoice.invoiceNumber}` : ""}
                        </p>
                      </div>
                    </div>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                        p.status === "PAID"
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-slate-100 text-slate-600",
                      )}
                    >
                      {LEASE_PAYMENT_STATUS_LABELS[p.status] ?? p.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard
            title="Attachments"
            icon={Paperclip}
            action={
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-slate-500 hover:text-slate-900"
                asChild
              >
                <Link href={`/dashboard/admin/leases/${lease.id}/edit`}>
                  Manage
                  <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                </Link>
              </Button>
            }
          >
            {documents.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                No documents attached yet. Upload signed agreements, IDs, and other
                supporting files.
              </p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {documents.map((doc) => (
                  <li
                    key={doc.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-3 hover:border-slate-300"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100">
                        <FileText className="h-4 w-4 text-slate-500" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {doc.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {doc.type} · {formatDate(doc.uploadedAt)}
                          {doc.fileSize != null
                            ? ` · ${formatFileSize(doc.fileSize)}`
                            : ""}
                        </p>
                      </div>
                    </div>
                    {doc.url && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 shrink-0 border-slate-200"
                        onClick={() => openDocument(doc.id)}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span className="sr-only">Preview</span>
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-6 lg:self-start">
          <SectionCard title="Quick actions" icon={ArrowUpRight}>
            <div className="space-y-2">
              <Button
                className="w-full justify-start bg-emerald-600 hover:bg-emerald-700"
                asChild
              >
                <Link href={`/dashboard/admin/leases/${lease.id}/manage?tab=payments`}>
                  <Wallet className="mr-2 h-4 w-4" />
                  Record a payment
                </Link>
              </Button>
              <Button
                variant="outline"
                className="w-full justify-start border-slate-200"
                asChild
              >
                <Link
                  href={`/dashboard/admin/leases/${lease.id}/manage?tab=schedules`}
                >
                  <Calendar className="mr-2 h-4 w-4" />
                  View rent schedule
                </Link>
              </Button>
              <Button
                variant="outline"
                className="w-full justify-start border-slate-200"
                asChild
              >
                <Link href={`/dashboard/admin/leases/${lease.id}/edit`}>
                  <Edit className="mr-2 h-4 w-4" />
                  Edit lease
                </Link>
              </Button>
              {canTerminate ? (
                <Button
                  variant="outline"
                  className="w-full justify-start border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-700"
                  asChild
                >
                  <Link href={`/dashboard/admin/leases/${lease.id}/terminate`}>
                    <Power className="mr-2 h-4 w-4" />
                    Terminate lease
                  </Link>
                </Button>
              ) : (
                <Button
                  variant="outline"
                  className="w-full justify-start border-slate-200 text-slate-400"
                  disabled
                >
                  <Power className="mr-2 h-4 w-4" />
                  Cannot terminate
                </Button>
              )}
            </div>
          </SectionCard>

          <SectionCard title="Reference" icon={Hash}>
            <dl className="divide-y divide-slate-100">
              <InfoRow
                label="Contract"
                value={
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs">
                    {lease.contractNumber || "—"}
                    {lease.contractNumber ? (
                      <Copy className="h-3 w-3 text-slate-300" />
                    ) : null}
                  </span>
                }
              />
              <InfoRow
                label="Lease ID"
                value={
                  <span className="font-mono text-xs text-slate-500">
                    {lease.id.slice(0, 12)}…
                  </span>
                }
              />
              <InfoRow
                label="Auto-renew"
                value={lease.autoRenew ? "Yes" : "No"}
              />
              <InfoRow
                label="Historical"
                value={lease.isHistorical ? "Yes" : "No"}
              />
            </dl>
          </SectionCard>

          {documents.length > 0 && (
            <SectionCard title="Print" icon={Printer}>
              <ul className="space-y-2">
                {documents.slice(0, 4).map((doc) => (
                  <li key={doc.id}>
                    <button
                      type="button"
                      onClick={() => openDocument(doc.id)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-left text-sm text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    >
                      <span className="inline-flex min-w-0 items-center gap-2">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span className="truncate">{doc.name}</span>
                      </span>
                      <Eye className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    </button>
                  </li>
                ))}
              </ul>
            </SectionCard>
          )}
        </aside>
      </div>

      <DocumentPreviewDialog
        open={docOpen}
        onOpenChange={setDocOpen}
        documents={previewDocs}
        initialIndex={docIndex}
        companyName={leaseLabel}
      />

      <ChangeUnitDialog
        lease={lease}
        open={changeUnitOpen}
        onOpenChange={setChangeUnitOpen}
      />
      <SwapUnitsDialog
        lease={lease}
        open={swapUnitsOpen}
        onOpenChange={setSwapUnitsOpen}
      />
    </div>
  );
}
