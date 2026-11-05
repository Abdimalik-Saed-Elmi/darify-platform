"use client";

import Link from "next/link";
import { ColumnDef } from "@tanstack/react-table";
import { Edit } from "lucide-react";
import { dataTableActionsColumn, dataTableIndexColumn, dataTableSelectColumn, ACTIVE_STATUS_TONE, INACTIVE_STATUS_TONE, StatusPill } from "@/components/ui/data-table-cells";
import { ActionIconBtn } from "@/components/ui/data-table-cells";
import type { SalaryStructureRow } from "../../_components/types";

export function getSalaryStructureColumns(): ColumnDef<SalaryStructureRow>[] {
  return [
    dataTableSelectColumn<SalaryStructureRow>(),
    dataTableIndexColumn<SalaryStructureRow>(),
    {
      id: "employee",
      header: "Staff",
      accessorFn: (row) => row.employee?.fullName ?? "",
      cell: ({ row }) => (
        <div>
          <p className="font-medium text-slate-900">{row.original.employee?.fullName}</p>
          {row.original.employee?.employeeCode ? <p className="text-xs text-slate-500">{row.original.employee.employeeCode}</p> : null}
        </div>
      ),
    },
    { accessorKey: "basicSalary", header: "Basic", cell: ({ row }) => row.original.basicSalary.toLocaleString() },
    { accessorKey: "grossSalary", header: "Gross", cell: ({ row }) => row.original.grossSalary.toLocaleString() },
    {
      accessorKey: "effectiveFrom",
      header: "Effective From",
      cell: ({ row }) => new Date(row.original.effectiveFrom).toLocaleDateString(),
    },
    {
      accessorKey: "isActive",
      header: "Status",
      cell: ({ row }) => <StatusPill label={row.original.isActive ? "Active" : "Inactive"} tone={row.original.isActive ? ACTIVE_STATUS_TONE : INACTIVE_STATUS_TONE} />,
    },
    dataTableActionsColumn<SalaryStructureRow>((row) => (
      <Link href={`/dashboard/admin/hrm/salary-structures/${row.id}/edit`}>
        <ActionIconBtn label="Edit" icon={Edit} className="bg-blue-500 hover:bg-blue-600" onClick={() => {}} />
      </Link>
    )),
  ];
}
