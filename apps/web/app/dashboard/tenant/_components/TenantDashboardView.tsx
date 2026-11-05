"use client";

import Link from "next/link";
import {
  Calendar,
  ChevronRight,
  CreditCard,
  FileText,
  Home,
  Mail,
  Receipt,
  Wrench,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  tenantDisplayEmail,
  tenantDisplayName,
} from "@/lib/tenant-display";
import { formatMoney } from "../../admin/reports/_components/types";
import { StatCard } from "./StatCard";
import { formatTenantDate, formatTenantDateTime, leaseStatusTone } from "./types";

export type TenantDashboardData = {
  hasProfile: boolean;
  tenant: (Parameters<typeof tenantDisplayName>[0] & {
    id: string;
    companyId: string;
    isActive: boolean;
  }) | null;
  leasesActive: number;
  leases: Array<{
    id: string;
    status: string;
    contractNumber?: string | null;
    rentAmount: number;
    unit?: {
      unitNumber: string;
      building?: { name: string };
    } | null;
  }>;
  upcomingDue: Array<{
    id: string;
    dueDate: string;
    expectedAmount: number;
    paidAmount: number;
    leaseId: string;
  }>;
  recentPayments: Array<{
    id: string;
    amount: number;
    paidAt: string;
    leaseId: string | null;
    receiptNumber?: string | null;
    method?: string | null;
  }>;
};

function tenantInitials(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || "TN";
}

type Props = {
  data: TenantDashboardData;
};

