"use client";

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import {
  AlertTriangle,
  Edit,
  Hash,
  Tag,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateExpenseRelatedCaches } from "@/lib/admin-query-invalidation";
import {
  ActionIconBtn,
  ACTIVE_STATUS_TONE,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
  INACTIVE_STATUS_TONE,
  NaCell,
  StatusPill,
} from "@/components/ui/data-table-cells";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { ExpenseCategoryRow } from "../../_components/types";

export const booleanFilterFn: FilterFn<ExpenseCategoryRow> = (
  row,
  columnId,
  filterValue,
) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) {
    return true;
  }
  const value = row.getValue(columnId);
  const boolValue = value === true || value === "true";
  const boolFilter = filterValue[0] === "true" || filterValue[0] === true;
  return boolValue === boolFilter;
};

export const filterOptions: Record<string, { label: string; value: string }[]> = {
  isActive: [
    { label: "Active", value: "true" },
    { label: "Inactive", value: "false" },
  ],
};

type CategoryActionsProps = {
  category: ExpenseCategoryRow;
  onEdit: (category: ExpenseCategoryRow) => void;
};

function CategoryActions({ category, onEdit }: CategoryActionsProps) {
  const queryClient = useQueryClient();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(
        `/api/v1/admin/expenses/categories/${category.id}`,
        { method: "DELETE" },
      );
      if (!res.success) {
        throw new Error(
          formatApiError(res.error) || "Failed to delete category",
        );
      }
    },
    onSuccess: async () => {
      adminToast({
        title: "Category deleted",
        description: `${category.name} has been removed.`,
      });
      await invalidateExpenseRelatedCaches(queryClient);
      setShowDeleteDialog(false);
    },
    onError: (error: Error) => {
      adminToast({
        title: "Cannot delete",
        description: error.message || "Failed to delete category",
        variant: "destructive",
      });
    },
  });

  return (
    <>
      <div className="flex items-center justify-end gap-1.5">
        <ActionIconBtn
          label="Edit category"
          icon={Edit}
          className="bg-orange-500 hover:bg-orange-600"
          onClick={() => onEdit(category)}
        />
        <ActionIconBtn
          label="Delete category"
          icon={Trash2}
          className="bg-red-500 hover:bg-red-600"
          onClick={() => setShowDeleteDialog(true)}
        />
      </div>

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-600" />
              Confirm Deletion
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-slate-600">
                <p className="font-medium text-slate-900">
                  This action cannot be undone.
                </p>
                <p>
                  Delete category <strong>{category.name}</strong>? Only allowed
                  if no expenses use it.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
              className="bg-red-600 hover:bg-red-700"
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete category"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function getExpenseCategoryColumns(
  onEdit: (category: ExpenseCategoryRow) => void,
): ColumnDef<ExpenseCategoryRow>[] {
  return [
    dataTableSelectColumn<ExpenseCategoryRow>(),
    dataTableIndexColumn<ExpenseCategoryRow>(),
    {
      accessorKey: "name",
      header: "Category",
      cell: ({ row }) => {
        const c = row.original;
        return (
          <div className="flex min-w-[140px] items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-orange-50">
              <Tag className="h-4 w-4 text-orange-500" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">{c.name}</p>
              {c.description ? (
                <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                  {c.description}
                </p>
              ) : null}
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "description",
      header: "Description",
      cell: ({ row }) =>
        row.original.description ? (
          <span className="max-w-[240px] truncate text-sm text-slate-700">
            {row.original.description}
          </span>
        ) : (
          <NaCell />
        ),
    },
    {
      id: "ledgerAccount",
      header: "Posts to",
      cell: ({ row }) =>
        row.original.ledgerAccount ? (
          <span className="text-sm text-slate-700">
            {row.original.ledgerAccount.code ? (
              <span className="mr-1.5 font-mono text-xs text-slate-400">
                {row.original.ledgerAccount.code}
              </span>
            ) : null}
            {row.original.ledgerAccount.name}
          </span>
        ) : (
          <NaCell />
        ),
    },
    {
      accessorKey: "expenseCount",
      header: "Expenses",
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-1.5 text-sm tabular-nums text-slate-700">
          <Hash className="h-3.5 w-3.5 text-slate-400" />
          {row.original.expenseCount ?? 0}
        </span>
      ),
    },
    {
      accessorKey: "isActive",
      header: "Status",
      filterFn: booleanFilterFn,
      cell: ({ row }) => {
        const c = row.original;
        if (c.isDeleted) {
          return (
            <StatusPill
              label="Deleted"
              tone="bg-slate-100 text-slate-500 ring-1 ring-slate-400/15"
            />
          );
        }
        const isActive = c.isActive;
        return (
          <StatusPill
            label={isActive ? "Active" : "Inactive"}
            tone={isActive ? ACTIVE_STATUS_TONE : INACTIVE_STATUS_TONE}
          />
        );
      },
    },
    dataTableActionsColumn<ExpenseCategoryRow>((category) => (
      <CategoryActions category={category} onEdit={onEdit} />
    )),
  ];
}
