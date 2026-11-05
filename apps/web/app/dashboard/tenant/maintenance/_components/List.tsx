"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Wrench } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { TenantPageShell } from "../../_components/TenantPageShell";
import { StatCard } from "../../_components/StatCard";
import { columns, type TenantMaintenanceRow } from "./Column";

export function TenantMaintenanceList() {
  const { data: requests = [], isLoading, error } = useQuery({
    queryKey: ["tenant-maintenance"],
    queryFn: async () => {
      const res = await apiFetch<TenantMaintenanceRow[]>(
        "/api/v1/tenant/maintenance-requests",
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load");
      }
      return res.data;
    },
    staleTime: 60 * 1000,
  });

  const stats = useMemo(() => {
    const open = requests.filter((r) => r.status.toUpperCase() === "OPEN").length;
    const inProgress = requests.filter(
      (r) => r.status.toUpperCase() === "IN_PROGRESS",
    ).length;
    return { total: requests.length, open, inProgress };
  }, [requests]);

  if (error) {
    return (
      <TenantPageShell>
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Error loading requests: {(error as Error).message}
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
            <span className="font-medium text-slate-900">Maintenance</span>
          </nav>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Maintenance requests
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Issues you have reported. Contact your building manager for new
            requests.
          </p>
        </div>

        {!isLoading && requests.length > 0 && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <StatCard label="Total requests" value={stats.total} icon={Wrench} />
            <StatCard
              label="Open"
              value={stats.open}
              icon={AlertCircle}
              iconClass="bg-orange-50 [&_svg]:text-orange-600"
            />
            <StatCard
              label="In progress"
              value={stats.inProgress}
              icon={Wrench}
              iconClass="bg-amber-50 [&_svg]:text-amber-600"
            />
          </div>
        )}

        <div className="rounded-lg border border-slate-200 bg-white">
          {isLoading ? (
            <div className="p-4">
              <DataTableSkeleton />
            </div>
          ) : requests.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
                <Wrench className="h-6 w-6 text-slate-400" />
              </div>
              <h2 className="text-sm font-medium text-slate-900">No requests yet</h2>
              <p className="mt-1 max-w-sm text-sm text-slate-500">
                When you report maintenance issues, they will appear here with
                status updates from your property team.
              </p>
            </div>
          ) : (
            <DataTable
              columns={columns}
              data={requests}
              searchColumn="title"
              variant="clean"
            />
          )}
        </div>
      </div>
    </TenantPageShell>
  );
}
