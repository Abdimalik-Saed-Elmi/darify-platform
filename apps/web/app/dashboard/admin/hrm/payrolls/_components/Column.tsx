"use client";

import Link from "next/link";
import { ColumnDef } from "@tanstack/react-table";
import { Eye } from "lucide-react";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  StatusPill,
} from "@/components/ui/data-table-cells";
import type { PayrollRow } from "../../_components/types";
import { payrollStatusLabel, payrollStatusTone } from "./utils";

export function getPayrollColumns(months: string[]): ColumnDef<PayrollRow>[] {
  return [
    dataTableIndexColumn<PayrollRow>(),
    {
      id: "period",
      header: "Period",
      cell: ({ row }) => (
        <Link
          href={`/dashboard/admin/hrm/payrolls/${row.original.id}`}
          className="font-semibold text-blue-600 hover:text-blue-800 hover:underline"
        >
          {months[row.original.month]} {row.original.year}
        </Link>
      ),
    },
    {
      accessorKey: "periodStart",
      header: "Pay Period",
      cell: ({ row }) => {
        const start = new Date(row.original.periodStart).toLocaleDateString(undefined, {
          month: "short",
          day: "2-digit",
        });
        const end = new Date(row.original.periodEnd).toLocaleDateString(undefined, {
          month: "short",
          day: "2-digit",
          year: "numeric",
        });
        return <span className="text-slate-700">{start} – {end}</span>;
      },
    },
    {
      accessorKey: "payDate",
      header: "Pay Date",
      cell: ({ row }) => (
        <span className="text-slate-700">
          {new Date(row.original.payDate).toLocaleDateString()}
        </span>
      ),
    },
    {
      id: "staffCount",
      header: "Staff",
      cell: ({ row }) => (
        <span className="font-medium text-slate-900">
          {row.original._count?.lines ?? row.original.lines?.length ?? 0}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const status = row.original.status;
        return (
          <StatusPill
            label={payrollStatusLabel(status)}
            tone={payrollStatusTone(status)}
          />
        );
      },
    },
    dataTableActionsColumn<PayrollRow>((row) => (
      <Link href={`/dashboard/admin/hrm/payrolls/${row.id}`}>
        <ActionIconBtn label="View" icon={Eye} className="bg-blue-500 hover:bg-blue-600" onClick={() => undefined} />
      </Link>
    )),
  ];
}
