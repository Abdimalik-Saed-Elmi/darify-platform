"use client";

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import { Eye, Layers } from "lucide-react";

import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  StackedCell,
  StatusPill,
} from "@/components/ui/data-table-cells";
import {
  floorDetailPath,
  floorLabel,
  floorSearchText,
  matchesFloorSearch,
} from "./floor-utils";
import type { FloorRow } from "./floor-utils";
import { usePortal } from "@/lib/portal";

function countTone(count: number, activeTone: string): string {
  return count > 0 ? activeTone : "bg-slate-100 text-slate-400 ring-1 ring-slate-200/80";
}

export const buildingFilterFn: FilterFn<FloorRow> = (row, _columnId, filterValue) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) {
    return true;
  }
  return row.original.building?.id === filterValue[0];
};

export const floorSearchFilterFn: FilterFn<FloorRow> = (row, _columnId, filterValue) =>
  matchesFloorSearch(row.original, filterValue);

function FloorViewLink({ floor }: { floor: FloorRow }) {
  const { basePath } = usePortal();
  if (!floor.building) return null;
  return (
    <ActionIconBtn
      href={floorDetailPath(floor.building.id, floor.floorNumber, basePath)}
      label="View apartments on this floor"
      icon={Eye}
      className="bg-sky-500 hover:bg-sky-600"
    />
  );
}

export const floorColumns: ColumnDef<FloorRow>[] = [
  dataTableIndexColumn<FloorRow>(),
  {
    id: "search",
    accessorFn: floorSearchText,
    filterFn: floorSearchFilterFn,
    header: "",
    meta: { searchOnly: true },
  },
  {
    id: "building",
    accessorFn: (row) => row.building?.name ?? "",
    filterFn: buildingFilterFn,
    header: "Floor",
    cell: ({ row }) => {
      const floor = row.original;
      return (
        <div className="flex min-w-[160px] items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
            <Layers className="h-4 w-4 text-slate-500" />
          </div>
          <StackedCell
            primary={floorLabel(floor.floorNumber)}
            secondary={`${floor.building ? `${floor.building.name} · ` : ""}${floor.unitCount} ${
              floor.unitCount === 1 ? "apartment" : "apartments"
            }`}
            className="max-w-[220px]"
          />
        </div>
      );
    },
  },
  {
    id: "statusSummary",
    header: "Occupancy",
    cell: ({ row }) => {
      const { availableCount, occupiedCount, ownerOccupiedCount } = row.original;
      return (
        <div className="flex flex-wrap gap-1.5">
          <StatusPill
            label={`${availableCount} vacant`}
            tone={countTone(
              availableCount,
              "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15",
            )}
          />
          <StatusPill
            label={`${occupiedCount} occupied`}
            tone={countTone(
              occupiedCount,
              "bg-blue-100 text-blue-700 ring-1 ring-blue-600/15",
            )}
          />
          {ownerOccupiedCount > 0 && (
            <StatusPill
              label={`${ownerOccupiedCount} owner-occupied`}
              tone="bg-violet-100 text-violet-800 ring-1 ring-violet-600/15"
            />
          )}
        </div>
      );
    },
  },
  dataTableActionsColumn<FloorRow>((floor) => (
    <FloorViewLink floor={floor} />
  )),
];
