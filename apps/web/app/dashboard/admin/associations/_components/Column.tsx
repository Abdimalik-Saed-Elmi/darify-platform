"use client";

// Follows: app/dashboard/admin/buildings/_components/Column.tsx (catalogue row 1)
// No Delete action: the association module has no DELETE route (pattern 10, four verbs).

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import { Eye, Layers, Users } from "lucide-react";
import {
  ActionIconBtn,
  ACTIVE_STATUS_TONE,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
  fillColMeta,
  StackedCell,
  StatusPill,
  shrinkColMeta,
} from "@/components/ui/data-table-cells";
import { APPORTIONMENT_LABELS, FULL_QUOTA, quotaPercent, type AssociationRow } from "./types";

export const AMBER_STATUS_TONE = "bg-amber-100 text-amber-800 ring-1 ring-amber-600/15";

export const apportionmentFilterFn: FilterFn<AssociationRow> = (row, columnId, filterValue) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) return true;
  return row.getValue(columnId) === filterValue[0];
};

export const filterOptions: Record<string, { label: string; value: string }[]> = {
  periodApportionment: [
    { label: APPORTIONMENT_LABELS.WHOLE_PERIOD, value: "WHOLE_PERIOD" },
    { label: APPORTIONMENT_LABELS.PRO_RATA, value: "PRO_RATA" },
  ],
};

function AssociationAvatar({ name }: { name: string }) {
  const initials = name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
      <span className="text-[10px] font-bold text-slate-500">{initials}</span>
    </div>
  );
}

export const columns: ColumnDef<AssociationRow>[] = [
  dataTableSelectColumn<AssociationRow>(),
  dataTableIndexColumn<AssociationRow>(),
  {
    accessorKey: "name",
    header: "Association",
    meta: fillColMeta,
    cell: ({ row }) => {
      const a = row.original;
      return (
        <div className="flex min-w-0 w-full items-center gap-3">
          <AssociationAvatar name={a.name} />
          <StackedCell primary={a.name} secondary={APPORTIONMENT_LABELS[a.periodApportionment]} />
        </div>
      );
    },
  },
  {
    id: "units",
    accessorKey: "unitCount",
    header: "Units",
    meta: shrinkColMeta,
    cell: ({ row }) => (
      <StackedCell
        primary={
          <span className="inline-flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-slate-400" />
            {row.original.unitCount} units
          </span>
        }
        secondary={
          <span className="inline-flex items-center gap-1.5">
            <Users className="h-3 w-3" />
            Quotas {quotaPercent(row.original.quotaSum)}
          </span>
        }
      />
    ),
  },
  {
    id: "periodApportionment",
    accessorKey: "periodApportionment",
    header: "Apportionment",
    filterFn: apportionmentFilterFn,
    meta: shrinkColMeta,
    cell: ({ row }) => <span className="text-sm text-slate-700">{APPORTIONMENT_LABELS[row.original.periodApportionment]}</span>,
  },
  {
    id: "quotaSum",
    accessorKey: "quotaSum",
    header: "Quota total",
    meta: shrinkColMeta,
    cell: ({ row }) => {
      const complete = row.original.quotaSum === FULL_QUOTA;
      return (
        <StatusPill
          label={complete ? `${quotaPercent(row.original.quotaSum)} complete` : quotaPercent(row.original.quotaSum)}
          tone={complete ? ACTIVE_STATUS_TONE : AMBER_STATUS_TONE}
        />
      );
    },
  },
  dataTableActionsColumn<AssociationRow>((association) => (
    <div className="flex items-center justify-end gap-1.5" data-no-row-click>
      <ActionIconBtn
        href={`/dashboard/admin/associations/${association.id}`}
        label="View association"
        icon={Eye}
        className="bg-sky-500 hover:bg-sky-600"
      />
    </div>
  )),
];
