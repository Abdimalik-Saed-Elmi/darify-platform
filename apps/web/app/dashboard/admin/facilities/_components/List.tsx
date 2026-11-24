"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, AlertCircle, Layers, CheckCircle2 } from "lucide-react";
import { useRouter } from "@/lib/portal-nav";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { DataTablePaginationControls } from "@/components/ui/data-table-pagination";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { columns } from "./Column";
import type { FacilityRow } from "./types";

const PAGE_SIZE = 50;

function buildFacilitiesQuery(filters: {
  search: string;
  page: number;
  limit: number;
}) {
  const params = new URLSearchParams();
  params.set("page", String(filters.page));
  params.set("limit", String(filters.limit));
  if (filters.search.trim()) params.set("search", filters.search.trim());
  const q = params.toString();
  return `/api/v1/admin/facilities${q ? `?${q}` : ""}`;
}

export function FacilityList() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const filters = useMemo(
    () => ({ search, page, limit: PAGE_SIZE }),
    [search, page]
  );

  const { data, isLoading, error } = useQuery({
    queryKey: ["facilities", filters],
    queryFn: async () => {
      const response = await apiFetch<FacilityRow[]>(
        buildFacilitiesQuery(filters)
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to fetch facilities"
        );
      }
      return response.data || [];
    },
    staleTime: 30 * 1000,
  });

  const rows = data || [];
  const hasPrev = page > 1;
  const hasNext = rows.length === PAGE_SIZE;

  const stats = useMemo(() => {
    return {
      totalOnPage: rows.length,
      active: rows.filter((f) => f.isActive).length,
    };
  }, [rows]);

  if (error) {
    return (
      <div className="mx-auto max-w-7xl rounded-3xl border border-rose-200 bg-white/85 p-8 shadow-2xl backdrop-blur">
        <div className="mb-4 flex items-center gap-3 text-rose-700">
          <AlertCircle className="h-6 w-6" />
          <h1 className="text-2xl font-black">Failed to load facilities</h1>
        </div>
        <p className="mb-6 text-sm text-slate-600">
          {error instanceof Error ? error.message : "Unexpected error"}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-slate-200 bg-gradient-to-br from-blue-50 to-indigo-50 p-8 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <h1 className="text-3xl font-black text-slate-900">Facilities</h1>
            <p className="text-sm text-slate-600">
              Company-wide labels your team can attach to units (shop, office,
              gym, storage, etc.). Not tied to a building—pick them when editing
              units.
            </p>
          </div>
          <Button
            onClick={() => router.push("/dashboard/admin/facilities/new")}
            className="flex items-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 px-6 py-3 font-semibold text-white shadow-lg hover:shadow-xl"
          >
            <Plus className="h-5 w-5" />
            New facilities
          </Button>
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white/90 p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-600">
                On this page
              </p>
              <p className="mt-2 text-3xl font-bold text-slate-900">
                {stats.totalOnPage}
              </p>
            </div>
            <div className="rounded-lg bg-blue-100 p-3">
              <Layers className="h-6 w-6 text-blue-600" />
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white/90 p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-600">Active</p>
              <p className="mt-2 text-3xl font-bold text-slate-900">
                {stats.active}
              </p>
            </div>
            <div className="rounded-lg bg-emerald-100 p-3">
              <CheckCircle2 className="h-6 w-6 text-emerald-600" />
            </div>
          </div>
        </div>
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white/85 p-6 shadow-sm backdrop-blur">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2 md:col-span-2">
            <Label className="text-xs text-slate-500">Search</Label>
            <Input
              placeholder="Name or description..."
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              className="rounded-2xl border-slate-200 bg-slate-50"
            />
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white/90 p-6 shadow-sm">
        {isLoading ? (
          <div className="flex items-center justify-center p-12">
            <div className="animate-pulse space-y-4">
              <div className="h-12 w-full rounded-lg bg-slate-200" />
              <div className="h-12 w-full rounded-lg bg-slate-200" />
              <div className="h-12 w-full rounded-lg bg-slate-200" />
            </div>
          </div>
        ) : !rows.length ? (
          <div className="flex flex-col items-center justify-center gap-4 p-12">
            <div className="rounded-full bg-slate-100 p-4">
              <AlertCircle className="h-6 w-6 text-slate-600" />
            </div>
            <div className="text-center">
              <h3 className="font-semibold text-slate-900">No facilities</h3>
              <p className="text-sm text-slate-600">
                Add reusable names your admins can pick when classifying units.
              </p>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <DataTable
              columns={columns}
              data={rows}
              hidePagination
              hideToolbar
              externalPagination={{ pageIndex: page - 1, pageSize: PAGE_SIZE }}
            />
            <div className="mt-3 border-t border-slate-100 pt-3">
              <DataTablePaginationControls
                pageIndex={page - 1}
                pageSize={PAGE_SIZE}
                canPreviousPage={hasPrev}
                canNextPage={hasNext}
                onPageChange={(next) => setPage(next + 1)}
                showPageSize={false}
              />
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
