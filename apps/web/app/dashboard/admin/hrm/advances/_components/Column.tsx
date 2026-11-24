"use client";

import { ColumnDef } from "@tanstack/react-table";
import { dataTableIndexColumn, dataTableSelectColumn, StatusPill } from "@/components/ui/data-table-cells";
import type { AdvanceRow } from "../../_components/types";
import { formatMoney } from "@/lib/money";

export function getAdvanceColumns(): ColumnDef<AdvanceRow>[] {
  return [
    dataTableSelectColumn<AdvanceRow>(),
    dataTableIndexColumn<AdvanceRow>(),
    {
      id: "employee",
      header: "Staff",
      accessorFn: (row) => row.employee?.fullName ?? "",
      cell: ({ row }) => row.original.employee?.fullName,
    },
    { accessorKey: "amount", header: "Amount", cell: ({ row }) => formatMoney(row.original.amount) },
    { accessorKey: "remainingBalance", header: "Balance", cell: ({ row }) => formatMoney(row.original.remainingBalance) },
    {
      accessorKey: "requestDate",
      header: "Request Date",
      cell: ({ row }) => new Date(row.original.requestDate).toLocaleDateString(),
    },
    { accessorKey: "repaymentType", header: "Repayment", cell: () => "Lump Sum" },
    {
      accessorKey: "account",
      header: "Pay From",
      cell: ({ row }) => row.original.account?.name,
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => <StatusPill label={row.original.status} tone="bg-slate-100 text-slate-700 ring-1 ring-slate-200" />,
    },
  ];
}
