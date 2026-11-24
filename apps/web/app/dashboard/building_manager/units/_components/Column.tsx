"use client";

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import { Eye, Layers } from "lucide-react";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
  dataTableUpdatedAtColumn,
  fillColMeta,
  NaCell,
  numericColMeta,
  StackedCell,
  StatusPill,
  shrinkColMeta,
} from "@/components/ui/data-table-cells";
import type { UnitRow } from "./types";
import { formatUnitType, formatCurrency } from "./types";
import {
  OCCUPANCY_BADGE_CLASSES,
  OCCUPANCY_LABELS,
  unitOccupancy,
  type Occupancy,
} from "@/lib/occupancy";
import { floorDetailPath } from "./floor-utils";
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
  if (unit.sizeSqm != null) return `${unit.sizeSqm} m²`;
  if (unit.sizeSqft != null) return `${unit.sizeSqft} m²`;
  return null;
}

function UnitActions({ unit }: { unit: UnitRow }) {
  return (
    <div className="flex items-center justify-end gap-1.5" data-no-row-click>
      <ActionIconBtn
        href={floorDetailPath(unit.building.id, unit.floorNumber)}
        label="View floor"
        icon={Eye}
        className="bg-sky-500 hover:bg-sky-600"
      />
    </div>
  );
}

export const columns: ColumnDef<UnitRow>[] = [
  dataTableSelectColumn<UnitRow>(),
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
            secondary={`${unit.building.name} · Floor ${unit.floorNumber}`}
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
