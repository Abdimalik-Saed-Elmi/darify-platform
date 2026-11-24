"use client";

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import {
  AlertTriangle,
  Banknote,
  CalendarClock,
  Edit,
  Landmark,
  Smartphone,
  Trash2,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { alertSurface } from "@/components/business-kit";
import { cn } from "@/lib/utils";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import {
  ACTIVE_STATUS_TONE,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
  INACTIVE_STATUS_TONE,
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
import type { AccountRow } from "../../_components/types";
import { ACCOUNT_TYPE_LABELS, formatMoney } from "../../_components/types";

export const booleanFilterFn: FilterFn<AccountRow> = (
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

const KIND_ICON: Partial<Record<AccountRow["type"], LucideIcon>> = {
  CASH: Banknote,
  MOBILE_MONEY: Smartphone,
  BANK: Landmark,
};

/** Quiet icon button for row actions (neutral until hovered). */
function RowAction({
  label,
  icon: Icon,
  onClick,
  danger,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
        danger && "hover:bg-rose-50 hover:text-rose-600",
      )}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

type AccountActionsProps = {
  account: AccountRow;
  onEdit: (account: AccountRow) => void;
  onSetOpening: (account: AccountRow) => void;
};

function AccountActions({ account, onEdit, onSetOpening }: AccountActionsProps) {
  const queryClient = useQueryClient();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const response = await apiFetch(
        `/api/v1/admin/financial/accounts/${account.id}`,
        { method: "DELETE" },
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to delete Cash & Bank Account",
        );
      }
      return response;
    },
    onSuccess: async () => {
      adminToast({
        title: "Cash & Bank Account deleted",
        description: `${account.name} has been removed.`,
      });
      await queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
      setShowDeleteDialog(false);
    },
    onError: (error: Error) => {
      adminToast({
        title: "Cannot delete",
        description: error.message || "Failed to delete Cash & Bank Account",
        variant: "destructive",
      });
    },
  });

  return (
    <>
      <div className="flex items-center justify-end gap-0.5">
        {!account.openingDate && (
          <RowAction label="Set Opening Balance" icon={CalendarClock} onClick={() => onSetOpening(account)} />
        )}
        <RowAction label="Edit Cash & Bank Account" icon={Edit} onClick={() => onEdit(account)} />
        <RowAction label="Delete Cash & Bank Account" icon={Trash2} danger onClick={() => setShowDeleteDialog(true)} />
      </div>

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent className={alertSurface}>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-rose-600" />
              Confirm Deletion
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-slate-600">
                <p className="font-medium text-slate-900">
                  This action cannot be undone.
                </p>
                <p>
                  Delete Cash &amp; Bank Account <strong>{account.name}</strong>? Linked
                  transactions may block deletion.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
              className="bg-rose-600 text-white hover:bg-rose-700"
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete Cash & Bank Account"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function getAccountColumns(
  onEdit: (account: AccountRow) => void,
  onSetOpening: (account: AccountRow) => void,
): ColumnDef<AccountRow>[] {
  return [
    dataTableSelectColumn<AccountRow>(),
    dataTableIndexColumn<AccountRow>(),
    {
      accessorKey: "name",
      header: "Cash & Bank Account",
      cell: ({ row }) => {
        const a = row.original;
        const Icon = KIND_ICON[a.type] ?? Wallet;
        return (
          <div className="flex min-w-[160px] items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-50 text-orange-600">
              <Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">{a.name}</p>
              {a.code && (
                <p className="font-mono text-[10px] uppercase tracking-wide text-slate-500">
                  {a.code}
                </p>
              )}
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "type",
      header: "Kind",
      cell: ({ row }) => (
        <div className="text-sm text-slate-700">
          <p>{ACCOUNT_TYPE_LABELS[row.original.type]}</p>
          {row.original.bankName || row.original.accountNumber ? (
            <p className="text-xs text-slate-500">
              {[row.original.bankName, row.original.accountNumber]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      accessorKey: "balance",
      header: "Balance",
      cell: ({ row }) => (
        <span
          className={cn(
            "text-sm font-semibold tabular-nums",
            row.original.balance < 0 ? "text-rose-600" : "text-slate-900",
          )}
        >
          {formatMoney(row.original.balance)}
        </span>
      ),
    },
    {
      id: "opening",
      header: "Opening Balance",
      cell: ({ row }) => {
        const { openingBalance, openingDate } = row.original;
        if (!openingDate) {
          return <span className="text-xs text-slate-400">Not set</span>;
        }
        return (
          <div className="text-sm tabular-nums text-slate-700">
            <p>{formatMoney(openingBalance ?? 0)}</p>
            <p className="text-xs text-slate-500">
              on {new Date(openingDate).toLocaleDateString()}
            </p>
          </div>
        );
      },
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
    dataTableActionsColumn<AccountRow>((account) => (
      <AccountActions account={account} onEdit={onEdit} onSetOpening={onSetOpening} />
    )),
  ];
}
