"use client";

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import {
  AlertTriangle,
  CreditCard,
  Edit,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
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
import { adminToast } from "@/lib/admin-toast";
import type { PaymentMethodRow } from "../../_components/types";

export const booleanFilterFn: FilterFn<PaymentMethodRow> = (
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

type PaymentMethodActionsProps = {
  method: PaymentMethodRow;
  onEdit: (method: PaymentMethodRow) => void;
};

function PaymentMethodActions({ method, onEdit }: PaymentMethodActionsProps) {
  const queryClient = useQueryClient();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const response = await apiFetch(
        `/api/v1/admin/financial/payment-methods/${method.id}`,
        { method: "DELETE" },
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to delete payment method",
        );
      }
      return response;
    },
    onSuccess: async () => {
      adminToast({
        title: "Payment method deleted",
        description: `${method.name} has been removed.`,
      });
      await queryClient.invalidateQueries({
        queryKey: ["financial-payment-methods"],
      });
      setShowDeleteDialog(false);
    },
    onError: (error: Error) => {
      adminToast({
        title: "Cannot delete",
        description: error.message || "Failed to delete payment method",
        variant: "destructive",
      });
    },
  });

  return (
    <>
      <div className="flex items-center justify-end gap-1.5">
        <ActionIconBtn
          label="Edit payment method"
          icon={Edit}
          className="bg-orange-500 hover:bg-orange-600"
          onClick={() => onEdit(method)}
        />
        <ActionIconBtn
          label="Delete payment method"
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
                  Delete payment method <strong>{method.name}</strong>? Existing
                  payments referencing it may block deletion.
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
              {deleteMutation.isPending ? "Deleting…" : "Delete method"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function getPaymentMethodColumns(
  onEdit: (method: PaymentMethodRow) => void,
): ColumnDef<PaymentMethodRow>[] {
  return [
    dataTableSelectColumn<PaymentMethodRow>(),
    dataTableIndexColumn<PaymentMethodRow>(),
    {
      accessorKey: "name",
      header: "Method",
      cell: ({ row }) => {
        const m = row.original;
        return (
          <div className="flex min-w-[140px] items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
              <CreditCard className="h-4 w-4 text-slate-400" />
            </div>
            <p className="text-sm font-semibold text-slate-900">{m.name}</p>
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
      accessorKey: "isActive",
      header: "Status",
      filterFn: booleanFilterFn,
      cell: ({ row }) => {
        const isActive = row.original.isActive;
        return (
          <StatusPill
            label={isActive ? "Active" : "Inactive"}
            tone={isActive ? ACTIVE_STATUS_TONE : INACTIVE_STATUS_TONE}
          />
        );
      },
    },
    dataTableActionsColumn<PaymentMethodRow>((method) => (
      <PaymentMethodActions method={method} onEdit={onEdit} />
    )),
  ];
}
