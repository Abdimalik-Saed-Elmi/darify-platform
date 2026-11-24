"use client";

import { ColumnDef } from "@tanstack/react-table";
import { MoreHorizontal, Building2, User } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { dataTableUpdatedAtColumn } from "@/components/ui/data-table-cells";
import type { MaintenanceRow } from "./types";
import { PRIORITY_LABELS, STATUS_LABELS } from "./types";

function statusTone(s: string) {
  if (s === "OPEN") return "bg-sky-100 text-sky-900";
  if (s === "IN_PROGRESS") return "bg-amber-100 text-amber-900";
  if (s === "COMPLETED") return "bg-emerald-100 text-emerald-800";
  return "bg-slate-200 text-slate-700";
}

function priorityTone(p: string) {
  if (p === "URGENT") return "bg-red-100 text-red-900";
  if (p === "HIGH") return "bg-orange-100 text-orange-900";
  if (p === "MEDIUM") return "bg-slate-100 text-slate-800";
  return "bg-slate-50 text-slate-600";
}

function RowActions({ row }: { row: MaintenanceRow }) {
  return (
    <Button variant="ghost" className="h-8 w-8 p-0" asChild>
      <Link href={`/dashboard/building_manager/maintenance/${row.id}`}>
        <MoreHorizontal className="h-4 w-4" />
        <span className="sr-only">View</span>
      </Link>
    </Button>
  );
}

export const columns: ColumnDef<MaintenanceRow>[] = [
  {
    accessorKey: "title",
    header: "Title",
    cell: ({ row }) => (
      <div className="max-w-[220px]">
        <p className="font-semibold text-slate-900 line-clamp-2">
          <Link
            href={`/dashboard/building_manager/maintenance/${row.original.id}`}
            className="hover:text-blue-600"
          >
            {row.original.title}
          </Link>
        </p>
      </div>
    ),
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => {
      const s = row.original.status;
      return (
        <span
          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusTone(s)}`}
        >
          {STATUS_LABELS[s] ?? s}
        </span>
      );
    },
  },
  {
    accessorKey: "priority",
    header: "Priority",
    cell: ({ row }) => {
      const p = row.original.priority;
      return (
        <span
          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${priorityTone(p)}`}
        >
          {PRIORITY_LABELS[p] ?? p}
        </span>
      );
    },
  },
  {
    id: "building",
    header: "Building",
    cell: ({ row }) => (
      <div className="flex items-center gap-2 text-slate-800">
        <Building2 className="h-4 w-4 shrink-0 text-slate-400" />
        <span className="font-medium">{row.original.building.name}</span>
      </div>
    ),
  },
  {
    id: "unit",
    header: "Unit",
    cell: ({ row }) => {
      const u = row.original.unit;
      return u ? (
        <span className="text-sm text-slate-700">#{u.unitNumber}</span>
      ) : (
        <span className="text-sm text-slate-400">—</span>
      );
    },
  },
  {
    id: "assignee",
    header: "Assigned to",
    cell: ({ row }) => {
      const a = row.original.assignedTo;
      return a ? (
        <span className="flex items-center gap-1.5 text-sm text-slate-700">
          <User className="h-3.5 w-3.5 text-slate-400" />
          {a.name}
        </span>
      ) : (
        <span className="text-sm text-slate-400">—</span>
      );
    },
  },
  {
    accessorKey: "createdAt",
    header: "Created",
    cell: ({ row }) => (
      <span className="text-sm text-slate-600">
        {new Date(row.original.createdAt).toLocaleDateString()}
      </span>
    ),
  },
  dataTableUpdatedAtColumn<MaintenanceRow>(),
  {
    id: "actions",
    cell: ({ row }) => <RowActions row={row.original} />,
  },
];
