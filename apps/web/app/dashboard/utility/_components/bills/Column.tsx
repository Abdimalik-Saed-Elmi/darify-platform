"use client";

import Link from "next/link";
import { format } from "date-fns";
import type { ColumnDef, FilterFn } from "@tanstack/react-table";
import { CreditCard, Edit, Eye, Send, Trash2 } from "lucide-react";
import { DownloadBillPdfButton } from "@/components/pdf-html";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  StatusPill,
  stopRowClick,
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
import { cn } from "@/lib/utils";
import {
  BILL_STATUS_BADGE,
  UTILITY_TYPE_BADGE,
  formatMoney,
  isUtilityBillUnpaid,
  type UtilityBill,
  type UtilityType,
} from "../types";
import { UtilityBillReminderDialog } from "./UtilityBillReminderDialog";

export const typeFilterFn: FilterFn<UtilityBill> = (
  row,
  columnId,
  filterValue,
) => {
  const selected = filterValue as string[] | undefined;
  if (!selected?.length) return true;
  return selected.includes(String(row.getValue(columnId)));
};

/** Unpaid filter matches backend DRAFT | SENT. */
export const statusFilterFn: FilterFn<UtilityBill> = (
  row,
  columnId,
  filterValue,
) => {
  const selected = filterValue as string[] | undefined;
  if (!selected?.length) return true;
  const status = String(row.getValue(columnId));
  return selected.some((value) => {
    if (value === "UNPAID" || value === "SENT") {
      return status === "DRAFT" || status === "SENT";
    }
    return status === value;
  });
};

export const filterOptions: Record<string, { label: string; value: string }[]> =
  {
    status: [
      { label: "Unpaid", value: "UNPAID" },
      { label: "Paid", value: "PAID" },
    ],
    utilityType: [
      { label: "Electricity", value: "ELECTRICITY" },
      { label: "Water", value: "WATER" },
      { label: "Waste", value: "WASTE" },
    ],
  };

export function buildTypeFilterOptions(types: UtilityType[]) {
  const all = filterOptions.utilityType;
  if (!types.length) return all;
  return all.filter((o) => types.includes(o.value as UtilityType));
}

type BillActionsProps = {
  bill: UtilityBill;
};

