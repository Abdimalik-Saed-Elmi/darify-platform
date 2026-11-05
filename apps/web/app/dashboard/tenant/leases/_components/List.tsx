"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { FileText, Home } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { TenantPageShell } from "../../_components/TenantPageShell";
import { StatCard } from "../../_components/StatCard";
import { columns } from "./Column";
import type { TenantLeaseRow } from "./types";

export function TenantLeaseList() {
  const { data: leases = [], isLoading, error } = useQuery({
    queryKey: ["tenant-leases"],
    queryFn: async () => {
      const res = await apiFetch<TenantLeaseRow[]>("/api/v1/tenant/leases");
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load leases");
      }
      return res.data;
    },
    staleTime: 60 * 1000,
  });

  const active = leases.filter((l) => l.status.toUpperCase() === "ACTIVE").length;

  if (error) {
    return (
      <TenantPageShell>
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Error loading leases: {(error as Error).message}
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
            <span className="font-medium text-slate-900">Leases</span>
          </nav>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            My leases
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Read-only view of your lease contracts, rent schedules, and payment
            history.
          </p>
        </div>

        {!isLoading && leases.length > 0 && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <StatCard
              label="Total leases"
              value={leases.length}
              icon={FileText}
            />
            <StatCard
              label="Active"
              value={active}
              sub={leases.length - active > 0 ? `${leases.length - active} other` : undefined}
              icon={Home}
              iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
            />
          </div>
        )}

        <div className="rounded-lg border border-slate-200 bg-white">
          {isLoading ? (
            <div className="p-4">
              <DataTableSkeleton />
            </div>
          ) : leases.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
                <FileText className="h-6 w-6 text-slate-400" />
              </div>
              <h2 className="text-sm font-medium text-slate-900">No leases yet</h2>
              <p className="mt-1 max-w-sm text-sm text-slate-500">
                No lease contracts are linked to your account. Contact your
                property manager if this looks wrong.
              </p>
            </div>
          ) : (
            <DataTable
              columns={columns}
              data={leases}
              searchColumn="location"
              variant="clean"
            />
          )}
        </div>
      </div>
    </TenantPageShell>
  );
}
