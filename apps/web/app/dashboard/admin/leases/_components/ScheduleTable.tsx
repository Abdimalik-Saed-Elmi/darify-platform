"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Pencil, Trash2, Ban } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateLeaseRelatedCaches } from "@/lib/admin-query-invalidation";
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
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import Link from "@/lib/portal-link";
import { InvoiceStatusDisplay } from "../../financial/_components/InvoiceStatusDisplay";
import type { RentScheduleRow } from "./types";
import {
  RENT_SCHEDULE_STATUS_LABELS,
  formatCurrency,
  formatDate,
  scheduleStatusTone,
} from "./types";
import { DateInput } from "@/components/ui/date-input";

type Props = {
  leaseId: string;
  currency: string;
  rows: RentScheduleRow[];
};

export function ScheduleTable({ leaseId, currency, rows }: Props) {
  const queryClient = useQueryClient();
  const [waiveId, setWaiveId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [editRow, setEditRow] = useState<RentScheduleRow | null>(null);
  const [editDue, setEditDue] = useState("");
  const [editExpected, setEditExpected] = useState("");
  const [editNotes, setEditNotes] = useState("");

  const invalidate = async () => {
    await invalidateLeaseRelatedCaches(queryClient);
  };

  const waiveMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(`/api/v1/admin/rent-schedules/${id}`, {
        method: "PUT",
        body: JSON.stringify({ status: "WAIVED" }),
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to update");
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Schedule waived" });
      setWaiveId(null);
      await invalidate();
    },
    onError: (e: Error) => {
      adminToast({
        title: "Error",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(`/api/v1/admin/rent-schedules/${id}`, {
        method: "DELETE",
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to delete");
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Schedule removed" });
      setDeleteId(null);
      await invalidate();
    },
    onError: (e: Error) => {
      adminToast({
        title: "Cannot delete",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!editRow) return;
      const res = await apiFetch(`/api/v1/admin/rent-schedules/${editRow.id}`, {
        method: "PUT",
        body: JSON.stringify({
          dueDate: new Date(editDue).toISOString(),
          expectedAmount: Number(editExpected),
          notes: editNotes.trim() || undefined,
        }),
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Update failed");
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Schedule updated" });
      setEditRow(null);
      await invalidate();
    },
    onError: (e: Error) => {
      adminToast({
        title: "Update failed",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  function openEdit(r: RentScheduleRow) {
    setEditRow(r);
    setEditDue(r.dueDate.slice(0, 10));
    setEditExpected(String(r.expectedAmount));
    setEditNotes(r.notes || "");
  }

  return (
    <>
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-3 py-2">Period</th>
              <th className="px-3 py-2">Due</th>
              <th className="px-3 py-2">Expected</th>
              <th className="px-3 py-2">Paid</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Invoice</th>
              <th className="px-3 py-2 w-10" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-slate-100">
                <td className="px-3 py-2">
                  {formatDate(r.periodStartDate)} — {formatDate(r.periodEndDate)}
                </td>
                <td className="px-3 py-2">{formatDate(r.dueDate)}</td>
                <td className="px-3 py-2">
                  {formatCurrency(r.expectedAmount, currency)}
                </td>
                <td className="px-3 py-2">
                  {formatCurrency(r.paidAmount, currency)}
                </td>
                <td className="px-3 py-2">
                  <span
                    className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${scheduleStatusTone(r.status)}`}
                  >
                    {RENT_SCHEDULE_STATUS_LABELS[r.status]}
                  </span>
                </td>
                <td className="px-3 py-2">
                  <ScheduleInvoiceCell invoice={r.invoice} />
                </td>
                <td className="px-3 py-2">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {r.status !== "WAIVED" && r.status !== "PAID" ? (
                        <DropdownMenuItem onClick={() => setWaiveId(r.id)}>
                          <Ban className="mr-2 h-4 w-4" />
                          Mark waived
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuItem onClick={() => openEdit(r)}>
                        <Pencil className="mr-2 h-4 w-4" />
                        Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-rose-600"
                        onClick={() => setDeleteId(r.id)}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <AlertDialog open={!!waiveId} onOpenChange={() => setWaiveId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Waive schedule?</AlertDialogTitle>
            <AlertDialogDescription>
              Marks this period as waived. You can still edit notes later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex gap-2">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => waiveId && waiveMutation.mutate(waiveId)}
            >
              Waive
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete schedule row?</AlertDialogTitle>
            <AlertDialogDescription>
              Not allowed once this period has been paid through its invoice.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex gap-2">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              onClick={() => deleteId && deleteMutation.mutate(deleteId)}
            >
              Delete
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!editRow} onOpenChange={() => setEditRow(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit schedule</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="space-y-2">
              <Label>Due date</Label>
              <DateInput
                value={editDue}
                onChange={(e) => setEditDue(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Expected amount</Label>
              <Input
                type="number"
                step="0.01"
                value={editExpected}
                onChange={(e) => setEditExpected(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Notes</Label>
              <Textarea
                rows={2}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
              />
            </div>
            <p className="text-xs text-slate-500">
              Changing amounts or dates is blocked once this period has been
              paid through its invoice.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditRow(null)}>
              Cancel
            </Button>
            <Button
              disabled={updateMutation.isPending}
              onClick={() => updateMutation.mutate()}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * The Invoice covering a Rent Schedule period (number + status, linked), or a
 * "Not yet invoiced" badge. Rent Schedules are view-only — payments are
 * recorded against the Invoice, never the schedule.
 */
export function ScheduleInvoiceCell({
  invoice,
}: {
  invoice: RentScheduleRow["invoice"];
}) {
  if (!invoice) {
    return (
      <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-200">
        Not yet invoiced
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Link
        href={`/dashboard/admin/financial/invoices/${invoice.id}`}
        className="font-mono text-xs font-medium text-primary hover:underline"
      >
        {invoice.invoiceNumber}
      </Link>
      <InvoiceStatusDisplay status={invoice.status} showOverdueBadge={false} />
    </span>
  );
}
