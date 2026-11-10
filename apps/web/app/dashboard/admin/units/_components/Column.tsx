"use client";

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import {
  AlertTriangle,
  Edit,
  Eye,
  Layers,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableUpdatedAtColumn,
  fillColMeta,
  NaCell,
  numericColMeta,
  StackedCell,
  StatusPill,
  shrinkColMeta,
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
import { adminToast } from "@/lib/admin-toast";
import { invalidateUnitRelatedCaches } from "@/lib/admin-query-invalidation";
import type { UnitRow } from "./types";
import {
  OCCUPANCY_BADGE_CLASSES,
  OCCUPANCY_LABELS,
  unitOccupancy,
  type Occupancy,
} from "@/lib/occupancy";
import {
  formatAreaM2,
  formatCurrency,
  formatUnitType,
} from "./types";
import { CurrencyIcon } from "@/components/ui/currency-icon";

export const statusFilterFn: FilterFn<UnitRow> = (row, columnId, filterValue) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) {
    return true;
  }
  return row.getValue(columnId) === filterValue[0];
};

export const unitTypeCatalogFilterFn: FilterFn<UnitRow> = (
  row,
  _columnId,
  filterValue,
) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) {
    return true;
  }
  const selected = filterValue[0];
  const catalogId = row.original.unitTypeId ?? row.original.unitTypeCatalog?.id;
  if (selected === "__none__") return !catalogId;
  return catalogId === selected;
};

/** Occupancy filter — derived from the Unit's active Lease. */
export const filterOptions: Record<string, { label: string; value: string }[]> = {
  status: (Object.keys(OCCUPANCY_LABELS) as Occupancy[]).map((o) => ({
    label: OCCUPANCY_LABELS[o],
    value: o,
  })),
};

function unitSizeLabel(unit: UnitRow): string | null {
  return formatAreaM2(unit);
}

function UnitActions({ unit }: { unit: UnitRow }) {
  const queryClient = useQueryClient();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const response = await apiFetch(
        `/api/v1/admin/buildings/${unit.building.id}/units/${unit.id}`,
        { method: "DELETE" },
      );
      if (!response.success) {
        throw new Error(formatApiError(response.error) || "Failed to delete unit");
      }
      return response;
    },
    onSuccess: async () => {
      adminToast({
        title: "Unit removed",
        description: `${unit.unitNumber} has been deleted.`,
      });
      await invalidateUnitRelatedCaches(queryClient);
      setShowDeleteDialog(false);
    },
    onError: (error: Error) => {
      adminToast({
        title: "Cannot delete",
        description: error.message || "Failed to delete unit",
        variant: "destructive",
      });
    },
  });

  return (
    <>
      <div className="flex items-center justify-end gap-1.5" data-no-row-click>
        <ActionIconBtn
          href={`/dashboard/admin/units/${unit.id}`}
          label="View apartment"
          icon={Eye}
          className="bg-sky-500 hover:bg-sky-600"
        />
        <ActionIconBtn
          href={`/dashboard/admin/units/${unit.id}/edit`}
          label="Edit apartment"
          icon={Edit}
          className="bg-orange-500 hover:bg-orange-600"
        />
        {unit.building ? (
          <ActionIconBtn
            label="Delete apartment"
            icon={Trash2}
            className="bg-red-500 hover:bg-red-600"
            onClick={() => setShowDeleteDialog(true)}
          />
        ) : null}
      </div>

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-600" />
              Confirm Deletion
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-slate-600">
                <p className="font-medium text-slate-900">
                  This action cannot be undone.
                </p>
                <p>
                  Delete unit <strong>{unit.unitNumber}</strong>
                  {unit.building ? (
                    <>
                      {" "}
                      in <strong>{unit.building.name}</strong>
                    </>
                  ) : null}
                  ? Linked records may block deletion until removed.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
              className="bg-red-600 hover:bg-red-700"
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete unit"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export const columns: ColumnDef<UnitRow>[] = [
  dataTableIndexColumn<UnitRow>(),
  {
    accessorKey: "unitNumber",
    header: "Unit",
    meta: fillColMeta,
    cell: ({ row }) => {
      const unit = row.original;
      return (
        <div className="flex min-w-0 w-full items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-slate-50">
            {unit.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={unit.imageUrl}
                alt={unit.unitNumber}
                className="h-full w-full object-cover"
              />
            ) : (
              <Layers className="h-4 w-4 text-slate-400" />
            )}
          </div>
          <StackedCell
            primary={unit.unitNumber}
            secondary={`${unit.building ? `${unit.building.name} · ` : ""}Floor ${unit.floorNumber}`}
          />
        </div>
      );
    },
  },
  {
    id: "details",
    accessorKey: "unitType",
    header: "Unit type / Size",
    filterFn: unitTypeCatalogFilterFn,
    meta: shrinkColMeta,
    cell: ({ row }) => {
      const size = unitSizeLabel(row.original);
      const catalogName = row.original.unitTypeCatalog?.name;
      return (
        <StackedCell
          primary={catalogName || formatUnitType(row.original.unitType)}
          secondary={size}
        />
      );
    },
  },
  {
    accessorKey: "monthlyRent",
    header: "Rent",
    meta: numericColMeta,
    cell: ({ row }) => {
      const rent = row.original.monthlyRent;
      return rent != null ? (
        <span className="inline-flex items-center justify-end gap-1.5 text-sm font-semibold tabular-nums text-slate-900">
          <CurrencyIcon className="h-3.5 w-3.5 text-slate-400" />
          {formatCurrency(rent).replace(/^\$/, "")}
        </span>
      ) : (
        <NaCell />
      );
    },
  },
  {
    id: "status",
    accessorFn: (unit) => unitOccupancy(unit),
    header: "Occupancy",
    filterFn: statusFilterFn,
    meta: shrinkColMeta,
    cell: ({ row }) => {
      const occupancy = unitOccupancy(row.original);
      return (
        <StatusPill
          label={OCCUPANCY_LABELS[occupancy]}
          tone={OCCUPANCY_BADGE_CLASSES[occupancy]}
        />
      );
    },
  },
  dataTableUpdatedAtColumn<UnitRow>(),
  dataTableActionsColumn<UnitRow>((unit) => <UnitActions unit={unit} />),
];
