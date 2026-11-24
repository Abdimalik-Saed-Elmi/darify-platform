"use client";

// Follows: app/dashboard/admin/financial/payments/_components/List.tsx and Column.tsx (the register of one document type),
// with the secondary badge of financial/_components/InvoiceStatusDisplay.tsx:38-50 for the reopened mark. Catalogue row 18.
// Every levy of the association; a levy reopened by a cancelled payment carries "Reopened {date}" and the reasons under it,
// and stays marked after it is paid again (the API keeps the mark), so nobody "fixes" a true statement by hand.

import Link from "@/lib/portal-link";
import { useMemo } from "react";
import { ColumnDef, FilterFn } from "@tanstack/react-table";
import { AlertTriangle, Calendar, FileText, Receipt, User } from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { dataTableIndexColumn, EntityContextCell, StackedCell } from "@/components/ui/data-table-cells";
import { StatCard } from "@/app/dashboard/admin/financial/_components/StatCard";
import { formatOwnerInvoiceDate, formatOwnerInvoicePeriod } from "@/lib/owner-invoices";
import { ReopenedBadge, ReopeningLines } from "./ReopenedBadge";
import { levyHref, ownerNameMap, useAssociation, useLevies } from "./levy-api";
import { moneyMinor, type LevyRow } from "./levy-types";

const reopenedFilterFn: FilterFn<LevyRow> = (row, columnId, filterValue) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) return true;
  return String(row.getValue(columnId)) === filterValue[0];
};

const filterOptions: Record<string, { label: string; value: string }[]> = {
  reopened: [
    { label: "Reopened", value: "true" },
    { label: "Never reopened", value: "false" },
  ],
};

export function LevyRegister({ associationId }: { associationId: string }) {
  const association = useAssociation(associationId);
  const { data: rows = [], isLoading, error } = useLevies(associationId);

  const owners = useMemo(() => ownerNameMap(association.data), [association.data]);
  const units = useMemo(() => new Map((association.data?.units ?? []).map((u) => [u.unitId, u.unitNumber])), [association.data]);

  const columns = useMemo<ColumnDef<LevyRow>[]>(
    () => [
      dataTableIndexColumn<LevyRow>(),
      {
        accessorKey: "levyNumber",
        header: "Levy",
        cell: ({ row }) => (
          <div className="min-w-[160px]">
            <StackedCell
              primary={
                <span className="inline-flex items-center gap-1.5 font-mono text-xs">
                  <Receipt className="h-3.5 w-3.5 text-slate-400" />
                  {row.original.levyNumber}
                </span>
              }
              secondary={formatOwnerInvoicePeriod(row.original.periodStart, row.original.periodEnd)}
            />
            {row.original.reopened && (
              <div className="mt-1">
                <ReopenedBadge reopened={row.original.reopened} reopenedOn={row.original.reopenedOn} />
                <ReopeningLines reopenings={row.original.reopenings} />
              </div>
            )}
          </div>
        ),
      },
      {
        id: "ownerUnit",
        accessorFn: (row) => owners.get(row.personId) ?? "",
        header: "Owner & unit",
        cell: ({ row }) => {
          const unit = units.get(row.original.unitId);
          return <EntityContextCell icon={User} title={owners.get(row.original.personId) || "—"} subtitle={unit ? `Unit ${unit}` : null} />;
        },
      },
      {
        accessorKey: "amountMinor",
        header: "Levied",
        cell: ({ row }) => (
          <span className="text-sm font-semibold tabular-nums text-slate-900">{moneyMinor(row.original.amountMinor)}</span>
        ),
      },
      {
        accessorKey: "dueDate",
        header: "Due",
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-slate-600">
            <Calendar className="h-3.5 w-3.5 text-slate-400" />
            {formatOwnerInvoiceDate(row.original.dueDate)}
          </span>
        ),
      },
      {
        id: "reopened",
        accessorFn: (row) => row.reopened,
        header: "Marked",
        filterFn: reopenedFilterFn,
        cell: ({ row }) =>
          row.original.reopened ? (
            <ReopenedBadge reopened reopenedOn={row.original.reopenedOn} />
          ) : (
            <span className="text-sm text-slate-400">—</span>
          ),
      },
    ],
    [owners, units],
  );

  const reopenedCount = rows.filter((r) => r.reopened).length;

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-12 text-center">
        <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-destructive/10">
          <AlertTriangle className="size-6 text-destructive" />
        </div>
        <h3 className="text-sm font-semibold">Error loading levies</h3>
        <p className="mt-1 text-sm text-muted-foreground">{(error as Error).message}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <nav className="text-sm text-slate-500">
        <Link href="/dashboard/admin/associations" className="transition-colors hover:text-slate-900">
          Associations
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <Link href={levyHref.association(associationId)} className="transition-colors hover:text-slate-900">
          {association.data?.name ?? "Association"}
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="font-medium text-slate-900">Levies</span>
      </nav>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Levies</h1>
          <p className="max-w-xl text-sm text-muted-foreground">
            Every levy issued{association.data ? ` by ${association.data.name}` : ""}. A levy reopened by a cancelled payment is marked, with the date.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={levyHref.payments(associationId)}>Payments</Link>
          </Button>
        </div>
      </div>

      {!isLoading && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Levies" value={rows.length} sub="Issued" icon={FileText} tone="default" />
          <StatCard
            label="Reopened"
            value={reopenedCount}
            sub={reopenedCount > 0 ? "Reopened by a cancelled payment" : "None"}
            icon={AlertTriangle}
            tone={reopenedCount > 0 ? "pending" : "default"}
          />
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        {isLoading ? (
          <div className="p-4">
            <DataTableSkeleton />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <FileText className="h-6 w-6 text-slate-400" />
            </div>
            <h2 className="text-sm font-medium text-slate-900">No levies yet</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">Levies appear here once a levy run has been issued.</p>
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={rows}
            searchColumn="levyNumber"
            searchPlaceholder="Search levy number..."
            filterColumn="reopened"
            filterOptions={filterOptions}
            filterTitle="Marked"
            variant="clean"
          />
        )}
      </div>
    </div>
  );
}
