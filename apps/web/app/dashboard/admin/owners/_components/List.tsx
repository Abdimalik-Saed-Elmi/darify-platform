"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Building2, PlusIcon, Users } from "lucide-react";
import Link from "@/lib/portal-link";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { DataTable } from "@/components/ui/data-table";
import { COMPACT_TABLE_CLASS, STICKY_LAST_COLUMN_CLASS } from "@/components/ui/data-table-cells";
import { DataTablePaginationControls } from "@/components/ui/data-table-pagination";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Label } from "@/components/ui/label";
import { StatCard } from "../../financial/_components/StatCard";
import { columns } from "./Column";
import type { BuildingOption, OwnerRow } from "./types";

const PAGE_SIZE = 20;

export function OwnerList() {
  const [search, setSearch] = useState("");
  const [buildingId, setBuildingId] = useState("_all");
  const [page, setPage] = useState(1);

  const filters = useMemo(
    () => ({ search, buildingId, page, limit: PAGE_SIZE }),
    [search, buildingId, page],
  );

  const { data: buildings } = useQuery({
    queryKey: ["buildings", "options"],
    queryFn: async () => {
      const response = await apiFetch<BuildingOption[]>(
        "/api/v1/admin/buildings",
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to load buildings",
        );
      }
      return response.data || [];
    },
    staleTime: 60 * 1000,
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ["owners", filters],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", String(PAGE_SIZE));
      if (search.trim()) params.set("search", search.trim());
      if (buildingId !== "_all") params.set("buildingId", buildingId);
      const response = await apiFetch<OwnerRow[]>(
        `/api/v1/admin/owners?${params}`,
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to fetch owners",
        );
      }
      return {
        rows: response.data || [],
        pagination: response.pagination,
        meta: response.meta as { active?: number; withUnits?: number } | undefined,
      };
    },
    staleTime: 30 * 1000,
  });

  const rows = data?.rows || [];
  const totalPages = data?.pagination?.totalPages ?? 1;
  const totalItems = data?.pagination?.totalItems ?? rows.length;

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-red-50 px-6 py-12 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
          <AlertTriangle className="h-6 w-6 text-red-500" />
        </div>
        <h3 className="text-sm font-semibold text-red-900">
          Error loading owners
        </h3>
        <p className="mt-1 text-sm text-red-700">
          {(error as Error).message}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Property owners
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Manage property owner accounts, linked units, and payout balances.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Link
            href="/dashboard/admin/unit-assignments"
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50"
          >
            Unit assignment
          </Link>
          <Link
            href="/dashboard/admin/owners/new"
            className="inline-flex items-center justify-center rounded-lg bg-linear-to-r from-slate-800 to-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm transition-all hover:from-slate-700 hover:to-slate-800 hover:shadow-md"
          >
            <PlusIcon className="mr-2 h-4 w-4" />
            New owner
          </Link>
        </div>
      </div>

      {!isLoading && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <StatCard
            label="Total"
            value={totalItems}
            icon={Users}
            iconClass="bg-slate-100 [&_svg]:text-slate-600"
          />
          <StatCard
            label="Active"
            value={data?.meta?.active ?? rows.filter((o) => o.isActive).length}
            icon={Users}
            iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
          />
          <StatCard
            label="With units"
            value={
              data?.meta?.withUnits ??
              rows.filter((o) => o._count.ownerships > 0).length
            }
            icon={Building2}
            iconClass="bg-teal-50 [&_svg]:text-teal-600"
          />
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-linear-to-r from-slate-50 to-white p-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Search
              </Label>
              <Input
                placeholder="Name or email..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="bg-white"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Building
              </Label>
              <SearchableSelect
                value={buildingId}
                onValueChange={(v) => {
                  setBuildingId(v);
                  setPage(1);
                }}
                placeholder="All buildings"
                searchPlaceholder="Search buildings…"
                emptyText="No buildings found."
                className="bg-white"
                options={[
                  { value: "_all", label: "All buildings" },
                  ...(buildings || []).map((b) => ({
                    value: b.id,
                    label: b.name,
                  })),
                ]}
              />
            </div>
          </div>
        </div>

        {isLoading ? (
          <div className="p-6">
            <DataTableSkeleton />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-linear-to-br from-slate-100 to-slate-50 shadow-sm ring-1 ring-slate-200">
              <Users className="h-8 w-8 text-slate-400" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              No owners found
            </h2>
            <p className="mt-1.5 max-w-sm text-sm text-slate-500">
              {search || buildingId !== "_all"
                ? "Try adjusting your filters to find owners."
                : "Create an owner account, then assign units."}
            </p>
            <Link
              href="/dashboard/admin/owners/new"
              className="mt-5 inline-flex items-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              <PlusIcon className="mr-2 h-4 w-4" />
              Create first owner
            </Link>
          </div>
        ) : (
          <>
            <DataTable
              columns={columns}
              dateFilter
              data={rows}
              variant="clean"
              tableClassName={`${COMPACT_TABLE_CLASS} ${STICKY_LAST_COLUMN_CLASS}`}
              hideToolbar
              hidePagination
              externalPagination={{ pageIndex: page - 1, pageSize: PAGE_SIZE }}
              getRowHref={(row) => `/dashboard/admin/owners/${row.id}`}
            />
            {(totalPages > 1 || totalItems > 0) && (
              <div className="border-t border-slate-100 px-3 py-2">
                <DataTablePaginationControls
                  pageIndex={page - 1}
                  pageSize={PAGE_SIZE}
                  pageCount={totalPages}
                  totalRows={totalItems}
                  onPageChange={(next) => setPage(next + 1)}
                  showPageSize={false}
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
