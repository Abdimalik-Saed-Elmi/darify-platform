"use client";

import { ColumnDef } from "@tanstack/react-table";
import {
  MoreHorizontal,
  Edit,
  Trash2,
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
import { invalidateFacilityRelatedCaches } from "@/lib/admin-query-invalidation";
import type { FacilityRow } from "./types";

function FacilityActions({ row }: { row: FacilityRow }) {
  const queryClient = useQueryClient();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const response = await apiFetch(
        `/api/v1/admin/facilities/${row.id}`,
        { method: "DELETE" }
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to delete facility"
        );
      }
      return response;
    },
    onSuccess: async () => {
      adminToast({
        title: "Facility removed",
        description: `${row.name} has been deleted.`,
      });
      await invalidateFacilityRelatedCaches(queryClient);
      setShowDeleteDialog(false);
    },
    onError: (error: Error) => {
      adminToast({
        title: "Error",
        description: error.message || "Failed to delete facility",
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
              href={`/dashboard/admin/facilities/${row.id}/edit`}
              className="flex cursor-pointer items-center gap-2"
            >
              <Edit className="h-4 w-4" />
              Edit
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => setShowDeleteDialog(true)}
            className="flex items-center gap-2 text-red-600"
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete facility</AlertDialogTitle>
            <AlertDialogDescription>
              Remove <strong>{row.name}</strong> from your company catalog? Units
              linked to it keep working until you clear them; this hides the label
              from pick lists going forward.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex gap-3">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
              className="bg-red-600 hover:bg-red-700"
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export const columns: ColumnDef<FacilityRow>[] = [
  {
    accessorKey: "name",
    header: "Name",
    cell: ({ row }) => (
      <div className="space-y-0.5">
        <span className="font-semibold text-slate-900">
          {row.original.name}
        </span>
        {row.original.description ? (
          <p className="line-clamp-2 text-xs text-slate-500">
            {row.original.description}
          </p>
        ) : null}
      </div>
    ),
  },
  {
    accessorKey: "isActive",
    header: "Active",
    cell: ({ row }) => {
      const active = row.original.isActive;
      return (
        <span
          className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${active
            ? "bg-emerald-100 text-emerald-800"
            : "bg-slate-200 text-slate-700"
            }`}
        >
          {active ? "Active" : "Inactive"}
        </span>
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
  {
    id: "actions",
    cell: ({ row }) => <FacilityActions row={row.original} />,
  },
];
