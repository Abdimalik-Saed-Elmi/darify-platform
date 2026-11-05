"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, AlertCircle, Building2, ClipboardList } from "lucide-react";
import { useRouter } from "@/lib/portal-nav";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { DataTablePaginationControls } from "@/components/ui/data-table-pagination";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Label } from "@/components/ui/label";
import { columns } from "./Column";
import type {
  BuildingOption,
  MaintenancePriority,
  MaintenanceRow,
  MaintenanceStatus,
} from "./types";
import { PRIORITIES, PRIORITY_LABELS, STATUSES, STATUS_LABELS } from "./types";

const PAGE_SIZE = 20;

function buildQuery(filters: {
  search: string;
  buildingId: string;
  status: string;
  priority: string;
  page: number;
  limit: number;
}) {
  const params = new URLSearchParams();
  params.set("page", String(filters.page));
  params.set("limit", String(filters.limit));
  if (filters.search.trim()) params.set("search", filters.search.trim());
  if (filters.buildingId && filters.buildingId !== "_all") {
    params.set("buildingId", filters.buildingId);
  }
  if (filters.status && filters.status !== "_all") {
    params.set("status", filters.status);
  }
  if (filters.priority && filters.priority !== "_all") {
    params.set("priority", filters.priority);
  }
  const q = params.toString();
  return `/api/v1/admin/maintenance-requests${q ? `?${q}` : ""}`;
}

export function MaintenanceList() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [buildingId, setBuildingId] = useState("_all");
  const [status, setStatus] = useState("_all");
  const [priority, setPriority] = useState("_all");
  const [page, setPage] = useState(1);

  const filters = useMemo(
    () => ({ search, buildingId, status, priority, page, limit: PAGE_SIZE }),
    [search, buildingId, status, priority, page]
  );

  const { data: buildings } = useQuery({
    queryKey: ["buildings", "options"],
    queryFn: async () => {
      const response = await apiFetch<BuildingOption[]>(
        "/api/v1/admin/buildings"
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to load buildings"
        );
      }
      return response.data || [];
    },
    staleTime: 60 * 1000,
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ["maintenance-requests", filters],
    queryFn: async () => {
      const response = await apiFetch<MaintenanceRow[]>(buildQuery(filters));
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to load requests"
        );
      }
      return response.data || [];
    },
    staleTime: 30 * 1000,
  });

  const rows = data || [];
  const hasPrev = page > 1;
  const hasNext = rows.length === PAGE_SIZE;

  const openCount = useMemo(
    () => rows.filter((r) => r.status === "OPEN" || r.status === "IN_PROGRESS")
      .length,
    [rows]
  );

  if (error) {
    return (
      <div className="mx-auto max-w-7xl rounded-3xl border border-rose-200 bg-white/85 p-8 shadow-2xl backdrop-blur">
        <div className="mb-4 flex items-center gap-3 text-rose-700">
          <AlertCircle className="h-6 w-6" />
          <h1 className="text-2xl font-black">Failed to load requests</h1>
        </div>
        <p className="text-sm text-slate-600">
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
            <h1 className="text-3xl font-black text-slate-900">
              Maintenance requests
            </h1>
            <p className="text-sm text-slate-600">
              Track issues and repairs by building, unit, status, and assignee.
            </p>
          </div>
          <Button
            onClick={() => router.push("/dashboard/admin/maintenance/new")}
            className="flex items-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 px-6 py-3 font-semibold text-white shadow-lg hover:shadow-xl"
          >
            <Plus className="h-5 w-5" />
            New request
          </Button>
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white/90 p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-600">On this page</p>
              <p className="mt-2 text-3xl font-bold text-slate-900">
                {rows.length}
              </p>
            </div>
            <div className="rounded-lg bg-blue-100 p-3">
              <ClipboardList className="h-6 w-6 text-blue-600" />
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white/90 p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-600">
                Open or in progress
              </p>
              <p className="mt-2 text-3xl font-bold text-slate-900">
                {openCount}
              </p>
            </div>
            <div className="rounded-lg bg-amber-100 p-3">
              <Building2 className="h-6 w-6 text-amber-700" />
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white/90 p-6 shadow-sm">
          <p className="text-sm text-slate-500">
            Use filters to focus on a building, status, or priority. Pagination
            uses 50 items per page.
          </p>
        </div>
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white/85 p-6 shadow-sm backdrop-blur">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-2 md:col-span-2">
            <Label className="text-xs text-slate-500">Search</Label>
            <Input
              placeholder="Title or description..."
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              className="rounded-2xl border-slate-200 bg-slate-50"
            />
          </div>
          <div className="space-y-2">
            <Label className="text-xs text-slate-500">Building</Label>
            <SearchableSelect
              value={buildingId}
              onValueChange={(v) => {
                setPage(1);
                setBuildingId(v);
              }}
              placeholder="All buildings"
              searchPlaceholder="Search buildings…"
              emptyText="No buildings found."
              className="rounded-2xl border-slate-200 bg-white"
              options={[
                { value: "_all", label: "All buildings" },
                ...(buildings || []).map((b) => ({
                  value: b.id,
                  label: b.name,
                })),
              ]}
            />
          </div>
          <div className="space-y-2">
            <Label className="text-xs text-slate-500">Status</Label>
            <Select
              value={status}
              onValueChange={(v) => {
                setPage(1);
                setStatus(v);
              }}
            >
              <SelectTrigger className="rounded-2xl border-slate-200 bg-white">
                <SelectValue placeholder="All statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="_all">All statuses</SelectItem>
                {(STATUSES as MaintenanceStatus[]).map((s) => (
                  <SelectItem key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2 lg:col-span-2">
            <Label className="text-xs text-slate-500">Priority</Label>
            <Select
              value={priority}
              onValueChange={(v) => {
                setPage(1);
                setPriority(v);
              }}
            >
              <SelectTrigger className="rounded-2xl border-slate-200 bg-white">
                <SelectValue placeholder="All priorities" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="_all">All priorities</SelectItem>
                {(PRIORITIES as MaintenancePriority[]).map((p) => (
                  <SelectItem key={p} value={p}>
                    {PRIORITY_LABELS[p]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white/90 p-6 shadow-sm">
        {isLoading ? (
          <div className="flex items-center justify-center p-12">
            <div className="animate-pulse space-y-4">
              <div className="h-12 w-full rounded-lg bg-slate-200" />
              <div className="h-12 w-full rounded-lg bg-slate-200" />
            </div>
          </div>
        ) : !rows.length ? (
          <div className="flex flex-col items-center justify-center gap-4 p-12 text-center">
            <AlertCircle className="h-8 w-8 text-slate-400" />
            <p className="font-medium text-slate-900">No requests</p>
            <p className="text-sm text-slate-600">
              Create a request or adjust filters.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <DataTable
              columns={columns}
              dateFilter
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
