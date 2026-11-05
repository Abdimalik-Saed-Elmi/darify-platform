"use client";

import { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  Building2,
  Calendar,
  Edit,
  Eye,
  Receipt,
  Ban,
  Loader2,
  Tag,
  Trash2,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CancelWithReasonDialog } from "@/components/cancel-with-reason-dialog";
import Link from "@/lib/portal-link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateExpenseRelatedCaches } from "@/lib/admin-query-invalidation";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
  NaCell,
} from "@/components/ui/data-table-cells";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ExpenseRow } from "../../_components/types";
import { formatMoney } from "../../_components/types";
import { CurrencyIcon } from "@/components/ui/currency-icon";

type ExpenseActionsProps = {
  expense: ExpenseRow;
};

function ExpenseActions({ expense }: ExpenseActionsProps) {
  const queryClient = useQueryClient();
  const [showView, setShowView] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const deleteMutation = useMutation({
    mutationFn: async (reason: string) => {
      const res = await apiFetch(`/api/v1/admin/expenses/${expense.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to cancel expense");
      }
    },
    onSuccess: async () => {
      adminToast({
        title: "Expense cancelled",
        description: `${expense.title} stays on record as Cancelled.`,
      });
      await invalidateExpenseRelatedCaches(queryClient);
      setShowDeleteDialog(false);
    },
    onError: (error: Error) => {
      adminToast({
        title: "Cannot cancel",
        description: error.message || "Failed to cancel expense",
        variant: "destructive",
      });
    },
  });

  // Deleting for good is offered only where the books are not touched: a
  // cancelled expense, or an old one that never moved money. The server checks.
  const canDeleteForGood = !!expense.cancelledAt || !expense.account;
  const [showPermanent, setShowPermanent] = useState(false);
  const permanentMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/admin/expenses/${expense.id}/permanent`, { method: "DELETE" });
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to delete expense");
    },
    onSuccess: async () => {
      adminToast({ title: "Expense deleted permanently", description: expense.title });
      await invalidateExpenseRelatedCaches(queryClient);
      setShowPermanent(false);
    },
    onError: (error: Error) =>
      adminToast({ title: "Cannot delete", description: error.message, variant: "destructive" }),
  });

  const formattedDate = new Date(expense.expenseDate ?? expense.createdAt).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  return (
    <>
      <div className="flex items-center justify-end gap-1.5">
        <ActionIconBtn
          label="View expense"
          icon={Eye}
          className="bg-sky-500 hover:bg-sky-600"
          onClick={() => setShowView(true)}
        />
        {!expense.cancelledAt && (
          <>
            <ActionIconBtn
              href={`/dashboard/admin/financial/expenses/${expense.id}/edit`}
              label="Edit expense"
              icon={Edit}
              className="bg-orange-500 hover:bg-orange-600"
            />
            <ActionIconBtn
              label="Cancel expense"
              icon={Ban}
              className="bg-red-500 hover:bg-red-600"
              onClick={() => setShowDeleteDialog(true)}
            />
          </>
        )}
        {canDeleteForGood ? (
          <ActionIconBtn
            label="Delete permanently"
            icon={Trash2}
            className="bg-rose-700 hover:bg-rose-800"
            onClick={() => setShowPermanent(true)}
          />
        ) : null}
      </div>

      <Dialog open={showPermanent} onOpenChange={setShowPermanent}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete “{expense.title}” permanently?</DialogTitle>
            <DialogDescription>
              {expense.cancelledAt
                ? "It was cancelled, so its money is already back. It disappears from the expense list; the Cash & Bank statement and the books keep the cancelled entry and its reversal."
                : "It never moved money (no Cash & Bank Account), so the books are not affected. It disappears from the expense list."}{" "}
              This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowPermanent(false)}>
              Keep it
            </Button>
            <Button variant="destructive" onClick={() => permanentMutation.mutate()} disabled={permanentMutation.isPending}>
              {permanentMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Delete permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showView} onOpenChange={setShowView}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Receipt className="h-5 w-5 text-slate-500" />
              {expense.title}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Amount</span>
              <span className="font-semibold text-slate-900">
                {formatMoney(expense.amount)}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Category</span>
              <span className="text-slate-900">{expense.category.name}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Cash & Bank Account</span>
              <span className="text-slate-900">
                {expense.account?.name ?? "—"}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Building</span>
              <span className="text-slate-900">
                {expense.building?.name ?? "Company-wide"}
                {expense.unit ? ` · Unit ${expense.unit.unitNumber}` : ""}
              </span>
            </div>
            {expense.isOwnerChargeable ? (
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Owner charge</span>
                <span className="text-slate-900">Charged to the unit owner</span>
              </div>
            ) : null}
            {expense.maintenanceRequest ? (
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Maintenance request</span>
                <span className="text-right text-slate-900">
                  {expense.maintenanceRequest.title}
                </span>
              </div>
            ) : null}
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Date</span>
              <span className="text-slate-900">{formattedDate}</span>
            </div>
            {expense.cancelledAt ? (
              <div className="rounded-lg border border-rose-100 bg-rose-50 p-3 text-rose-800">
                <p className="text-xs font-medium uppercase tracking-wider">Cancelled</p>
                <p className="mt-1">{expense.cancelReason ?? "—"}</p>
              </div>
            ) : null}
            {expense.description ? (
              <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  Notes
                </p>
                <p className="mt-1 text-slate-700">{expense.description}</p>
              </div>
            ) : null}
            <div className="flex justify-end pt-2">
              <Link
                href={`/dashboard/admin/financial/expenses/${expense.id}/edit`}
                className="text-sm font-medium text-sky-600 hover:text-sky-700 hover:underline"
              >
                Edit expense
              </Link>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <CancelWithReasonDialog
        open={showDeleteDialog}
        onOpenChange={setShowDeleteDialog}
        title={`Cancel expense “${expense.title}”?`}
        description={
          <p>
            {formatMoney(expense.amount)}
            {expense.account ? ` goes back to ${expense.account.name}` : " is undone"}
            {expense.isOwnerChargeable ? " and the Owner Charge is reversed" : ""}. The expense
            stays on record as Cancelled with your reason.
          </p>
        }
        confirmLabel="Cancel expense"
        pending={deleteMutation.isPending}
        onConfirm={(reason) => deleteMutation.mutate(reason)}
      />
    </>
  );
}

