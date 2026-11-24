"use client";

// Follows: app/dashboard/admin/financial/payments/_components/Column.tsx (catalogue row 11)
// Columns of the levy payments register: select, index, receipt, owner, amount, account, status, received, actions.

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import { Ban, Calendar, Eye, Receipt, User, Wallet } from "lucide-react";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
  EntityContextCell,
  StackedCell,
  StatusPill,
} from "@/components/ui/data-table-cells";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";
import { levyHref } from "./levy-api";
import { CANCELLED_TONE, LEVY_PAYMENT_PAID_TONE, moneyMinor, type LevyPaymentRow } from "./levy-types";

export const statusFilterFn: FilterFn<LevyPaymentRow> = (row, columnId, filterValue) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) return true;
  return row.getValue(columnId) === filterValue[0];
};

export const filterOptions: Record<string, { label: string; value: string }[]> = {
  status: [
    { label: "Paid", value: "PAID" },
    { label: "Cancelled", value: "CANCELLED" },
  ],
};

type Lookups = {
  associationId: string;
  ownerName: (personId: string) => string | null;
  methodName: (methodId: string | null) => string | null;
  /** Omitted at read_only: the Cancel action is then not offered (R9-30). */
  onCancel?: (payment: LevyPaymentRow) => void;
};

export function getLevyPaymentColumns({ associationId, ownerName, methodName, onCancel }: Lookups): ColumnDef<LevyPaymentRow>[] {
  return [
    dataTableSelectColumn<LevyPaymentRow>(),
    dataTableIndexColumn<LevyPaymentRow>(),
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
          secondary={row.original.replacesLevyPaymentId ? "Replaces a cancelled payment" : undefined}
          className="min-w-[120px]"
        />
      ),
    },
    {
      id: "owner",
      accessorFn: (row) => ownerName(row.personId) ?? "",
      header: "Owner",
      cell: ({ row }) => <EntityContextCell icon={User} title={ownerName(row.original.personId) || "—"} subtitle={null} />,
    },
    {
      accessorKey: "amountMinor",
      header: "Amount",
      cell: ({ row }) => (
        <StackedCell
          primary={<span className="text-sm font-semibold tabular-nums text-slate-900">{moneyMinor(row.original.amountMinor)}</span>}
          secondary={row.original.overpaymentMinor > 0 ? `${moneyMinor(row.original.overpaymentMinor)} held as credit` : undefined}
        />
      ),
    },
    {
      id: "method",
      accessorFn: (row) => methodName(row.paymentMethodId) ?? "",
      header: "Method",
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-1.5 text-sm text-slate-700">
          <Wallet className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          {methodName(row.original.paymentMethodId) || "—"}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      filterFn: statusFilterFn,
      cell: ({ row }) =>
        row.original.status === "CANCELLED" ? (
          <span title={row.original.cancelReason ?? undefined}>
            <StatusPill label="Cancelled" tone={CANCELLED_TONE} />
          </span>
        ) : (
          <StatusPill label="Paid" tone={LEVY_PAYMENT_PAID_TONE} />
        ),
    },
    {
      accessorKey: "paidAt",
      header: "Received",
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-slate-600">
          <Calendar className="h-3.5 w-3.5 text-slate-400" />
          {formatOwnerInvoiceDate(row.original.paidAt)}
        </span>
      ),
    },
    dataTableActionsColumn<LevyPaymentRow>((payment) => (
      <div className="flex items-center justify-end gap-1.5" data-no-row-click>
        <ActionIconBtn
          href={levyHref.payment(associationId, payment.id)}
          label="View payment"
          icon={Eye}
          className="bg-sky-500 hover:bg-sky-600"
        />
        {payment.status === "PAID" && onCancel && (
          <ActionIconBtn label="Cancel payment" icon={Ban} className="bg-red-500 hover:bg-red-600" onClick={() => onCancel(payment)} />
        )}
      </div>
    )),
  ];
}
