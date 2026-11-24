"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { CreditCard, FileText, Smartphone } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { TenantPageShell } from "../../_components/TenantPageShell";
import { StatCard } from "../../_components/StatCard";
import {
  formatMoney,
  type InvoiceRow,
} from "@/app/dashboard/admin/financial/_components/types";
import { columns } from "./Column";

type InvoiceListResponse = {
  invoices: InvoiceRow[];
  waafiPayAvailable: boolean;
};

export function TenantInvoiceList() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["tenant-invoices"],
    queryFn: async () => {
      const res = await apiFetch<InvoiceRow[]>("/api/v1/tenant/invoices");
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load invoices");
      }
      const waafiPayAvailable = Boolean(
        (res as { waafiPayAvailable?: boolean }).waafiPayAvailable,
      );
      return {
        invoices: res.data ?? [],
        waafiPayAvailable,
      } satisfies InvoiceListResponse;
    },
    staleTime: 30_000,
  });

  const invoices = data?.invoices ?? [];
  const waafiPayAvailable = data?.waafiPayAvailable ?? false;

  const stats = useMemo(() => {
    const open = invoices.filter(
      (i) => !["PAID", "CANCELLED"].includes(i.status),
    );
    const outstanding = open.reduce((s, i) => s + i.balance, 0);
    const unpaid = open.filter(
      (i) => i.status === "PENDING" || i.status === "OVERDUE",
    ).length;
    const overdue = open.filter((i) => i.status === "OVERDUE").length;
    return { total: invoices.length, open: open.length, outstanding, unpaid, overdue };
  }, [invoices]);

  const tableColumns = useMemo(
    () => columns({ waafiPayAvailable }),
    [waafiPayAvailable],
  );

  if (error) {
    return (
      <TenantPageShell>
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Error loading invoices: {(error as Error).message}
        </div>
      </TenantPageShell>
    );
  }

  return (
    <TenantPageShell>
      <div className="space-y-6">
        <div>
          <nav className="mb-2 text-sm text-slate-500">
            <Link href="/dashboard/tenant" className="hover:text-slate-900">
              Home
            </Link>
            <span className="mx-2 text-slate-300">/</span>
            <span className="font-medium text-slate-900">Invoices</span>
          </nav>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Invoices
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            View invoice details and pay online with Waafi Pay — full or partial amounts.
          </p>
        </div>

        {!isLoading && invoices.length > 0 && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Total invoices" value={stats.total} icon={FileText} />
            <StatCard
              label="Outstanding"
              value={formatMoney(stats.outstanding)}
              sub={`${stats.open} open`}
              icon={CreditCard}
              iconClass="bg-amber-50 [&_svg]:text-amber-600"
            />
            <StatCard
              label="Unpaid"
              value={stats.unpaid}
              sub={
                stats.overdue > 0
                  ? `${stats.overdue} overdue`
                  : stats.unpaid === 0
                    ? "All clear"
                    : "Needs payment"
              }
              icon={CreditCard}
              iconClass={
                stats.overdue > 0
                  ? "bg-red-50 [&_svg]:text-red-600"
                  : "bg-amber-50 [&_svg]:text-amber-600"
              }
            />
            {waafiPayAvailable && (
              <StatCard
                label="Online pay"
                value="Waafi Pay"
                sub="EVC / ZAAD wallet"
                icon={Smartphone}
                iconClass="bg-teal-50 [&_svg]:text-teal-600"
              />
            )}
          </div>
        )}

        <div className="rounded-lg border border-slate-200 bg-white">
          {isLoading ? (
            <div className="p-4">
              <DataTableSkeleton />
            </div>
          ) : invoices.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
                <FileText className="h-6 w-6 text-slate-400" />
              </div>
              <h2 className="text-sm font-medium text-slate-900">No invoices yet</h2>
              <p className="mt-1 max-w-sm text-sm text-slate-500">
                When your property manager issues an invoice, it will appear here.
              </p>
            </div>
          ) : (
            <DataTable columns={tableColumns} data={invoices} />
          )}
        </div>
      </div>
    </TenantPageShell>
  );
}
