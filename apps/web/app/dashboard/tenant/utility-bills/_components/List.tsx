"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Zap } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import {
  formatMoney,
  isUtilityBillUnpaid,
  type UtilityBill,
} from "@/app/dashboard/utility/_components/types";
import { TenantPageShell } from "../../_components/TenantPageShell";
import { StatCard } from "../../_components/StatCard";
import { columns } from "./Column";

export function TenantUtilityBillsList() {
  const { data: bills = [], isLoading, error } = useQuery({
    queryKey: ["tenant-utility-bills"],
    queryFn: async () => {
      const res = await apiFetch<UtilityBill[]>("/api/v1/tenant/utility-bills");
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load bills");
      }
      return res.data;
    },
    staleTime: 60 * 1000,
  });

  const stats = useMemo(() => {
    const total = bills.length;
    const unpaid = bills.filter((b) => isUtilityBillUnpaid(b.status)).length;
    const totalAmount = bills.reduce((sum, b) => sum + Number(b.totalAmount || 0), 0);
    return { total, unpaid, totalAmount };
  }, [bills]);

  if (error) {
    return (
      <TenantPageShell>
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Error loading bills: {(error as Error).message}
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
            <span className="font-medium text-slate-900">Service bills</span>
          </nav>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Service bills
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Electricity and water bills from your service providers.
          </p>
        </div>

        {!isLoading && bills.length > 0 && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <StatCard label="Total bills" value={stats.total} icon={Zap} />
            <StatCard
              label="Outstanding"
              value={stats.unpaid}
              sub={stats.unpaid === 0 ? "All paid" : "Needs attention"}
              icon={Zap}
              iconClass="bg-amber-50 [&_svg]:text-amber-600"
            />
            <StatCard
              label="Billed total"
              value={formatMoney(stats.totalAmount)}
              icon={Zap}
              iconClass="bg-sky-50 [&_svg]:text-sky-600"
            />
          </div>
        )}

        <div className="rounded-lg border border-slate-200 bg-white">
          {isLoading ? (
            <div className="p-4">
              <DataTableSkeleton />
            </div>
          ) : bills.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
                <Zap className="h-6 w-6 text-slate-400" />
              </div>
              <h2 className="text-sm font-medium text-slate-900">No bills yet</h2>
              <p className="mt-1 max-w-sm text-sm text-slate-500">
                Service bills issued to your unit will appear here when available.
              </p>
            </div>
          ) : (
            <DataTable
              columns={columns}
              data={bills}
              searchColumn="bill"
              variant="clean"
            />
          )}
        </div>
      </div>
    </TenantPageShell>
  );
}
