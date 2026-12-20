"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertTriangle, BookOpen } from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTablePaginationControls } from "@/components/ui/data-table-pagination";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import {
  StackedCell,
  StatusPill,
  dataTableIndexColumn,
} from "@/components/ui/data-table-cells";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { isOwnerLedgerCredit, ownerLedgerTypeLabel } from "@/lib/owner-ledger";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { ownerProfileKey, type OwnerLedgerRow } from "./types";

const PAGE_SIZE = 10;

/** Server-paginated Owner Ledger (newest first). */
export function OwnerLedgerTab({ ownerId }: { ownerId: string }) {
  const [page, setPage] = useState(1);

  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ownerProfileKey(ownerId, "transactions", page),
    queryFn: async () => {
      const res = await apiFetch<{ transactions: OwnerLedgerRow[] }>(
        `/api/v1/admin/owners/${ownerId}/ledger?page=${page}&limit=${PAGE_SIZE}&includeOwnerships=false`,
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load ledger");
      }
      return { rows: res.data.transactions, pagination: res.pagination };
    },
    placeholderData: (prev) => prev,
    staleTime: 15 * 1000,
  });

  const columns = useMemo<ColumnDef<OwnerLedgerRow>[]>(
    () => [
      dataTableIndexColumn<OwnerLedgerRow>(),
      {
        id: "date",
        header: "Date",
        cell: ({ row }) => {
          const d = new Date(row.original.createdAt);
          return (
            <StackedCell
              className="whitespace-nowrap"
              primary={d.toLocaleDateString()}
              secondary={d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            />
          );
        },
      },
      {
        id: "type",
        header: "Type",
        cell: ({ row }) => (
          <StatusPill
            label={ownerLedgerTypeLabel(row.original.type)}
            tone={
              isOwnerLedgerCredit(row.original.type)
                ? "bg-teal-50 text-teal-800 ring-1 ring-teal-600/15"
                : "bg-slate-100 text-slate-700 ring-1 ring-slate-400/15"
            }
          />
        ),
      },
      {
        id: "unit",
        header: "Unit",
        cell: ({ row }) =>
          row.original.unit ? (
            <StackedCell
              primary={row.original.unit.unitNumber}
              secondary={row.original.unit.building?.name}
            />
          ) : (
            <span className="text-sm text-slate-400">—</span>
          ),
      },
      {
        id: "note",
        header: "Note",
        cell: ({ row }) => (
          <span
            className="block max-w-[16rem] truncate text-sm text-slate-500"
            title={row.original.feeName || row.original.note || undefined}
          >
            {row.original.feeName || row.original.note || "—"}
          </span>
        ),
      },
      {
        id: "amount",
        header: () => <span className="block text-right">Amount</span>,
        cell: ({ row }) => {
          const credit = isOwnerLedgerCredit(row.original.type);
          return (
            <span
              className={cn(
                "block whitespace-nowrap text-right font-medium tabular-nums",
                credit ? "text-teal-700" : "text-slate-900",
              )}
            >
              {credit ? "+" : "−"}
              {formatMoney(row.original.amount)}
            </span>
          );
        },
      },
      {
        id: "balance",
        header: () => <span className="block text-right">Balance</span>,
        cell: ({ row }) => (
          <span
            className={cn(
              "block whitespace-nowrap text-right tabular-nums",
              (row.original.runningBalance ?? 0) < 0 ? "text-red-600" : "text-slate-700",
            )}
          >
            {formatMoney(row.original.runningBalance)}
          </span>
        ),
      },
    ],
    [],
  );

  const rows = data?.rows ?? [];
  // A manager's rows carry no running balance: no column then, rather than a false zero.
  const shownColumns = rows.some((r) => r.runningBalance !== undefined)
    ? columns
    : columns.filter((c) => c.id !== "balance");
  const totalItems = data?.pagination?.totalItems ?? rows.length;
  const totalPages = data?.pagination?.totalPages ?? 1;

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 bg-linear-to-r from-slate-50 to-white px-5 py-4">
        <h2 className="text-sm font-semibold text-slate-900">Owner ledger</h2>
        <p className="text-xs text-slate-500">
          Rent income, top-ups, service fees, charges and payouts, newest first.
        </p>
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
        <div className="flex flex-col items-center px-6 py-14 text-center">
          <BookOpen className="mb-3 h-8 w-8 text-slate-300" />
          <p className="text-sm font-medium text-slate-700">No ledger entries yet</p>
        </div>
      ) : (
        <div className={cn(isFetching && "opacity-70 transition-opacity")}>
          <DataTable
            columns={shownColumns}
            data={rows}
            variant="clean"
            hideToolbar
            hidePagination
            getRowId={(r) => r.id}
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
    </div>
  );
}
