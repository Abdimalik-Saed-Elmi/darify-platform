"use client";

import { ColumnDef } from "@tanstack/react-table";
import {
  MoreHorizontal,
  Edit,
  Eye,
  Trash2,
  Building2,
  User,
} from "lucide-react";
import { useState } from "react";
import Link from "@/lib/portal-link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { adminToast } from "@/lib/admin-toast";
import { invalidateMaintenanceRelatedCaches } from "@/lib/admin-query-invalidation";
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
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const del = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/admin/maintenance-requests/${row.id}`, {
        method: "DELETE",
      });
      if (!res.success) {
        throw new Error(
          formatApiError(res.error) || "Failed to delete request"
        );
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Request removed" });
      await invalidateMaintenanceRelatedCaches(queryClient);
      setOpen(false);
    },
    onError: (e: Error) => {
      adminToast({
        title: "Error",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="h-8 w-8 p-0">
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem asChild>
            <Link
              href={`/dashboard/admin/maintenance/${row.id}`}
              className="flex cursor-pointer items-center gap-2"
            >
              <Eye className="h-4 w-4" />
              View & costs
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link
              href={`/dashboard/admin/maintenance/${row.id}/edit`}
              className="flex cursor-pointer items-center gap-2"
            >
              <Edit className="h-4 w-4" />
              Edit
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => setOpen(true)}
            className="flex items-center gap-2 text-red-600"
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete request</AlertDialogTitle>
            <AlertDialogDescription>
              Remove <strong>{row.title}</strong>?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex gap-3">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              disabled={del.isPending}
              onClick={() => del.mutate()}
            >
              {del.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export const columns: ColumnDef<MaintenanceRow>[] = [
  {
    accessorKey: "title",
    header: "Title",
    cell: ({ row }) => (
      <div className="max-w-[220px]">
        <p className="font-semibold text-slate-900 line-clamp-2">
          {row.original.title}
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