export function TenantDashboardView({ data }: Props) {
  const tenant = data.tenant!;
  const displayName = tenantDisplayName(tenant);
  const upcomingTotal = data.upcomingDue.reduce(
    (sum, row) => sum + (row.expectedAmount - row.paidAmount),
    0,
  );
  const recentPaidTotal = data.recentPayments.reduce((sum, p) => sum + p.amount, 0);

  return (
    <div className="space-y-6 pb-10">
      <nav className="text-sm text-slate-500">
        <span className="font-medium text-slate-900">Home</span>
      </nav>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="h-1.5 bg-linear-to-r from-slate-800 via-slate-600 to-slate-800" />
        <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-center md:justify-between md:px-8 md:py-6">
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xl font-bold text-slate-600 shadow-sm">
              {tenantInitials(displayName)}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">
                Tenant portal
              </p>
              <h1 className="truncate text-xl font-bold text-slate-900 md:text-2xl">
                {displayName}
              </h1>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600">
                <Mail className="h-3.5 w-3.5 text-slate-400" />
                {tenantDisplayEmail(tenant)}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button variant="outline" className="border-slate-200" asChild>
              <Link href="/dashboard/tenant/invoices">
                <CreditCard className="mr-2 h-4 w-4" />
                Invoices
              </Link>
            </Button>
            <Button variant="outline" className="border-slate-200" asChild>
              <Link href="/dashboard/tenant/leases">
                <FileText className="mr-2 h-4 w-4" />
                Leases
              </Link>
            </Button>
            <Button variant="outline" className="border-slate-200" asChild>
              <Link href="/dashboard/tenant/payments">
                <CreditCard className="mr-2 h-4 w-4" />
                Payments
              </Link>
            </Button>
            <Button variant="outline" className="border-slate-200" asChild>
              <Link href="/dashboard/tenant/maintenance">
                <Wrench className="mr-2 h-4 w-4" />
                Maintenance
              </Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Active leases"
          value={data.leasesActive}
          sub={data.leases.length > 0 ? `${data.leases.length} total on file` : undefined}
          icon={Home}
          iconClass="bg-indigo-50 [&_svg]:text-indigo-600"
        />
        <StatCard
          label="Upcoming charges"
          value={data.upcomingDue.length}
          sub={
            upcomingTotal > 0
              ? `${formatMoney(upcomingTotal)} outstanding`
              : "All caught up"
          }
          icon={Calendar}
          iconClass="bg-amber-50 [&_svg]:text-amber-600"
        />
        <StatCard
          label="Recent payments"
          value={data.recentPayments.length}
          sub={
            recentPaidTotal > 0
              ? `${formatMoney(recentPaidTotal)} paid recently`
              : undefined
          }
          icon={CreditCard}
          iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
        />
        <StatCard
          label="Quick links"
          value="4"
          sub="Invoices · Leases · Bills"
          icon={Receipt}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          href="/dashboard/tenant/invoices"
          className="group flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3.5 shadow-sm transition hover:border-teal-200 hover:shadow-md"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-teal-50">
              <CreditCard className="h-4 w-4 text-teal-600" />
            </div>
            <span className="text-sm font-semibold text-slate-900">Invoices</span>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-600" />
        </Link>
        <Link
          href="/dashboard/tenant/leases"
          className="group flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3.5 shadow-sm transition hover:border-slate-300 hover:shadow-md"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-indigo-50">
              <FileText className="h-4 w-4 text-indigo-600" />
            </div>
            <span className="text-sm font-semibold text-slate-900">Leases</span>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-600" />
        </Link>
        <Link
          href="/dashboard/tenant/utility-bills"
          className="group flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3.5 shadow-sm transition hover:border-slate-300 hover:shadow-md"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-sky-50">
              <Zap className="h-4 w-4 text-sky-600" />
            </div>
            <span className="text-sm font-semibold text-slate-900">Utility bills</span>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-600" />
        </Link>
        <Link
          href="/dashboard/tenant/maintenance"
          className="group flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3.5 shadow-sm transition hover:border-slate-300 hover:shadow-md"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-orange-50">
              <Wrench className="h-4 w-4 text-orange-600" />
            </div>
            <span className="text-sm font-semibold text-slate-900">Maintenance</span>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-600" />
        </Link>
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50">
              <Home className="h-4 w-4 text-emerald-600" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Your leases</h2>
              <p className="text-xs text-slate-500">Units you are associated with</p>
            </div>
          </div>
          <Button size="sm" variant="outline" className="border-slate-200" asChild>
            <Link href="/dashboard/tenant/leases">View all</Link>
          </Button>
        </header>
        {data.leases.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-slate-500">
            No leases on file yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.leases.map((lease) => (
              <Link
                key={lease.id}
                href={`/dashboard/tenant/leases/${lease.id}`}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 transition hover:bg-slate-50/80"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">
                    {lease.unit?.building?.name ?? "Building"} · Unit{" "}
                    {lease.unit?.unitNumber ?? "—"}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Rent {formatMoney(lease.rentAmount)}
                    {lease.contractNumber ? ` · ${lease.contractNumber}` : ""}
                  </p>
                </div>
                <span
                  className={cn(
                    "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize",
                    leaseStatusTone(lease.status),
                  )}
                >
                  {lease.status.toLowerCase()}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <header className="border-b border-slate-100 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-900">Upcoming rent lines</h2>
            <p className="text-xs text-slate-500">Next scheduled amounts</p>
          </header>
          {data.upcomingDue.length === 0 ? (
            <p className="px-5 py-8 text-sm text-slate-500">Nothing scheduled ahead.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.upcomingDue.map((row) => (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm"
                >
                  <span className="text-slate-600">{formatTenantDate(row.dueDate)}</span>
                  <span className="font-semibold tabular-nums text-slate-900">
                    {formatMoney(row.expectedAmount)}
                  </span>
                  <Link
                    href={`/dashboard/tenant/leases/${row.leaseId}`}
                    className="text-xs font-medium text-sky-700 hover:underline"
                  >
                    View lease
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Recent payments</h2>
              <p className="text-xs text-slate-500">Latest invoice payments recorded</p>
            </div>
            <Button size="sm" variant="outline" className="border-slate-200" asChild>
              <Link href="/dashboard/tenant/payments">View all</Link>
            </Button>
          </header>
          {data.recentPayments.length === 0 ? (
            <p className="px-5 py-8 text-sm text-slate-500">No payments recorded yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.recentPayments.map((payment) => (
                <li
                  key={payment.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-5 py-3"
                >
                  <span className="text-sm text-slate-600">
                    {formatTenantDateTime(payment.paidAt)}
                    {payment.method ? ` · ${payment.method}` : ""}
                    {payment.receiptNumber ? ` · ${payment.receiptNumber}` : ""}
                  </span>
                  <span className="text-base font-bold tabular-nums text-emerald-600">
                    {formatMoney(payment.amount)}
                  </span>
                  {payment.leaseId ? (
                    <Link
                      href={`/dashboard/tenant/leases/${payment.leaseId}`}
                      className="text-xs font-medium text-sky-700 hover:underline"
                    >
                      View lease
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
