"use client";

// Follows: app/dashboard/admin/units/_components/List.tsx (catalogue row 27, pattern 1: header, one white card holding the skeleton,
// the empty state or the DataTable) with columns after units/_components/Column.tsx. There is no endpoint that lists title chains,
// so the register lists the Company's units (the same read the Apartments list makes) and each row opens that unit's chain.

import Link from "@/lib/portal-link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ColumnDef } from "@tanstack/react-table";
import { Eye, ScrollText } from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { ActionIconBtn, dataTableActionsColumn, dataTableIndexColumn, dataTableSelectColumn, StackedCell } from "@/components/ui/data-table-cells";
import { fetchAllUnits } from "@/app/dashboard/admin/units/_components/floor-utils";
import type { UnitRow } from "@/app/dashboard/admin/units/_components/types";
import { titleHref } from "./title-api";
import { titleKeys } from "./title-types";

const columns = (): ColumnDef<UnitRow>[] => [
  dataTableSelectColumn<UnitRow>(),
  dataTableIndexColumn<UnitRow>(),
  {
    accessorKey: "unitNumber",
    header: "Unit",
    cell: ({ row }) => (
      <StackedCell
        primary={
          <span className="inline-flex items-center gap-1.5 font-medium">
            <ScrollText className="h-3.5 w-3.5 text-slate-400" />
            {row.original.unitNumber}
          </span>
        }
        secondary={row.original.building?.name ?? "Plot (no building)"}
      />
    ),
  },
  {
    accessorKey: "unitType",
    header: "Type",
    cell: ({ row }) => <span className="text-sm text-slate-700">{row.original.unitType ?? "—"}</span>,
  },
  dataTableActionsColumn<UnitRow>((unit) => (
    <div className="flex items-center justify-end gap-1.5" data-no-row-click>
      <ActionIconBtn href={titleHref.unit(unit.id)} label="View title evidence" icon={Eye} className="bg-sky-500 hover:bg-sky-600" />
    </div>
  )),
];

export function TitleUnitList() {
  const { data: units = [], isLoading, error } = useQuery({ queryKey: titleKeys.units, queryFn: fetchAllUnits, staleTime: 30 * 1000 });
  const cols = useMemo(() => columns(), []);

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Error loading titles: {error instanceof Error ? error.message : "Failed"}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Titles</h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            The evidence behind each plot: owners in sequence, witnesses, approvals, tax receipts and coordinates. Pick a unit to see its chain and what is missing.
          </p>
        </div>
        <Link
          href="/dashboard/admin/real-estate/holds"
          className="inline-flex shrink-0 items-center rounded-md border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Double-sale holds
        </Link>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
        {isLoading ? (
          <div className="p-6">
            <DataTableSkeleton />
          </div>
        ) : units.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <ScrollText className="h-6 w-6 text-slate-400" />
            </div>
            <h2 className="text-sm font-medium text-slate-900">No units yet</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">Title evidence belongs to a unit. Add a unit first.</p>
          </div>
        ) : (
          <DataTable
            columns={cols}
            data={units}
            searchColumn="unitNumber"
            searchPlaceholder="Search unit..."
            variant="clean"
            emptyMessage="No units match this search."
            getRowHref={(row) => titleHref.unit(row.id)}
          />
        )}
      </div>
    </div>
  );
}
