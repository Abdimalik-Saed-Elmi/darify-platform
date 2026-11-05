"use client";

import { ColumnDef } from "@tanstack/react-table";
import { Eye, FileText, Home } from "lucide-react";
import Link from "next/link";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  fillColMeta,
  numericColMeta,
  shrinkColMeta,
} from "@/components/ui/data-table-cells";
import { cn } from "@/lib/utils";
import { formatMoney } from "../../../admin/reports/_components/types";
import { leaseStatusTone } from "../../_components/types";
import type { TenantLeaseRow } from "./types";

export const columns: ColumnDef<TenantLeaseRow>[] = [
  dataTableIndexColumn<TenantLeaseRow>(),
  {
    id: "location",
    accessorFn: (row) =>
      `${row.unit?.building?.name ?? ""} ${row.unit?.unitNumber ?? ""}`.trim(),
    header: "Location",
    meta: fillColMeta,
    cell: ({ row }) => {
      const unit = row.original.unit;
      return (
        <div className="flex min-w-0 w-full items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
            <Home className="h-4 w-4 text-slate-500" />
          </div>
          <div className="min-w-0 w-full">
            <Link
              href={`/dashboard/tenant/leases/${row.original.id}`}
              className="block truncate text-sm font-semibold text-slate-900 hover:text-sky-700 hover:underline"
            >
              {unit?.building?.name ?? "—"}
            </Link>
            <p className="text-xs text-slate-500">
              {unit?.unitNumber ?? "—"}
            </p>
          </div>
        </div>
      );
    },
  },
  {
    id: "contract",
    header: "Contract",
    meta: shrinkColMeta,
    cell: ({ row }) => (
      <span className="inline-flex items-center gap-1.5 text-sm text-slate-600">
        <FileText className="h-3.5 w-3.5 text-slate-400" />
        {row.original.contractNumber ?? "—"}
      </span>
    ),
  },
  {
    accessorKey: "status",
    header: "Status",
    meta: shrinkColMeta,
    cell: ({ row }) => (
      <span
        className={cn(
          "inline-flex min-w-[72px] justify-center rounded-full px-2.5 py-1 text-xs font-semibold capitalize",
          leaseStatusTone(row.original.status),
        )}
      >
        {row.original.status.toLowerCase()}
      </span>
    ),
  },
  {
    id: "rent",
    header: "Rent",
    meta: numericColMeta,
    cell: ({ row }) => (
      <span className="block text-right text-sm font-semibold tabular-nums text-slate-900">
        {formatMoney(row.original.rentAmount)}
      </span>
    ),
  },
  dataTableActionsColumn<TenantLeaseRow>((lease) => (
    <div className="flex justify-end">
      <ActionIconBtn
        href={`/dashboard/tenant/leases/${lease.id}`}
        label="View lease"
        icon={Eye}
        className="bg-sky-500 hover:bg-sky-600"
      />
    </div>
  )),
];
