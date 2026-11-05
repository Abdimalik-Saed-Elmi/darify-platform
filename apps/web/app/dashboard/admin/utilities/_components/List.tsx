"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { PlusIcon, Zap } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { UtilityCompanyRow } from "./types";
import { filterOptions, getUtilityCompanyColumns } from "./Column";

export function UtilityCompanyList() {
  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["utility-companies"],
    queryFn: async () => {
      const res = await apiFetch<UtilityCompanyRow[]>("/api/v1/admin/utility-companies");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const columns = useMemo(() => getUtilityCompanyColumns(), []);

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {(error as Error).message}
      </div>
    );
  }

  const electricityCount = rows.filter((r) => r.type === "ELECTRICITY").length;
  const waterCount = rows.filter((r) => r.type === "WATER").length;
  const wasteCount = rows.filter((r) => r.type === "WASTE").length;
  const activeCount = rows.filter((r) => r.isActive).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Utility Companies
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Register electricity, water, and waste providers, then manage their login accounts.
          </p>
        </div>
        <Link
          href="/dashboard/admin/utilities/new"
          className="inline-flex shrink-0 items-center justify-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-all hover:bg-slate-800"
        >
          <PlusIcon className="mr-2 h-4 w-4" />
          Register Company
        </Link>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-linear-to-r from-amber-50 via-sky-50 to-emerald-50 px-4 py-3">
          <p className="text-sm text-slate-600">
            <span className="font-semibold text-slate-900">{activeCount}</span> active
            <span className="mx-2 text-slate-300">·</span>
            <span className="font-semibold text-slate-900">{electricityCount}</span> electricity
            <span className="mx-2 text-slate-300">·</span>
            <span className="font-semibold text-slate-900">{waterCount}</span> water
            <span className="mx-2 text-slate-300">·</span>
            <span className="font-semibold text-slate-900">{wasteCount}</span> waste
          </p>
        </div>
        {isLoading ? (
          <div className="p-6">
            <DataTableSkeleton />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
            <Zap className="mb-4 h-12 w-12 text-amber-400" />
            <h2 className="text-base font-semibold text-slate-900">No utility companies yet</h2>
            <p className="mt-1 text-sm text-slate-500">
              Register your first electricity, water, or waste provider.
            </p>
            <Link
              href="/dashboard/admin/utilities/new"
              className="mt-5 inline-flex items-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
            >
              <PlusIcon className="mr-2 h-4 w-4" />
              Register first company
            </Link>
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={rows}
            searchColumn="name"
            filterColumn="type"
            filterOptions={filterOptions}
            filterTitle="Type"
            variant="clean"
          />
        )}
      </div>
    </div>
  );
}