export const columns: ColumnDef<ExpenseRow>[] = [
  dataTableSelectColumn<ExpenseRow>(),
  dataTableIndexColumn<ExpenseRow>(),
  {
    accessorKey: "title",
    header: "Description",
    cell: ({ row }) => {
      const e = row.original;
      return (
        <div className="flex min-w-[160px] items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
            <Receipt className="h-4 w-4 text-slate-400" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">
              {e.title}
              {e.cancelledAt ? (
                <span
                  title={e.cancelReason ?? undefined}
                  className="ml-2 rounded-full bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700 ring-1 ring-rose-600/15"
                >
                  Cancelled
                </span>
              ) : null}
            </p>
            {e.description ? (
              <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                {e.description}
              </p>
            ) : null}
          </div>
        </div>
      );
    },
  },
  {
    id: "category",
    accessorFn: (row) => row.category.name,
    header: "Category",
    cell: ({ row }) => (
      <span className="inline-flex items-center gap-1.5 text-sm text-slate-700">
        <Tag className="h-3.5 w-3.5 text-orange-500" />
        {row.original.category.name}
      </span>
    ),
  },
  {
    accessorKey: "amount",
    header: "Amount",
    cell: ({ row }) => (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
        <CurrencyIcon className="h-3.5 w-3.5 text-slate-400" />
        {formatMoney(row.original.amount).replace(/^\$/, "")}
      </span>
    ),
  },
  {
    id: "account",
    accessorFn: (row) => row.account?.name ?? "",
    header: "Cash & Bank Account",
    cell: ({ row }) => {
      const account = row.original.account;
      if (!account) return <NaCell />;
      return (
        <span className="inline-flex items-center gap-1.5 text-sm text-slate-700">
          <Wallet className="h-3.5 w-3.5 text-slate-400" />
          {account.name}
        </span>
      );
    },
  },
  {
    id: "building",
    accessorFn: (row) => row.building?.name ?? "",
    header: "Building",
    cell: ({ row }) => {
      const { building, unit, isOwnerChargeable } = row.original;
      if (!building) {
        return <span className="text-sm text-slate-400">Company-wide</span>;
      }
      return (
        <div className="max-w-[180px]">
          <span className="inline-flex max-w-full items-center gap-1.5 truncate text-sm text-slate-700">
            <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate">
              {building.name}
              {unit ? ` · ${unit.unitNumber}` : ""}
            </span>
          </span>
          {isOwnerChargeable ? (
            <p className="mt-0.5 text-xs font-medium text-amber-700">
              Owner charge
            </p>
          ) : null}
        </div>
      );
    },
  },
  {
    accessorKey: "createdAt",
    header: "Date",
    cell: ({ row }) => (
      <span className="inline-flex items-center gap-1.5 text-sm text-slate-600">
        <Calendar className="h-3.5 w-3.5 text-slate-400" />
        {new Date(row.original.expenseDate ?? row.original.createdAt).toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        })}
      </span>
    ),
  },
  dataTableActionsColumn<ExpenseRow>((expense) => (
    <ExpenseActions expense={expense} />
  )),
];
