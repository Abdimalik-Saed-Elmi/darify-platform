"use client";

import { ColumnDef } from "@tanstack/react-table";
import { Edit, Tag, Trash2 } from "lucide-react";

import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableUpdatedAtColumn,
  StatusPill,
} from "@/components/ui/data-table-cells";
import { formatMoney } from "@/lib/money";
import { formatUnitTypeLayout, type UnitTypeRow } from "./types";

type ColumnHandlers = {
  onEdit: (row: UnitTypeRow) => void;
  onAssign: (row: UnitTypeRow) => void;
  onDelete: (row: UnitTypeRow) => void;
};

export function buildUnitTypeColumns({
  onEdit,
  onAssign,
  onDelete,
}: ColumnHandlers): ColumnDef<UnitTypeRow>[] {
  return [
    dataTableIndexColumn<UnitTypeRow>(),
    {
      accessorKey: "name",
      header: "Name",
      cell: ({ row }) => (
        <span className="font-semibold text-slate-900">{row.original.name}</span>
      ),
    },
    {
      id: "layout",
      header: "Layout",
      cell: ({ row }) => (
        <span className="text-sm text-slate-600">
          {formatUnitTypeLayout(row.original)}
        </span>
      ),
    },
    {
      accessorKey: "unitSizeSm",
      header: "Size (m²)",
      cell: ({ row }) =>
        row.original.unitSizeSm != null ? (
          <span className="tabular-nums text-slate-800">
            {row.original.unitSizeSm}
          </span>
        ) : (
          <span className="text-slate-400">—</span>
        ),
    },
    {
      accessorKey: "serviceChargeRate",
      header: "Service charge / mo",
      cell: ({ row }) =>
        row.original.serviceChargeRate != null ? (
          <span className="tabular-nums text-slate-800">
            {formatMoney(row.original.serviceChargeRate)}
          </span>
        ) : (
          <span className="text-slate-400">No rate</span>
        ),
    },
    {
      accessorKey: "isActive",
      header: "Status",
      cell: ({ row }) => (
        <StatusPill
          label={row.original.isActive ? "Active" : "Inactive"}
          tone={
            row.original.isActive
              ? "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15"
              : "bg-slate-100 text-slate-500 ring-1 ring-slate-200"
          }
        />
      ),
    },
    dataTableUpdatedAtColumn<UnitTypeRow>(),
    dataTableActionsColumn<UnitTypeRow>((unitType) => (
      <div className="flex items-center justify-end gap-1.5" data-no-row-click>
        <ActionIconBtn
          label="Assign to units"
          icon={Tag}
          className="bg-slate-700 hover:bg-slate-800"
          onClick={() => onAssign(unitType)}
        />
        <ActionIconBtn
          label="Edit unit type"
          icon={Edit}
          className="bg-orange-500 hover:bg-orange-600"
          onClick={() => onEdit(unitType)}
        />
        <ActionIconBtn
          label="Delete unit type"
          icon={Trash2}
          className="bg-red-500 hover:bg-red-600"
          onClick={() => onDelete(unitType)}
        />
      </div>
    )),
  ];
}
