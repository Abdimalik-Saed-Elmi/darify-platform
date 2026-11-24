"use client";

import { ColumnDef } from "@tanstack/react-table";
import { Building2, Wrench } from "lucide-react";
import { dataTableIndexColumn } from "@/components/ui/data-table-cells";
import { cn } from "@/lib/utils";
import { formatTenantDateTime, maintenanceStatusTone } from "../../_components/types";

export type TenantMaintenanceRow = {
  id: string;
  title: string;
  status: string;
  priority: string;
  createdAt: string;
  building: { name: string };
  unit: { unitNumber: string } | null;
};

export const columns: ColumnDef<TenantMaintenanceRow>[] = [
  dataTableIndexColumn<TenantMaintenanceRow>(),
  {
    id: "title",
    accessorKey: "title",
    header: "Request",
    cell: ({ row }) => (
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-orange-50">
          <Wrench className="h-4 w-4 text-orange-600" />
        </div>
        <span className="truncate text-sm font-semibold text-slate-900">
          {row.original.title}
        </span>
      </div>
    ),
  },
  {
    id: "where",
    accessorFn: (row) =>
      `${row.building?.name ?? ""} ${row.unit?.unitNumber ?? ""}`.trim(),
    header: "Location",
    cell: ({ row }) => (
      <span className="inline-flex items-center gap-1.5 text-sm text-slate-700">
        <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        {row.original.building?.name}
        {row.original.unit ? ` · ${row.original.unit.unitNumber}` : ""}
      </span>
    ),
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => (
      <span
        className={cn(
          "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize",
          maintenanceStatusTone(row.original.status),
        )}
      >
        {row.original.status.toLowerCase().replace(/_/g, " ")}
      </span>
    ),
  },
  {
    accessorKey: "priority",
    header: "Priority",
    cell: ({ row }) => (
      <span className="text-sm font-medium text-slate-700">
        {row.original.priority}
      </span>
    ),
  },
  {
    id: "created",
    header: "Reported",
    cell: ({ row }) => (
      <span className="text-sm text-slate-600">
        {formatTenantDateTime(row.original.createdAt)}
      </span>
    ),
  },
];
