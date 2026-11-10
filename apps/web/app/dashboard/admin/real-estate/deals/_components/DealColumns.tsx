"use client";

// Follows: app/dashboard/admin/leases/_components/Column.tsx (catalogue row 22): select, index, identity column, shrink columns,
// status pill, Updated, Actions (a sky View button). No Delete action: a deal leaves by a state change (pattern 10, four verbs).

import { Eye, Home, User } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
  dataTableUpdatedAtColumn,
  fillColMeta,
  numericColMeta,
  shrinkColMeta,
} from "@/components/ui/data-table-cells";
import { cn } from "@/lib/utils";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";
import { dealHref, dealStatus, moneyMinor, type DealRow } from "./deal-types";

export type DealListRow = DealRow & { buyerName: string; unitText: string };

function DealIdentityCell({ row }: { row: DealListRow }) {
  return (
    <div className="min-w-0 w-full">
      <div className="flex min-w-0 items-center gap-1.5">
        <User className="h-3.5 w-3.5 shrink-0 text-teal-700/75" strokeWidth={2} />
        <div className="truncate text-sm font-medium leading-tight text-slate-900">
          {row.buyerName || <span className="font-normal italic text-slate-400">Buyer name not available</span>}
        </div>
      </div>
      <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
        <Home className="h-3.5 w-3.5 shrink-0 text-teal-600/60" strokeWidth={2} />
        <div className="truncate text-xs leading-tight text-slate-500">{row.unitText || "—"}</div>
      </div>
    </div>
  );
}

export function buildDealColumns(): ColumnDef<DealListRow>[] {
  return [
    dataTableSelectColumn<DealListRow>(),
    dataTableIndexColumn<DealListRow>(),
    {
      id: "deal",
      accessorFn: (row) => `${row.buyerName} ${row.unitText}`,
      header: "Buyer & unit",
      meta: fillColMeta,
      cell: ({ row }) => <DealIdentityCell row={row.original} />,
    },
    {
      id: "price",
      header: "Price",
      accessorFn: (row) => row.agreedPriceMinor ?? row.offerPriceMinor,
      meta: numericColMeta,
      cell: ({ row }) => (
        <span className="block text-right text-sm font-medium tabular-nums tracking-tight text-slate-900">
          {moneyMinor(row.original.agreedPriceMinor ?? row.original.offerPriceMinor)}
          <span className="block text-[11px] font-normal text-slate-400">{row.original.agreedPriceMinor != null ? "agreed" : "offered"}</span>
        </span>
      ),
    },
    {
      id: "deposit",
      header: "Deposit",
      accessorFn: (row) => row.depositMinor,
      meta: numericColMeta,
      cell: ({ row }) => (
        <span className="block text-right text-sm tabular-nums text-slate-700">
          {row.original.depositMinor > 0 ? moneyMinor(row.original.depositMinor) : <span className="text-slate-400">—</span>}
          {row.original.depositOutcome ? (
            <span className="block text-[11px] text-slate-400">{row.original.depositOutcome.replace(/_/g, " ").toLowerCase()}</span>
          ) : null}
        </span>
      ),
    },
    {
      id: "since",
      header: "Since",
      accessorFn: (row) => row.stateChangedAt,
      meta: shrinkColMeta,
      cell: ({ row }) => <span className="text-xs tabular-nums text-slate-600">{formatOwnerInvoiceDate(row.original.stateChangedAt)}</span>,
    },
    {
      id: "status",
      accessorFn: (row) => row.state,
      header: "Status",
      meta: shrinkColMeta,
      cell: ({ row }) => {
        const s = dealStatus(row.original.state);
        return (
          <span className={cn("inline-flex min-w-[4.75rem] items-center justify-center rounded-full px-2 py-0.5 text-[11px] font-semibold tracking-wide", s.tone)}>
            {s.label}
          </span>
        );
      },
    },
    dataTableUpdatedAtColumn<DealListRow>(),
    dataTableActionsColumn<DealListRow>((row) => (
      <div className="flex items-center justify-end gap-1.5">
        <ActionIconBtn href={dealHref.detail(row.id)} label="View deal" icon={Eye} className="bg-sky-500 hover:bg-sky-600" />
      </div>
    )),
  ];
}
