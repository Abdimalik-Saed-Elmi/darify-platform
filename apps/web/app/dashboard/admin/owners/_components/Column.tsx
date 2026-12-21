"use client";

import { ColumnDef } from "@tanstack/react-table";
import {
  Building2,
  Edit,
  Eye,
  Mail,
  Phone,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { usePortal } from "@/lib/portal";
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
import { invalidateOwnerRelatedCaches } from "@/lib/admin-query-invalidation";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableUpdatedAtColumn,
  EntityContextCell,
  StatusPill,
  stopRowClick,
} from "@/components/ui/data-table-cells";
import type { OwnerRow } from "./types";

function OwnerActions({ owner }: { owner: OwnerRow }) {
  const queryClient = useQueryClient();
  // Deleting an owner is for administrators; the server refuses anyone else.
  const canDelete = usePortal().kind === "admin";
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const response = await apiFetch(`/api/v1/admin/owners/${owner.id}`, {
        method: "DELETE",
      });
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to delete owner",
        );
      }
      return response;
    },
    onSuccess: async () => {
      adminToast({
        title: "Owner removed",
        description: `${owner.name} has been deleted.`,
      });
      await invalidateOwnerRelatedCaches(queryClient);
      setShowDeleteDialog(false);
    },
    onError: (error: Error) => {
      adminToast({
        title: "Cannot delete",
        description: error.message || "Failed to delete owner",
        variant: "destructive",
      });
    },
  });

  return (
    <div className="flex items-center justify-end gap-1.5" data-no-row-click>
      <ActionIconBtn
        href={`/dashboard/admin/owners/${owner.id}`}
        label="View profile"
        icon={Eye}
        className="bg-sky-500 hover:bg-sky-600"
      />
      <ActionIconBtn
        href={`/dashboard/admin/owners/${owner.id}/edit`}
        label="Edit owner"
        icon={Edit}
        className="bg-slate-500 hover:bg-slate-600"
      />
      {canDelete ? (
        <ActionIconBtn
          label="Delete owner"
          icon={Trash2}
          className="bg-red-500 hover:bg-red-600"
          onClick={() => setShowDeleteDialog(true)}
        />
      ) : null}

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <div onClick={stopRowClick} onKeyDown={stopRowClick}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete owner</AlertDialogTitle>
              <AlertDialogDescription>
                Remove <strong>{owner.name}</strong>? You can only delete owners
                who have no unit ownership records.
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
        </div>
      </AlertDialog>
    </div>
  );
}

export const columns: ColumnDef<OwnerRow>[] = [
  dataTableIndexColumn<OwnerRow>(),
  {
    accessorKey: "name",
    header: "Owner",
    cell: ({ row }) => (
      <EntityContextCell
        icon={Mail}
        title={row.original.name}
        subtitle={row.original.email}
      />
    ),
  },
  {
    id: "phone",
    header: "Phone",
    cell: ({ row }) => {
      const p = row.original.phone;
      return p ? (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-slate-700">
          <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          {p}
        </span>
      ) : (
        <span className="text-sm text-slate-400">—</span>
      );
    },
  },
  {
    id: "building",
    header: "Primary building",
    cell: ({ row }) => {
      const name = row.original.ownerships?.[0]?.unit?.building?.name;
      if (!name) return <span className="text-sm text-slate-400">—</span>;
      return (
        <EntityContextCell
          icon={Building2}
          title={name}
          subtitle={
            row.original._count.ownerships > 1
              ? `+${row.original._count.ownerships - 1} more`
              : undefined
          }
        />
      );
    },
  },
  {
    id: "units",
    header: "Units",
    cell: ({ row }) => {
      const n = row.original._count.ownerships;
      return (
        <StatusPill
          label={`${n} ${n === 1 ? "unit" : "units"}`}
          tone={
            n === 0
              ? "bg-slate-100 text-slate-600 ring-1 ring-slate-400/15"
              : "bg-teal-100 text-teal-800 ring-1 ring-teal-600/15"
          }
        />
      );
    },
  },
  {
    accessorKey: "isActive",
    header: "Status",
    cell: ({ row }) => (
      <StatusPill
        label={row.original.isActive ? "Active" : "Inactive"}
        tone={
          row.original.isActive
            ? "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15"
            : "bg-slate-100 text-slate-600 ring-1 ring-slate-400/15"
        }
      />
    ),
  },
  dataTableUpdatedAtColumn<OwnerRow>(),
  dataTableActionsColumn<OwnerRow>((owner) => <OwnerActions owner={owner} />),
];
