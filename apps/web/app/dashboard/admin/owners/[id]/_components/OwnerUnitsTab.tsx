"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  Building2,
  Home,
  Receipt,
  Search,
  Settings2,
  UserMinus,
  UserPlus,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { DataTable } from "@/components/ui/data-table";
import { DataTablePaginationControls } from "@/components/ui/data-table-pagination";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import {
  ActionIconBtn,
  ActionIconGroup,
  NaCell,
  StackedCell,
  StatusPill,
  dataTableActionsColumn,
  dataTableIndexColumn,
  stopRowClick,
} from "@/components/ui/data-table-cells";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  FeeSettingsDialog,
  formatFeeSummary,
} from "../../_components/FeeSettingsDialog";
import { OccupancyPill } from "./OccupancyPill";
import { ServiceChargeDialog } from "./ServiceChargeDialog";
import { ownerProfileKey, type OwnerSummary, type OwnerUnitRow } from "./types";

const PAGE_SIZE = 10;

const SOURCE_HINT: Record<OwnerUnitRow["serviceCharge"]["source"], string> = {
  OVERRIDE: "Unit override",
  UNIT_TYPE: "Unit type rate",
  NONE: "No rate",
};

function unitLabel(row: OwnerUnitRow) {
  return `${row.unit.building ? `${row.unit.building.name} — ` : ""}${row.unit.unitNumber}`;
}

