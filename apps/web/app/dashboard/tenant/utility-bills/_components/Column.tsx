"use client";

import { ColumnDef } from "@tanstack/react-table";
import { Eye, Zap } from "lucide-react";
import Link from "next/link";
import { format } from "date-fns";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
} from "@/components/ui/data-table-cells";
import {
  BILL_STATUS_BADGE,
  UTILITY_TYPE_BADGE,
  formatMoney,
  type UtilityBill,
} from "@/app/dashboard/utility/_components/types";

export const columns: ColumnDef<UtilityBill>[] = [
  dataTableIndexColumn<UtilityBill>(),
  {
    id: "bill",
    accessorFn: (row) => `${row.billNumber} ${row.utilityCompany.name}`,
    header: "Bill",
    cell: ({ row }) => {
      const typeBadge = UTILITY_TYPE_BADGE[row.original.utilityCompany.type];
      return (
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-sky-50">
            <Zap className="h-4 w-4 text-sky-600" />
          </div>
          <div className="min-w-0">
            <Link
              href={`/dashboard/tenant/utility-bills/${row.original.id}`}
              className="block truncate text-sm font-semibold text-slate-900 hover:text-sky-700 hover:underline"
            >
              #{row.original.billNumber}
            </Link>
            <span
              className={`mt-0.5 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${typeBadge.tone}`}
            >
              {row.original.utilityCompany.name}
            </span>
          </div>
        </div>
      );
    },
  },
  {
    id: "location",
    accessorFn: (row) =>
      row.unit
        ? `${row.unit.building.name} ${row.unit.unitNumber}`
        : row.utilityCustomer.houseNo,
    header: "Location",
    cell: ({ row }) => (
      <span className="max-w-[180px] truncate text-sm text-slate-700">
        {row.original.unit
          ? `${row.original.unit.building.name} — ${row.original.unit.unitNumber}`
          : row.original.utilityCustomer.houseNo}
      </span>
    ),
  },
  {
    id: "issueDate",
    accessorFn: (row) => row.issueDate,
    header: "Issued",
    cell: ({ row }) => (
      <span className="text-sm text-slate-600">
        {format(new Date(row.original.issueDate), "dd MMM yyyy")}
      </span>
    ),
  },
  {
    id: "amount",
    header: "Amount",
    cell: ({ row }) => (
      <span className="text-sm font-bold tabular-nums text-slate-900">
        {formatMoney(row.original.totalAmount)}
      </span>
    ),
  },
  {
    id: "status",
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => {
      const badge = BILL_STATUS_BADGE[row.original.status];
      return (
        <span
          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${badge.tone}`}
        >
          {badge.label}
        </span>
      );
    },
  },
  dataTableActionsColumn<UtilityBill>((bill) => (
    <div className="flex justify-end">
      <ActionIconBtn
        href={`/dashboard/tenant/utility-bills/${bill.id}`}
        label="View bill"
        icon={Eye}
        className="bg-sky-500 hover:bg-sky-600"
      />
    </div>
  )),
];
