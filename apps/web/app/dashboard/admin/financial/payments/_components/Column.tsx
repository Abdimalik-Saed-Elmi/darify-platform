"use client";

import { useState } from "react";
import { ColumnDef, FilterFn } from "@tanstack/react-table";
import {
  Calendar,
  CreditCard,
  Eye,
  Receipt,
  Ban,
  Send,
  User,
} from "lucide-react";
import { ReceiptSendDialog } from "../../_components/ReceiptSendDialog";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
  EntityContextCell,
  StackedCell,
  StatusPill,
} from "@/components/ui/data-table-cells";
import type { FinancialPaymentRow } from "../../_components/types";
import {
  CANCELLED_TONE,
  formatMoney,
  PAYMENT_STATUS_LABELS,
  paymentStatusTone,
} from "../../_components/types";

export const statusFilterFn: FilterFn<FinancialPaymentRow> = (
  row,
  columnId,
  filterValue,
) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) {
    return true;
  }
  return row.getValue(columnId) === filterValue[0];
};

export const filterOptions: Record<string, { label: string; value: string }[]> =
  {
    status: [
      { label: "Paid", value: "PAID" },
      { label: "Partial", value: "PARTIAL" },
      { label: "Refunded", value: "REFUNDED" },
    ],
  };

function SendReceiptActionBtn({ paymentId }: { paymentId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ActionIconBtn
        label="Send receipt"
        icon={Send}
        className="bg-teal-500 hover:bg-teal-600"
        onClick={() => setOpen(true)}
      />
      <ReceiptSendDialog
        paymentId={paymentId}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}

type PaymentActionsProps = {
  payment: FinancialPaymentRow;
  onDelete: (payment: FinancialPaymentRow) => void;
};

function PaymentActions({ payment, onDelete }: PaymentActionsProps) {
  const detailHref = `/dashboard/admin/financial/payments/${payment.id}`;
  const isGatewayLocked =
    !!payment.gatewayReference && payment.status !== "REFUNDED";
  const canCancel = !isGatewayLocked && !payment.isCancelled;

  return (
    <div className="flex items-center justify-end gap-1.5" data-no-row-click>
      <ActionIconBtn
        href={detailHref}
        label="View payment"
        icon={Eye}
        className="bg-sky-500 hover:bg-sky-600"
      />
      <SendReceiptActionBtn paymentId={payment.id} />
      {canCancel && (
        <ActionIconBtn
          label="Cancel payment"
          icon={Ban}
          className="bg-red-500 hover:bg-red-600"
          onClick={() => onDelete(payment)}
        />
      )}
    </div>
  );
}

export function getPaymentColumns(
  onDelete: (payment: FinancialPaymentRow) => void,
): ColumnDef<FinancialPaymentRow>[] {
  return [
    dataTableSelectColumn<FinancialPaymentRow>(),
    dataTableIndexColumn<FinancialPaymentRow>(),
    {
      accessorKey: "receiptNumber",
      header: "Receipt",
      cell: ({ row }) => (
        <StackedCell
          primary={
            <span className="inline-flex items-center gap-1.5 font-mono text-xs">
              <Receipt className="h-3.5 w-3.5 text-slate-400" />
              {row.original.receiptNumber}
            </span>
          }
          secondary={row.original.paymentMonth}
          className="min-w-[120px]"
        />
      ),
    },
    {
      id: "tenantUnit",
      accessorFn: (row) => row.tenant.displayName ?? "",
      header: "Tenant & unit",
      cell: ({ row }) => {
        const unit = row.original.unit;
        return (
          <EntityContextCell
            icon={User}
            title={row.original.tenant.displayName || "—"}
            subtitle={
              unit ? `${unit.building.name} — ${unit.unitNumber}` : null
            }
          />
        );
      },
    },
    {
      accessorKey: "amount",
      header: "Amount",
      cell: ({ row }) => (
        <span className="text-sm font-semibold tabular-nums text-slate-900">
          {formatMoney(row.original.amount)}
        </span>
      ),
    },
    {
      id: "methodAccount",
      accessorFn: (row) => row.paymentMethod.name,
      header: "Method / Acct",
      cell: ({ row }) => (
        <StackedCell
          primary={
            <span className="inline-flex items-center gap-1.5">
              <CreditCard className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              {row.original.paymentMethod.name}
            </span>
          }
          secondary={row.original.account.name}
        />
      ),
    },
    {
      id: "ownerAccount",
      header: "Owner account",
      cell: ({ row }) => {
        const oa = row.original.ownerAccount;
        if (!oa) return <span className="text-sm text-slate-400">—</span>;
        return (
          <StackedCell
            primary={oa.owner.name}
            secondary={`Net ${formatMoney(oa.netAmount)}`}
          />
        );
      },
    },
    {
      accessorKey: "status",
      header: "Status",
      filterFn: statusFilterFn,
      cell: ({ row }) => {
        const st = row.original.status;
        if (row.original.isCancelled) {
          return (
            <span title={row.original.cancelReason ?? undefined}>
              <StatusPill label="Cancelled" tone={CANCELLED_TONE} />
            </span>
          );
        }
        return (
          <StatusPill
            label={PAYMENT_STATUS_LABELS[st]}
            tone={paymentStatusTone(st)}
          />
        );
      },
    },
    {
      accessorKey: "paidAt",
      header: "Received",
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-slate-600">
          <Calendar className="h-3.5 w-3.5 text-slate-400" />
          {new Date(row.original.paidAt).toLocaleDateString("en-GB", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
          })}
        </span>
      ),
    },
    dataTableActionsColumn<FinancialPaymentRow>((payment) => (
      <PaymentActions payment={payment} onDelete={onDelete} />
    )),
  ];
}
