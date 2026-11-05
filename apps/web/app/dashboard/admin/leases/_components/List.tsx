"use client";

import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Archive, FileText, PlusIcon } from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { cn } from "@/lib/utils";
import { sortByUnit } from "@/lib/unit-order";

import { buildLeaseColumns } from "./Column";
import type { LeaseListFilter, LeaseListRow } from "./types";
import {
  LEASE_LIST_FILTER_LABELS,
  LEASE_LIST_FILTER_TABS,
  leaseRowTone,
} from "./types";

/** Backend max per request — load all matching rows for client filter → paginate. */
const FETCH_PAGE_SIZE = 100;

function buildListParams(filters: {
  status: string;
  isArchived: boolean;
  page: number;
}) {
  const params = new URLSearchParams();
  params.set("page", String(filters.page));
  params.set("limit", String(FETCH_PAGE_SIZE));
  params.set("isArchived", filters.isArchived ? "true" : "false");
  if (filters.status && filters.status !== "_all") {
    params.set("status", filters.status);
  }
  return params;
}

type Props = {
  mode?: "main" | "archived";
};

export function LeaseList({ mode = "main" }: Props) {
  const router = useRouter();
  const archived = mode === "archived";
  const [tab, setTab] = useState<LeaseListFilter>("ALL");

  const serverFilters = useMemo(
    () => ({
      status: archived ? "_all" : tab === "ALL" ? "_all" : tab,
      isArchived: archived,
    }),
    [archived, tab],
  );

  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["leases", serverFilters],
    queryFn: async () => {
      const params = buildListParams({ ...serverFilters, page: 1 });
      const first = await apiFetch<LeaseListRow[]>(
        `/api/v1/admin/leases?${params}`,
      );
      if (!first.success) {
        throw new Error(formatApiError(first.error) || "Failed to load leases");
      }

      const all = [...(first.data || [])];
      const totalPages = first.pagination?.totalPages ?? 1;

      if (totalPages > 1) {
        const extraPages = await Promise.all(
          Array.from({ length: totalPages - 1 }, (_, index) => {
            const pageParams = buildListParams({
              ...serverFilters,
              page: index + 2,
            });
            return apiFetch<LeaseListRow[]>(
              `/api/v1/admin/leases?${pageParams}`,
            );
          }),
        );
        for (const res of extraPages) {
          if (!res.success) {
            throw new Error(
              formatApiError(res.error) || "Failed to load leases",
            );
          }
          all.push(...(res.data || []));
        }
      }

      return sortByUnit(
        all,
        (r) => r.unit?.building?.name,
        (r) => r.unit?.unitNumber,
      );
    },
    staleTime: 30_000,
  });

  const columns = useMemo(() => buildLeaseColumns(archived), [archived]);

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        Error loading leases: {(error as Error).message}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-800 ring-1 ring-inset ring-teal-600/10">
            <FileText className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              {archived ? "Archived leases" : "Lease Management"}
              {!isLoading ? (
                <span className="ml-2 text-sm font-medium tabular-nums text-slate-400">
                  {rows.length}
                </span>
              ) : null}
            </h1>
            <p className="mt-0.5 max-w-xl text-sm text-slate-500">
              {archived
                ? "Expired and terminated leases moved out of the main view."
                : "Contracts, occupancy, and rent schedules."}
            </p>
          </div>
        </div>
        {!archived && (
          <Link
            href="/dashboard/admin/leases/new"
            className="inline-flex h-9 shrink-0 items-center justify-center rounded-md bg-slate-900 px-3.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
          >
            <PlusIcon className="mr-1.5 h-4 w-4" />
            Create lease
          </Link>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {!archived ? (
          <div
            className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5"
            role="tablist"
            aria-label="Lease status"
          >
            {LEASE_LIST_FILTER_TABS.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                  tab === t
                    ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80"
                    : "text-slate-500 hover:text-slate-800",
                )}
              >
                {LEASE_LIST_FILTER_LABELS[t]}
              </button>
            ))}
          </div>
        ) : (
          <div />
        )}
        {archived ? (
          <Link
            href="/dashboard/admin/leases"
            className="text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            Back to active list
          </Link>
        ) : (
          <Link
            href="/dashboard/admin/leases/archived"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            <Archive className="h-3.5 w-3.5" />
            Archived
          </Link>
        )}
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {isLoading ? (
          <div className="px-3 py-2">
            <DataTableSkeleton />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
              <FileText className="h-5 w-5 text-slate-400" />
            </div>
            <h2 className="text-sm font-semibold text-slate-900">No leases found</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              {archived
                ? "Archived expired or terminated leases will appear here."
                : "Create a lease or choose a different status filter."}
            </p>
            {!archived && (
              <button
                type="button"
                onClick={() => router.push("/dashboard/admin/leases/new")}
                className="mt-4 inline-flex h-9 items-center rounded-md bg-slate-900 px-3.5 text-sm font-medium text-white hover:bg-slate-800"
              >
                <PlusIcon className="mr-1.5 h-4 w-4" />
                Create lease
              </button>
            )}
          </div>
        ) : (
          <DataTable
            columns={columns}
            dateFilter
            data={rows}
            searchColumn="tenant"
            searchPlaceholder="Search tenant or unit…"
            variant="clean"
            emptyMessage="No leases match this search."
            getRowHref={(row) => `/dashboard/admin/leases/${row.id}`}
            getRowClassName={(row) =>
              leaseRowTone(row.status, archived || row.isArchived)
            }
          />
        )}
      </div>
    </div>
  );
}
