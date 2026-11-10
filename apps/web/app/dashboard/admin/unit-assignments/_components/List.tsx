"use client";

import { sortByUnit } from "@/lib/unit-order";
import { useEffect, useMemo, useRef, useState } from "react";
import type { RowSelectionState } from "@tanstack/react-table";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  Home,
  KeyRound,
  PlusIcon,
  UserPlus,
  Users,
} from "lucide-react";
import Link from "@/lib/portal-link";

import { DataTable } from "@/components/ui/data-table";
import { DataTablePaginationControls } from "@/components/ui/data-table-pagination";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { StatCard } from "../../financial/_components/StatCard";
import {
  FeeSettingsDialog,
} from "../../owners/_components/FeeSettingsDialog";
import { AssignDialog } from "./AssignDialog";
import { BulkAssignToOwnerDialog } from "./BulkAssignToOwnerDialog";
import { getAssignmentColumns } from "./Column";
import type {
  AssignmentMeta,
  AssignmentRow,
  BuildingOption,
} from "./types";

const PAGE_SIZE = 20;

export function UnitAssignmentList() {
  const [search, setSearch] = useState("");
  const [buildingId, setBuildingId] = useState("_all");
  const [scope, setScope] = useState<"assigned" | "unassigned" | "all">(
    "assigned",
  );
  const [occupancyFilter, setOccupancyFilter] = useState("_all");
  const [page, setPage] = useState(1);

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignMode, setAssignMode] = useState<"create" | "edit">("create");
  const [feeOpen, setFeeOpen] = useState(false);
  const [selected, setSelected] = useState<AssignmentRow | null>(null);
  /** Ticked rows by unit id — kept across pages and filters. */
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const seenRows = useRef(new Map<string, AssignmentRow>());
  const [bulkOpen, setBulkOpen] = useState(false);

  const filters = useMemo(
    () => ({ search, buildingId, scope, occupancyFilter, page }),
    [search, buildingId, scope, occupancyFilter, page],
  );

  const columns = useMemo(
    () =>
      getAssignmentColumns({
        onEdit: (row) => {
          setSelected(row);
          setAssignMode("edit");
          setAssignOpen(true);
        },
        onSetFee: (row) => {
          setSelected(row);
          setFeeOpen(true);
        },
      }),
    [],
  );

  const { data: buildings = [] } = useQuery({
    queryKey: ["buildings", "unit-assignment"],
    queryFn: async () => {
      const res = await apiFetch<BuildingOption[]>(
        "/api/v1/admin/buildings?limit=100",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    staleTime: 60_000,
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ["unit-assignments", filters],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", String(PAGE_SIZE));
      if (search.trim()) params.set("search", search.trim());
      if (buildingId !== "_all") params.set("buildingId", buildingId);
      if (scope === "assigned") params.set("assignedOnly", "true");
      if (scope === "unassigned") params.set("unassignedOnly", "true");
      if (occupancyFilter !== "_all" && scope !== "unassigned") {
        params.set("occupancyType", occupancyFilter);
        params.set("assignedOnly", "true");
      }
      const res = await apiFetch<AssignmentRow[]>(
        `/api/v1/admin/unit-assignments?${params}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return {
        // Current page in unit order (server pagination unchanged).
        rows: sortByUnit(res.data || [], (u) => u.building?.name, (u) => u.unitNumber),
        pagination: res.pagination,
        meta: res.meta as AssignmentMeta | undefined,
      };
    },
  });

  const rows = data?.rows || [];
  const totalPages = data?.pagination?.totalPages ?? 1;
  const meta = data?.meta;

  useEffect(() => {
    for (const r of rows) seenRows.current.set(r.id, r);
  }, [rows]);

  const selectedRows = useMemo(
    () =>
      Object.keys(rowSelection)
        .filter((id) => rowSelection[id])
        .map((id) => seenRows.current.get(id) ?? rows.find((r) => r.id === id))
        .filter((r): r is AssignmentRow => !!r),
    [rowSelection, rows],
  );

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-red-50 px-6 py-12 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
          <AlertTriangle className="h-6 w-6 text-red-500" />
        </div>
        <h3 className="text-sm font-semibold text-red-900">
          Error loading assignments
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
            Unit Assignment
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Recent owner–unit assignments, occupancy, and rental fee settings.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Link
            href="/dashboard/admin/owners"
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50"
          >
            Owners list
          </Link>
          <Button
            type="button"
            className="bg-linear-to-r from-slate-800 to-slate-900 text-white shadow-sm hover:from-slate-700 hover:to-slate-800"
            onClick={() => {
              setSelected(null);
              setAssignMode("create");
              setAssignOpen(true);
            }}
          >
            <PlusIcon className="mr-2 h-4 w-4" />
            New assign
          </Button>
        </div>
      </div>

      {!isLoading && meta && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <StatCard
            label="Assigned"
            value={meta.assigned}
            icon={KeyRound}
            iconClass="bg-teal-50 [&_svg]:text-teal-600"
          />
          <StatCard
            label="Rented"
            value={meta.rental}
            icon={Building2}
            iconClass="bg-slate-100 [&_svg]:text-slate-600"
          />
          <StatCard
            label="Owner-occupied"
            value={meta.ownerOccupied}
            icon={Home}
            iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
          />
          <StatCard
            label="Vacant"
            value={meta.vacant}
            icon={Users}
            iconClass="bg-amber-50 [&_svg]:text-amber-600"
          />
          <StatCard
            label="Unassigned"
            value={meta.unassigned}
            icon={Building2}
            iconClass="bg-slate-100 [&_svg]:text-slate-500"
          />
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-linear-to-r from-slate-50 to-white p-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Search
              </Label>
              <Input
                placeholder="Owner, unit, or building…"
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
                  ...buildings.map((b) => ({
                    value: b.id,
                    label: b.name,
                  })),
                ]}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Scope
              </Label>
              <Select
                value={scope}
                onValueChange={(v) => {
                  setScope(v as typeof scope);
                  setPage(1);
                  if (v === "unassigned") setOccupancyFilter("_all");
                }}
              >
                <SelectTrigger className="bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="assigned">Recent assignments</SelectItem>
                  <SelectItem value="unassigned">Unassigned units</SelectItem>
                  <SelectItem value="all">All units</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Occupancy
              </Label>
              <Select
                value={occupancyFilter}
                onValueChange={(v) => {
                  setOccupancyFilter(v);
                  setPage(1);
                  if (v !== "_all") setScope("assigned");
                }}
                disabled={scope === "unassigned"}
              >
                <SelectTrigger className="bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_all">All types</SelectItem>
                  <SelectItem value="OWNER_OCCUPIED">Owner-occupied</SelectItem>
                  <SelectItem value="RENTAL">Rented</SelectItem>
                  <SelectItem value="VACANT">Vacant</SelectItem>
                </SelectContent>
              </Select>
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
              <KeyRound className="h-8 w-8 text-slate-400" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              No assignments found
            </h2>
            <p className="mt-1.5 max-w-sm text-sm text-slate-500">
              {search || buildingId !== "_all" || occupancyFilter !== "_all"
                ? "Try adjusting your filters."
                : "Assign an owner to a unit to get started."}
            </p>
            <Button
              type="button"
              className="mt-5 bg-slate-900 text-white hover:bg-slate-800"
              onClick={() => {
                setSelected(null);
                setAssignMode("create");
                setAssignOpen(true);
              }}
            >
              <PlusIcon className="mr-2 h-4 w-4" />
              New assign
            </Button>
          </div>
        ) : (
          <>
            {selectedRows.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-teal-50/60 px-4 py-2">
                <span className="text-sm font-medium text-slate-700">
                  {selectedRows.length} unit
                  {selectedRows.length === 1 ? "" : "s"} selected
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setRowSelection({})}
                  >
                    Clear
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="bg-slate-900 text-white hover:bg-slate-800"
                    onClick={() => setBulkOpen(true)}
                  >
                    <UserPlus className="mr-1.5 h-3.5 w-3.5" />
                    Assign to owner…
                  </Button>
                </div>
              </div>
            )}
            <DataTable
              columns={columns}
              data={rows}
              variant="clean"
              hidePagination
              hideToolbar
              externalPagination={{ pageIndex: page - 1, pageSize: PAGE_SIZE }}
              getRowId={(row) => row.id}
              rowSelection={rowSelection}
              onRowSelectionChange={setRowSelection}
              getRowHref={(row) =>
                `/dashboard/admin/unit-assignments/${row.id}`
              }
            />
            {totalPages > 1 && (
              <div className="border-t border-slate-100 px-3 py-2">
                <DataTablePaginationControls
                  pageIndex={page - 1}
                  pageSize={PAGE_SIZE}
                  pageCount={totalPages}
                  onPageChange={(next) => setPage(next + 1)}
                  showPageSize={false}
                />
              </div>
            )}
          </>
        )}
      </div>

      <AssignDialog
        open={assignOpen}
        onOpenChange={setAssignOpen}
        editing={assignMode === "edit" ? selected : null}
        mode={assignMode}
      />

      <BulkAssignToOwnerDialog
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        units={selectedRows}
        onAssigned={() => setRowSelection({})}
      />

      <FeeSettingsDialog
        open={feeOpen}
        onOpenChange={setFeeOpen}
        unitId={selected?.id ?? null}
        unitLabel={
          selected
            ? `${selected.building ? `${selected.building.name} — ` : ""}${selected.unitNumber}`
            : undefined
        }
        initial={selected?.feeSettings}
      />
    </div>
  );
}