export function OwnerUnitsTab({
  ownerId,
  ownerName,
  buildings,
  initialBuildingId,
  onAssignUnits,
}: {
  ownerId: string;
  ownerName: string;
  buildings: OwnerSummary["buildings"];
  /** Pre-selected Building filter (e.g. opened from the Overview tab). */
  initialBuildingId?: string;
  onAssignUnits: () => void;
}) {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [buildingId, setBuildingId] = useState(initialBuildingId || "_all");
  const [page, setPage] = useState(1);

  const [feeRow, setFeeRow] = useState<OwnerUnitRow | null>(null);
  const [chargeRow, setChargeRow] = useState<OwnerUnitRow | null>(null);
  const [endRow, setEndRow] = useState<OwnerUnitRow | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ownerProfileKey(ownerId, "units", { search, buildingId, page }),
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
      });
      if (search) params.set("search", search);
      if (buildingId !== "_all") params.set("buildingId", buildingId);
      const res = await apiFetch<OwnerUnitRow[]>(
        `/api/v1/admin/owners/${ownerId}/units?${params}`,
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load units");
      }
      return { rows: res.data ?? [], pagination: res.pagination };
    },
    placeholderData: (prev) => prev,
    staleTime: 15 * 1000,
  });

  const endMutation = useMutation({
    mutationFn: async (row: OwnerUnitRow) => {
      const res = await apiFetch(
        `/api/v1/admin/ownerships/${row.ownershipId}`,
        {
          method: "PUT",
          body: JSON.stringify({
            isActive: false,
            endDate: new Date().toISOString(),
          }),
        },
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to end ownership");
      }
    },
    onSuccess: (_d, row) => {
      adminToast({
        title: "Ownership ended",
        description: `${unitLabel(row)} is no longer owned by ${ownerName}.`,
      });
      queryClient.invalidateQueries({ queryKey: ownerProfileKey(ownerId) });
      queryClient.invalidateQueries({ queryKey: ["owners"] });
      queryClient.invalidateQueries({ queryKey: ["unit-assignments"] });
      setEndRow(null);
    },
    onError: (e: Error) =>
      adminToast({
        title: "Could not end ownership",
        description: e.message,
        variant: "destructive",
      }),
  });

  const columns = useMemo<ColumnDef<OwnerUnitRow>[]>(
    () => [
      dataTableIndexColumn<OwnerUnitRow>(),
      {
        id: "building",
        header: "Building",
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-slate-700">
            <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            {row.original.unit.building?.name}
          </span>
        ),
      },
      {
        id: "unit",
        header: "Unit",
        cell: ({ row }) => (
          <StackedCell
            primary={row.original.unit.unitNumber}
            secondary={
              row.original.unit.floorNumber != null
                ? `Floor ${row.original.unit.floorNumber}`
                : undefined
            }
          />
        ),
      },
      {
        id: "unitType",
        header: "Unit type",
        cell: ({ row }) => <NaCell value={row.original.unit.unitType} />,
      },
      {
        id: "occupancy",
        header: "Occupancy",
        cell: ({ row }) => <OccupancyPill occupancy={row.original.occupancy} />,
      },
      {
        id: "tenant",
        header: "Tenant",
        cell: ({ row }) =>
          row.original.tenant ? (
            <StackedCell
              primary={row.original.tenant.name}
              secondary={row.original.tenant.phone}
            />
          ) : (
            <span className="text-sm text-slate-400">
              {row.original.occupancy === "OWNER_OCCUPIED" ? "Owner" : "—"}
            </span>
          ),
      },
      {
        id: "serviceFee",
        header: "Service fee",
        cell: ({ row }) => (
          <span className="block max-w-[11rem] truncate text-xs text-slate-600">
            {formatFeeSummary(row.original.feeSettings) ?? (
              <span className="text-slate-400">Not set</span>
            )}
          </span>
        ),
      },
      {
        id: "serviceCharge",
        header: "Service charge",
        cell: ({ row }) => {
          const sc = row.original.serviceCharge;
          return (
            <div className="whitespace-nowrap">
              <div
                className={cn(
                  "text-sm font-semibold tabular-nums",
                  sc.amount == null ? "text-slate-400" : "text-slate-900",
                )}
              >
                {sc.amount == null ? "—" : `${formatMoney(sc.amount)}/mo`}
              </div>
              <div
                className={cn(
                  "text-[11px]",
                  sc.source === "NONE" ? "text-amber-600" : "text-slate-400",
                )}
              >
                {SOURCE_HINT[sc.source]}
              </div>
            </div>
          );
        },
      },
      dataTableActionsColumn<OwnerUnitRow>((row) => (
        <ActionIconGroup>
          <ActionIconBtn
            variant="ghost"
            label="Fee settings (service fee from rent)"
            icon={Settings2}
            onClick={() => setFeeRow(row)}
          />
          <ActionIconBtn
            variant="ghost"
            label="Set service charge"
            icon={Receipt}
            onClick={() => setChargeRow(row)}
          />
          <ActionIconBtn
            variant="ghost"
            label="End ownership"
            icon={UserMinus}
            className="hover:bg-red-50! hover:text-red-600!"
            onClick={() => setEndRow(row)}
          />
        </ActionIconGroup>
      )),
    ],
    [],
  );

  const rows = data?.rows ?? [];
  const totalItems = data?.pagination?.totalItems ?? rows.length;
  const totalPages = data?.pagination?.totalPages ?? 1;
  const filtered = !!search || buildingId !== "_all";

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-100 bg-linear-to-r from-slate-50 to-white p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder="Search unit or building…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="bg-white pl-9"
          />
        </div>
        <div className="sm:w-64">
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
                label: `${b.name} (${b.total})`,
              })),
            ]}
          />
        </div>
      </div>

      {error ? (
        <div className="flex items-center gap-2 px-5 py-8 text-sm text-red-700">
          <AlertTriangle className="h-4 w-4" />
          {(error as Error).message}
        </div>
      ) : isLoading ? (
        <div className="p-6">
          <DataTableSkeleton />
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 ring-1 ring-slate-200">
            <Home className="h-7 w-7 text-slate-400" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">
            {filtered ? "No matching units" : "No units owned yet"}
          </h3>
          <p className="mt-1 max-w-sm text-sm text-slate-500">
            {filtered
              ? "Try a different search or building."
              : `Assign units to ${ownerName} to start tracking them here.`}
          </p>
          {!filtered && (
            <Button
              type="button"
              className="mt-4 bg-slate-900 text-white hover:bg-slate-800"
              onClick={onAssignUnits}
            >
              <UserPlus className="mr-1.5 h-4 w-4" />
              Assign units
            </Button>
          )}
        </div>
      ) : (
        <div className={cn(isFetching && "opacity-70 transition-opacity")}>
          <DataTable
            columns={columns}
            data={rows}
            variant="clean"
            hideToolbar
            hidePagination
            getRowId={(r) => r.ownershipId}
            externalPagination={{ pageIndex: page - 1, pageSize: PAGE_SIZE }}
          />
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
        </div>
      )}

      <FeeSettingsDialog
        open={!!feeRow}
        onOpenChange={(open) => {
          if (!open) setFeeRow(null);
        }}
        unitId={feeRow?.unit.id ?? null}
        unitLabel={feeRow ? unitLabel(feeRow) : undefined}
        initial={feeRow?.feeSettings}
        invalidateKeys={[ownerProfileKey(ownerId) as string[], ["unit-assignments"]]}
      />

      <ServiceChargeDialog
        ownerId={ownerId}
        row={chargeRow}
        onOpenChange={(open) => {
          if (!open) setChargeRow(null);
        }}
      />

      <AlertDialog
        open={!!endRow}
        onOpenChange={(open) => {
          if (!open) setEndRow(null);
        }}
      >
        <AlertDialogContent onClick={stopRowClick}>
          <AlertDialogHeader>
            <AlertDialogTitle>End ownership</AlertDialogTitle>
            <AlertDialogDescription>
              {endRow ? (
                <>
                  <strong>{ownerName}</strong> will stop owning{" "}
                  <strong>{unitLabel(endRow)}</strong> from today. Their
                  Owner Ledger history is kept.
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={endMutation.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              disabled={endMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (endRow) endMutation.mutate(endRow);
              }}
            >
              {endMutation.isPending ? "Ending…" : "End ownership"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