function BillRowActions({ bill }: BillActionsProps) {
  const queryClient = useQueryClient();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);

  const canEdit =
    bill.status === "DRAFT" ||
    bill.status === "SENT" ||
    bill.status === "PAID";
  const canSend =
    bill.status === "DRAFT" || bill.status === "SENT";
  const canPay = isUtilityBillUnpaid(bill.status);
  const canDelete =
    bill.status === "DRAFT" ||
    bill.status === "SENT" ||
    bill.status === "PAID";
  const deleteRequiresStrongConfirm = bill.status !== "DRAFT";

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/utility/bills/${bill.id}`, {
        method: "DELETE",
      });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: "Bill cancelled" });
      await queryClient.invalidateQueries({ queryKey: ["utility-bills"] });
      await queryClient.invalidateQueries({ queryKey: ["utility-dashboard"] });
      setDeleteOpen(false);
    },
    onError: (err: Error) =>
      adminToast({
        title: "Cancel failed",
        description: err.message,
        variant: "destructive",
      }),
  });

  const payMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/utility/bills/${bill.id}/mark-paid`, {
        method: "POST",
      });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: "Payment recorded" });
      await queryClient.invalidateQueries({ queryKey: ["utility-bills"] });
      await queryClient.invalidateQueries({ queryKey: ["utility-dashboard"] });
      setPayOpen(false);
    },
    onError: (err: Error) =>
      adminToast({
        title: "Failed",
        description: err.message,
        variant: "destructive",
      }),
  });

  return (
    <>
      <div
        className="flex items-center justify-end gap-1.5"
        data-no-row-click
      >
        <ActionIconBtn
          href={`/dashboard/utility/bills/${bill.id}`}
          label="View bill"
          icon={Eye}
          className="bg-sky-500 hover:bg-sky-600"
        />
        {canEdit && (
          <ActionIconBtn
            href={`/dashboard/utility/bills/${bill.id}/edit`}
            label="Edit bill"
            icon={Edit}
            className="bg-teal-600 hover:bg-teal-700"
          />
        )}
        {canSend && (
          <ActionIconBtn
            label={bill.status === "DRAFT" ? "Send bill" : "Resend bill"}
            icon={Send}
            className="bg-emerald-600 hover:bg-emerald-700"
            onClick={() => setSendOpen(true)}
          />
        )}
        {canPay && (
          <ActionIconBtn
            label="Record payment"
            icon={CreditCard}
            className="bg-teal-700 hover:bg-teal-800"
            onClick={() => setPayOpen(true)}
          />
        )}
        <span onClick={stopRowClick} onKeyDown={stopRowClick}>
          <DownloadBillPdfButton
            bill={bill}
            iconOnly
            size="icon"
            variant="default"
            label="Download invoice"
            className="h-8 w-8 bg-indigo-500 text-white hover:bg-indigo-600"
          />
        </span>
        {canDelete && (
          <ActionIconBtn
            label="Delete bill"
            icon={Trash2}
            className="bg-red-500 hover:bg-red-600"
            onClick={() => setDeleteOpen(true)}
          />
        )}
      </div>

      <AlertDialog open={payOpen} onOpenChange={setPayOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Record payment for bill #{bill.billNumber}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              The bill will be marked as paid. Sending to the tenant first is
              optional.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={payMutation.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={payMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                payMutation.mutate();
              }}
            >
              {payMutation.isPending ? "Saving…" : "Mark paid"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteRequiresStrongConfirm
                ? `Cancel ${BILL_STATUS_BADGE[bill.status].label.toLowerCase()} bill #${bill.billNumber}?`
                : `Cancel bill #${bill.billNumber}?`}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-slate-600">
                <p>This bill will be marked as cancelled.</p>
                {deleteRequiresStrongConfirm && (
                  <p className="text-amber-800">
                    This bill is{" "}
                    <strong>
                      {BILL_STATUS_BADGE[bill.status].label.toLowerCase()}
                    </strong>
                    . Cancelling may affect tenant records.
                  </p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>
              Keep bill
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                deleteMutation.mutate();
              }}
              disabled={deleteMutation.isPending}
              className="bg-red-600 hover:bg-red-700"
            >
              {deleteMutation.isPending ? "Cancelling..." : "Cancel bill"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <UtilityBillReminderDialog
        billId={bill.id}
        open={sendOpen}
        onOpenChange={setSendOpen}
        mode="send"
      />
    </>
  );
}

export function getBillColumns(): ColumnDef<UtilityBill>[] {
  return [
    {
      accessorKey: "billNumber",
      header: "Bill #",
      cell: ({ row }) => {
        const bill = row.original;
        return (
          <div className="min-w-[100px]">
            <Link
              href={`/dashboard/utility/bills/${bill.id}`}
              className="text-sm font-semibold text-slate-900 hover:text-teal-700 hover:underline"
            >
              {bill.billNumber}
            </Link>
            <p className="truncate text-xs text-slate-500">
              {bill.utilityCompany.name}
            </p>
          </div>
        );
      },
    },
    {
      id: "utilityType",
      accessorFn: (row) => row.utilityCompany.type,
      header: "Type",
      filterFn: typeFilterFn,
      cell: ({ row }) => {
        const type = row.original.utilityCompany.type;
        const badge = UTILITY_TYPE_BADGE[type];
        return (
          <span
            className={cn(
              "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold",
              badge.tone,
            )}
          >
            {badge.label}
          </span>
        );
      },
    },
    {
      id: "unit",
      header: "Unit",
      cell: ({ row }) => {
        const unit = row.original.unit;
        const customer = row.original.utilityCustomer;
        return (
          <div>
            <p className="font-medium text-slate-900">
              {unit
                ? `${unit.building.name} — ${unit.unitNumber}`
                : customer.customerName}
            </p>
            <p className="text-xs text-slate-500">
              {customer.customerName}
              {unit ? ` · Floor ${unit.floorNumber}` : ""}
            </p>
          </div>
        );
      },
    },
    {
      accessorKey: "issueDate",
      header: "Date",
      cell: ({ row }) => (
        <span className="text-sm text-slate-700">
          {format(new Date(row.original.issueDate), "dd MMM yyyy")}
        </span>
      ),
    },
    {
      accessorKey: "totalAmount",
      header: "Total",
      cell: ({ row }) => (
        <span className="font-semibold tabular-nums text-slate-900">
          {formatMoney(row.original.totalAmount)}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      filterFn: statusFilterFn,
      cell: ({ row }) => {
        const b = BILL_STATUS_BADGE[row.original.status];
        return <StatusPill label={b.label} tone={b.tone} />;
      },
    },
    dataTableActionsColumn<UtilityBill>((bill) => (
      <BillRowActions bill={bill} />
    )),
  ];
}

/** @deprecated Use getBillColumns() from BillList */
export const billColumns: ColumnDef<UtilityBill>[] = getBillColumns();
