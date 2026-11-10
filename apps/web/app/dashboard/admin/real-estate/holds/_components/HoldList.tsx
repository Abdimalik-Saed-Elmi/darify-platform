"use client";

// Follows: app/dashboard/admin/financial/payments/_components/List.tsx and Column.tsx (catalogue row 31, pattern 1): header, count cards,
// one white card with the skeleton, the empty state or the DataTable, a status filter, View as the row action. No hold list exists to follow.

import { useMemo } from "react";
import { ColumnDef, FilterFn } from "@tanstack/react-table";
import { AlertTriangle, Calendar, Eye, ShieldAlert, ShieldCheck, ShieldX } from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { ActionIconBtn, dataTableActionsColumn, dataTableIndexColumn, dataTableSelectColumn, StackedCell, StatusPill } from "@/components/ui/data-table-cells";
import { StatCard } from "@/app/dashboard/admin/financial/_components/StatCard";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";
import { holdHref, useHolds } from "./hold-api";
import { HOLD_STATE_LABEL, HOLD_STATE_TONE, holdState, matchLabel, type HoldRow } from "./hold-types";

const statusFilterFn: FilterFn<HoldRow> = (row, columnId, filterValue) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) return true;
  return row.getValue(columnId) === filterValue[0];
};
const filterOptions: Record<string, { label: string; value: string }[]> = {
  status: [
    { label: "Open", value: "OPEN" },
    { label: "Upheld", value: "UPHELD" },
    { label: "Cleared", value: "CLEARED" },
  ],
};

const columns = (): ColumnDef<HoldRow>[] => [
  dataTableSelectColumn<HoldRow>(),
  dataTableIndexColumn<HoldRow>(),
  {
    id: "unit",
    accessorFn: (h) => h.record?.thisSale.unitNumber ?? "",
    header: "Sale held",
    cell: ({ row }) => (
      <StackedCell
        primary={<span className="font-medium">Unit {row.original.record?.thisSale.unitNumber ?? "—"}</span>}
        secondary={row.original.record?.thisSale.buyer?.name ? `Buyer: ${row.original.record.thisSale.buyer.name}` : undefined}
        className="min-w-[160px]"
      />
    ),
  },
  {
    id: "matched",
    accessorFn: (h) => h.matchKinds.join(" "),
    header: "What matched",
    cell: ({ row }) => (
      <div className="flex flex-wrap gap-1">
        {row.original.matchKinds.map((k) => (
          <span key={k} className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
            {matchLabel(k)}
          </span>
        ))}
      </div>
    ),
  },
  {
    id: "status",
    accessorFn: (h) => holdState(h),
    header: "Status",
    filterFn: statusFilterFn,
    cell: ({ row }) => {
      const s = holdState(row.original);
      return <StatusPill label={HOLD_STATE_LABEL[s]} tone={HOLD_STATE_TONE[s]} />;
    },
  },
  {
    accessorKey: "raisedAt",
    header: "Raised",
    cell: ({ row }) => (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-slate-600">
        <Calendar className="h-3.5 w-3.5 text-slate-400" />
        {formatOwnerInvoiceDate(row.original.raisedAt)}
      </span>
    ),
  },
  dataTableActionsColumn<HoldRow>((hold) => (
    <div className="flex items-center justify-end gap-1.5" data-no-row-click>
      <ActionIconBtn href={holdHref.one(hold.id)} label="View hold" icon={Eye} className="bg-sky-500 hover:bg-sky-600" />
    </div>
  )),
];

export function HoldList() {
  const { data: rows = [], isLoading, error } = useHolds();
  const cols = useMemo(() => columns(), []);
  const count = (s: string) => rows.filter((r) => holdState(r) === s).length;

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Error loading holds: {error instanceof Error ? error.message : "Failed"}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">Double-sale holds</h1>
        <p className="mt-1 max-w-xl text-sm text-slate-500">
          A sale that matched another sale or title is held here until the parties are heard. Open a hold to see what it matched and why.
        </p>
      </div>

      {!isLoading && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Open" value={count("OPEN")} sub="Waiting for a decision" icon={ShieldAlert} tone={count("OPEN") ? "pending" : "default"} />
          <StatCard label="Upheld" value={count("UPHELD")} sub="Blocked for good" icon={ShieldX} tone={count("UPHELD") ? "overdue" : "default"} />
          <StatCard label="Cleared" value={count("CLEARED")} sub="Not a double sale" icon={ShieldCheck} tone="default" />
        </div>
      )}

      <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
        {isLoading ? (
          <div className="p-6">
            <DataTableSkeleton />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
            <div className="mb-4 flex size-16 items-center justify-center rounded-xl bg-muted">
              <AlertTriangle className="size-8 text-muted-foreground" />
            </div>
            <h2 className="text-base font-semibold">No holds yet</h2>
            <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">A hold appears here when a closing is refused as a possible double sale.</p>
          </div>
        ) : (
          <DataTable
            columns={cols}
            data={rows}
            searchColumn="unit"
            searchPlaceholder="Search unit..."
            filterColumn="status"
            filterOptions={filterOptions}
            filterTitle="Status"
            variant="clean"
            getRowHref={(row) => holdHref.one(row.id)}
          />
        )}
      </div>
    </div>
  );
}
