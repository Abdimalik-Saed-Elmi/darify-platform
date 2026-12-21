"use client";

import Link from "next/link";
import {
  ArrowLeft,
  Building2,
  Calendar,
  CreditCard,
  Hash,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { ColumnDef } from "@tanstack/react-table";
import { cn } from "@/lib/utils";
import { formatMoney } from "../../../admin/reports/_components/types";
import {
  formatTenantDate,
  formatTenantDateTime,
  leaseStatusTone,
  scheduleStatusTone,
} from "../../_components/types";
import type {
  TenantLeaseDetail,
  TenantPaymentRow,
  TenantScheduleRow,
} from "./types";

const scheduleColumns: ColumnDef<TenantScheduleRow>[] = [
  {
    id: "due",
    accessorFn: (row) => row.dueDate,
    header: "Due date",
    cell: ({ row }) => (
      <span className="text-sm text-slate-700">
        {formatTenantDate(row.original.dueDate)}
      </span>
    ),
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => (
      <span
        className={cn(
          "inline-flex rounded-full px-2 py-0.5 text-xs font-semibold capitalize",
          scheduleStatusTone(row.original.status),
        )}
      >
        {row.original.status.toLowerCase().replace(/_/g, " ")}
      </span>
    ),
  },
  {
    id: "expected",
    header: "Expected",
    cell: ({ row }) => (
      <span className="text-sm font-medium tabular-nums text-slate-900">
        {formatMoney(row.original.expectedAmount)}
      </span>
    ),
  },
  {
    id: "paid",
    header: "Paid",
    cell: ({ row }) => (
      <span className="text-sm font-medium tabular-nums text-emerald-600">
        {formatMoney(row.original.paidAmount)}
      </span>
    ),
  },
  {
    id: "invoice",
    header: "Invoice",
    cell: ({ row }) => {
      const inv = row.original.invoice;
      if (inv === undefined) return <span className="text-sm text-slate-400">—</span>;
      if (inv === null) {
        return (
          <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
            Not yet invoiced
          </span>
        );
      }
      return (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <Link
            href={`/dashboard/tenant/invoices/${inv.id}`}
            className="font-mono text-xs font-medium text-sky-700 hover:underline"
          >
            {inv.invoiceNumber}
          </Link>
          <span className="text-xs capitalize text-slate-500">
            {inv.status === "PENDING" || inv.status === "OVERDUE"
              ? "unpaid"
              : inv.status.toLowerCase().replace(/_/g, " ")}
          </span>
        </span>
      );
    },
  },
];

const paymentColumns: ColumnDef<TenantPaymentRow>[] = [
  {
    id: "paidAt",
    accessorFn: (row) => row.paidAt,
    header: "Paid at",
    cell: ({ row }) => (
      <span className="text-sm text-slate-700">
        {formatTenantDateTime(row.original.paidAt)}
      </span>
    ),
  },
  {
    id: "receipt",
    header: "Receipt",
    cell: ({ row }) => (
      <span className="font-mono text-xs text-slate-600">
        {row.original.receiptNumber || "—"}
      </span>
    ),
  },
  {
    id: "method",
    header: "Method",
    cell: ({ row }) => (
      <span className="text-sm text-slate-600">
        {row.original.paymentMethod?.name ?? "—"}
      </span>
    ),
  },
  {
    id: "invoice",
    header: "Invoice",
    cell: ({ row }) =>
      row.original.invoice ? (
        <Link
          href={`/dashboard/tenant/invoices/${row.original.invoice.id}`}
          className="font-mono text-xs font-medium text-sky-700 hover:underline"
        >
          {row.original.invoice.invoiceNumber}
        </Link>
      ) : (
        <span className="text-sm text-slate-400">—</span>
      ),
  },
  {
    id: "amount",
    header: "Amount",
    cell: ({ row }) => (
      <span className="text-sm font-bold tabular-nums text-emerald-600">
        {formatMoney(row.original.amount)}
      </span>
    ),
  },
];

type Props = {
  lease: TenantLeaseDetail;
  schedules: TenantScheduleRow[];
  payments: TenantPaymentRow[];
  schedulesLoading: boolean;
  paymentsLoading: boolean;
};

export function LeaseDetailView({
  lease,
  schedules,
  payments,
  schedulesLoading,
  paymentsLoading,
}: Props) {
  const building = lease.unit?.building?.name ?? "Building";
  const unit = lease.unit?.unitNumber ?? "—";
  const title = lease.contractNumber ?? unit;

  return (
    <div className="space-y-6 pb-10">
      <nav className="text-sm text-slate-500">
        <Link href="/dashboard/tenant" className="hover:text-slate-900">
          Home
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <Link href="/dashboard/tenant/leases" className="hover:text-slate-900">
          Leases
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">{title}</span>
      </nav>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="h-1.5 bg-linear-to-r from-slate-800 via-slate-600 to-slate-800" />
        <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-start md:justify-between md:px-8 md:py-6">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge
                className={cn(
                  "border-0 px-2.5 text-[11px] font-medium capitalize",
                  leaseStatusTone(lease.status),
                )}
              >
                {lease.status.toLowerCase()}
              </Badge>
              {lease.contractNumber && (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                  <Hash className="h-3 w-3" />
                  {lease.contractNumber}
                </span>
              )}
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {building} · {unit}
            </h1>
            <p className="flex items-center gap-1.5 text-sm text-slate-600">
              <Building2 className="h-4 w-4 text-slate-400" />
              {lease.unit?.building?.address ?? "Your leased unit"}
            </p>
          </div>
          <Button variant="outline" className="border-slate-200 shrink-0" asChild>
            <Link href="/dashboard/tenant/leases">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back to leases
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Monthly rent
          </p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">
            {formatMoney(lease.rentAmount)}
          </p>
          {lease.discountType && lease.discountType !== "NONE" && (lease.discountAmount ?? 0) > 0 && (
            <p className="mt-1 text-xs text-slate-500">
              Lease discount {lease.discountType === "PERCENTAGE" ? `${lease.discountAmount}%` : formatMoney(lease.discountAmount ?? 0)}, taken off your rent invoices
            </p>
          )}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Lease start
          </p>
          <p className="mt-1.5 text-lg font-bold text-slate-900">
            {formatTenantDate(lease.startDate)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Lease end
          </p>
          <p className="mt-1.5 text-lg font-bold text-slate-900">
            {lease.endDate ? formatTenantDate(lease.endDate) : "Open-ended"}
          </p>
        </div>
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50">
            <Calendar className="h-4 w-4 text-amber-600" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Rent schedules</h2>
            <p className="text-xs text-slate-500">Rent periods and the invoice covering each</p>
          </div>
        </header>
        <div className="p-4">
          {schedulesLoading ? (
            <DataTableSkeleton />
          ) : schedules.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No schedules on file.
            </p>
          ) : (
            <DataTable columns={scheduleColumns} data={schedules} variant="clean" />
          )}
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50">
            <CreditCard className="h-4 w-4 text-emerald-600" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Payments</h2>
            <p className="text-xs text-slate-500">Payments made against your invoices</p>
          </div>
        </header>
        <div className="p-4">
          {paymentsLoading ? (
            <DataTableSkeleton />
          ) : payments.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No payments recorded yet.
            </p>
          ) : (
            <DataTable columns={paymentColumns} data={payments} variant="clean" />
          )}
        </div>
      </section>
    </div>
  );
}
