"use client";

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import {
  AlertTriangle,
  Edit,
  Eye,
  Layers,
  MapPin,
  Trash2,
  Users,
} from "lucide-react";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import {
  ActionIconBtn,
  ACTIVE_STATUS_TONE,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
  dataTableUpdatedAtColumn,
  fillColMeta,
  INACTIVE_STATUS_TONE,
  NaCell,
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
import { invalidateBuildingRelatedCaches } from "@/lib/admin-query-invalidation";
import type { Building } from "./types";
import { BUILDING_KIND_LABELS } from "./types";

export const booleanFilterFn: FilterFn<Building> = (row, columnId, filterValue) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) {
    return true;
  }
  const value = row.getValue(columnId);
  const boolValue = value === true || value === "true";
  const boolFilter = filterValue[0] === "true" || filterValue[0] === true;
  return boolValue === boolFilter;
};

export const filterOptions: Record<string, { label: string; value: string }[]> = {
  isActive: [
    { label: "Active", value: "true" },
    { label: "Inactive", value: "false" },
  ],
};

function BuildingAvatar({ building }: { building: Building }) {
  const initials = building.name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
      {building.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={building.imageUrl}
          alt={building.name}
          className="h-full w-full object-cover"
        />
      ) : (
        <span className="text-[10px] font-bold text-slate-500">{initials}</span>
      )}
    </div>
  );
}

function BuildingActions({ building }: { building: Building }) {
  const queryClient = useQueryClient();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const response = await apiFetch(`/api/v1/admin/buildings/${building.id}`, {
        method: "DELETE",
      });
      if (!response.success) {
        throw new Error(formatApiError(response.error) || "Failed to delete building");
      }
      return response;
    },
    onSuccess: async () => {
      adminToast({
        title: "Building deleted",
        description: `${building.name} has been removed.`,
      });
      await invalidateBuildingRelatedCaches(queryClient);
      setShowDeleteDialog(false);
    },
    onError: (error: Error) => {
      adminToast({
        title: "Cannot delete",
        description: error.message || "Failed to delete building",
        variant: "destructive",
      });
    },
  });

  return (
    <>
      <div className="flex items-center justify-end gap-1.5" data-no-row-click>
        <ActionIconBtn
          href={`/dashboard/admin/buildings/${building.id}`}
          label="View building"
          icon={Eye}
          className="bg-sky-500 hover:bg-sky-600"
        />
        <ActionIconBtn
          href={`/dashboard/admin/buildings/${building.id}/edit`}
          label="Edit building"
          icon={Edit}
          className="bg-orange-500 hover:bg-orange-600"
        />
        <ActionIconBtn
          label="Delete building"
          icon={Trash2}
          className="bg-red-500 hover:bg-red-600"
          onClick={() => setShowDeleteDialog(true)}
        />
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
                  Are you sure you want to delete{" "}
                  <strong>&apos;{building.name}&apos;</strong>? Remove users, units,
                  and related records first.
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
              {deleteMutation.isPending ? "Deleting…" : "Delete building"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export const columns: ColumnDef<Building>[] = [
  dataTableSelectColumn<Building>(),
  dataTableIndexColumn<Building>(),
  {
    accessorKey: "name",
    header: "Building",
    meta: fillColMeta,
    cell: ({ row }) => {
      const b = row.original;
      const kind =
        BUILDING_KIND_LABELS[b.buildingKind ?? "MIXED_USE"] ??
        b.buildingKind ??
        null;
      return (
        <div className="flex min-w-0 w-full items-center gap-3">
          <BuildingAvatar building={b} />
          <StackedCell
            primary={b.name}
            secondary={b.code ? b.code.toUpperCase() : null}
            tertiary={kind}
          />
        </div>
      );
    },
  },
  {
    id: "location",
    header: "Location",
    meta: shrinkColMeta,
    cell: ({ row }) => {
      const b = row.original;
      const locationLine =
        [b.city, b.country].filter(Boolean).join(", ") || b.location;
      return locationLine ? (
        <span className="inline-flex items-center gap-1.5 text-sm text-slate-700">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span>{locationLine}</span>
        </span>
      ) : (
        <NaCell />
      );
    },
  },
  {
    id: "portfolio",
    accessorKey: "metrics.totalUnits",
    header: "Units / Team",
    meta: shrinkColMeta,
    cell: ({ row }) => (
      <StackedCell
        primary={
          <span className="inline-flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-slate-400" />
            {row.original.metrics?.totalUnits ?? 0} units
          </span>
        }
        secondary={
          <span className="inline-flex items-center gap-1.5">
            <Users className="h-3 w-3" />
            {row.original.metrics?.totalUsers ?? 0} team
          </span>
        }
      />
    ),
  },
  {
    accessorKey: "isActive",
    header: "Status",
    filterFn: booleanFilterFn,
    meta: shrinkColMeta,
    cell: ({ row }) => {
      const isActive = row.original.isActive;
      return (
        <StatusPill
          label={isActive ? "Active" : "Inactive"}
          tone={isActive ? ACTIVE_STATUS_TONE : INACTIVE_STATUS_TONE}
        />
      );
    },
  },
  dataTableUpdatedAtColumn<Building>(),
  dataTableActionsColumn<Building>((building) => (
    <BuildingActions building={building} />
  )),
];
