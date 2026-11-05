"use client";

import Link from "next/link";
import { ColumnDef } from "@tanstack/react-table";
import { Eye } from "lucide-react";
import { ActionIconBtn, dataTableActionsColumn, dataTableIndexColumn, dataTableSelectColumn } from "@/components/ui/data-table-cells";
import type { PayslipRow } from "../../_components/types";

const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function getPayslipColumns(): ColumnDef<PayslipRow>[] {
  return [
    dataTableSelectColumn<PayslipRow>(),
    dataTableIndexColumn<PayslipRow>(),
    {
      id: "employee",
      header: "Staff",
      accessorFn: (row) => row.employee?.fullName ?? "",
      cell: ({ row }) => row.original.employee?.fullName,
    },
    {
      id: "period",
      header: "Period",
      cell: ({ row }) => {
        const p = row.original.payroll;
        return p ? `${MONTHS[p.month]} ${p.year}` : "—";
      },
    },
    { accessorKey: "grossSalary", header: "Gross", cell: ({ row }) => row.original.grossSalary.toLocaleString() },
    { accessorKey: "netSalary", header: "Net", cell: ({ row }) => row.original.netSalary.toLocaleString() },
    {
      accessorKey: "createdAt",
      header: "Generated",
      cell: ({ row }) => new Date(row.original.createdAt).toLocaleDateString(),
    },
    dataTableActionsColumn<PayslipRow>((row) => (
      <Link href={`/dashboard/admin/hrm/payslips/${row.id}`}>
        <ActionIconBtn label="View" icon={Eye} className="bg-teal-500 hover:bg-teal-600" onClick={() => undefined} />
      </Link>
    )),
  ];
}
