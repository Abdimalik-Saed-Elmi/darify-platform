"use client";

import Link from "next/link";
import { ColumnDef } from "@tanstack/react-table";
import { Edit } from "lucide-react";
import { ActionIconBtn, ACTIVE_STATUS_TONE, INACTIVE_STATUS_TONE, StatusPill, dataTableActionsColumn, dataTableIndexColumn, dataTableSelectColumn, NaCell } from "@/components/ui/data-table-cells";
import type { EmployeeRow } from "../../_components/types";

export function getStaffColumns(): ColumnDef<EmployeeRow>[] {
  return [
    dataTableSelectColumn<EmployeeRow>(),
    dataTableIndexColumn<EmployeeRow>(),
    { accessorKey: "fullName", header: "Name" },
    { accessorKey: "email", header: "Email", cell: ({ row }) => row.original.email || <NaCell /> },
    { accessorKey: "employeeCode", header: "Employee ID", cell: ({ row }) => row.original.employeeCode || <NaCell /> },
    {
      accessorKey: "designation",
      header: "Designation",
      cell: ({ row }) => row.original.designation?.name || <NaCell />,
    },
    {
      accessorKey: "isActive",
      header: "Status",
      cell: ({ row }) => <StatusPill label={row.original.isActive ? "Active" : "Inactive"} tone={row.original.isActive ? ACTIVE_STATUS_TONE : INACTIVE_STATUS_TONE} />,
    },
    dataTableActionsColumn<EmployeeRow>((row) => (
      <Link href={`/dashboard/admin/hrm/staff/${row.id}/edit`}>
        <ActionIconBtn label="Edit" icon={Edit} className="bg-indigo-500 hover:bg-indigo-600" onClick={() => undefined} />
      </Link>
    )),
  ];
}
