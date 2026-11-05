"use client";

import { ColumnDef } from "@tanstack/react-table";
import { Calendar, Landmark } from "lucide-react";
import {
  dataTableIndexColumn,
  dataTableSelectColumn,
  NaCell,
} from "@/components/ui/data-table-cells";
import type { BankDepositRow } from "../../_components/types";
import { formatMoney } from "../../_components/types";
import { CurrencyIcon } from "@/components/ui/currency-icon";

export const columns: ColumnDef<BankDepositRow>[] = [
  dataTableSelectColumn<BankDepositRow>(),
  dataTableIndexColumn<BankDepositRow>(),
  {
    accessorKey: "depositedAt",
    header: "Date",
    cell: ({ row }) => (
      <span className="inline-flex items-center gap-1.5 text-sm text-slate-600">
        <Calendar className="h-3.5 w-3.5 text-slate-400" />
        {new Date(row.original.depositedAt).toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        })}
      </span>
    ),
  },
  {
    accessorKey: "amount",
    header: "Amount",
    cell: ({ row }) => (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
        <CurrencyIcon className="h-3.5 w-3.5 text-slate-400" />
        {formatMoney(row.original.amount).replace(/^\$/, "")}
      </span>
    ),
  },
  {
    id: "route",
    header: "From → To",
    cell: ({ row }) => (
      <span className="inline-flex items-center gap-1.5 text-sm text-slate-700">
        <Landmark className="h-3.5 w-3.5 text-slate-400" />
        <span>{row.original.fromAccount?.name ?? "Outside money"}</span>
        <span className="text-slate-400">→</span>
        <span className="font-medium text-slate-900">
          {row.original.toAccount.name}
        </span>
      </span>
    ),
  },
  {
    accessorKey: "referenceNumber",
    header: "Reference",
    cell: ({ row }) =>
      row.original.referenceNumber ? (
        <span className="font-mono text-xs text-slate-700">
          {row.original.referenceNumber}
        </span>
      ) : (
        <NaCell />
      ),
  },
  {
    accessorKey: "notes",
    header: "Notes",
    cell: ({ row }) =>
      row.original.notes ? (
        <span className="max-w-[200px] truncate text-sm text-slate-600">
          {row.original.notes}
        </span>
      ) : (
        <NaCell />
      ),
  },
];
