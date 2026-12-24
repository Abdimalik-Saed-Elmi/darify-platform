"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Ban, Calendar, CreditCard, Eye, FileText, Send, UserRound } from "lucide-react";

import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableCreatedAtColumn,
  dataTableIndexColumn,
  EntityContextCell,
  MoneyPairCell,
  StackedCell,
  StatusPill,
  stopRowClick,
} from "@/components/ui/data-table-cells";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  OWNER_INVOICE_STATUS_LABELS,
  OWNER_INVOICE_STATUS_TONES,
  formatOwnerInvoiceDate,
  formatPeriodMonth,
  isPartOfOwnerInvoice,
  ownerInvoiceMoney,
  unitCountLabel,
  type OwnerInvoiceRow,
} from "@/lib/owner-invoices";
import { OwnerInvoiceRowPdfButton } from "./OwnerInvoiceRowPdfButton";

export function OwnerInvoiceStatusPill({ row }: { row: Pick<OwnerInvoiceRow, "status" | "isOverdue"> }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <StatusPill
        label={OWNER_INVOICE_STATUS_LABELS[row.status] ?? row.status}
        tone={OWNER_INVOICE_STATUS_TONES[row.status] ?? OWNER_INVOICE_STATUS_TONES.PENDING}
      />
      {row.isOverdue && row.status !== "OVERDUE" && (
        <StatusPill label="Overdue" tone={OWNER_INVOICE_STATUS_TONES.OVERDUE} />
      )}
    </span>
  );
}

/** Row actions that open a dialog owned by the table (never inside the row — portals bubble row clicks). */
export type OwnerInvoiceRowAction = "preview" | "send" | "pay" | "cancel";

export function ownerInvoiceCan(row: Pick<OwnerInvoiceRow, "status" | "balance">) {
  // Part of an invoice is only read: the server refuses its payment and cancelling, and its PDF would not be the invoice.
  const closed = row.status === "CANCELLED" || isPartOfOwnerInvoice(row);
  return {
    send: !closed,
    pay: !closed && row.status !== "PAID" && (row.balance ?? 0) > 0,
    cancel: !closed && row.status !== "PAID",
  };
}

function OwnerInvoiceActions({
  invoice,
  readOnly,
  detailHref,
  onAction,
}: {
  invoice: OwnerInvoiceRow;
  readOnly: boolean;
  detailHref: (id: string) => string;
  onAction: (action: OwnerInvoiceRowAction, row: OwnerInvoiceRow) => void;
}) {
  const can = ownerInvoiceCan(invoice);
  return (
    <div className="flex items-center justify-end gap-1.5" data-no-row-click>
      <ActionIconBtn
        href={detailHref(invoice.id)}
        label="View owner invoice"
        icon={Eye}
        className="bg-sky-500 hover:bg-sky-600"
      />
      <ActionIconBtn
        label="Preview invoice"
        icon={FileText}
        className="bg-violet-500 hover:bg-violet-600"
        onClick={() => onAction("preview", invoice)}
      />
      <span onClick={stopRowClick} onKeyDown={stopRowClick}>
        <OwnerInvoiceRowPdfButton invoiceId={invoice.id} readOnly={readOnly} />
      </span>
      {!readOnly && can.send && (
        <ActionIconBtn
          label="Send to owner"
          icon={Send}
          className="bg-amber-500 hover:bg-amber-600"
          onClick={() => onAction("send", invoice)}
        />
      )}
      {!readOnly && can.pay && (
        <ActionIconBtn
          label="Record payment"
          icon={CreditCard}
          className="bg-emerald-500 hover:bg-emerald-600"
          onClick={() => onAction("pay", invoice)}
        />
      )}
      {!readOnly && can.cancel && (
        <ActionIconBtn
          label="Cancel owner invoice"
          icon={Ban}
          className="bg-red-500 hover:bg-red-600"
          onClick={() => onAction("cancel", invoice)}
        />
      )}
    </div>
  );
}

/**
 * Owner Invoice list columns — same cells as tenant Invoices (index, stacked
 * number/date, entity context, money pair, status, due, actions).
 */
export function getOwnerInvoiceColumns({
  hideOwner = false,
  readOnly = false,
  detailHref,
  onAction,
}: {
  hideOwner?: boolean;
  readOnly?: boolean;
  detailHref: (id: string) => string;
  onAction: (action: OwnerInvoiceRowAction, row: OwnerInvoiceRow) => void;
}): ColumnDef<OwnerInvoiceRow>[] {
  const cols: ColumnDef<OwnerInvoiceRow>[] = [
    dataTableIndexColumn<OwnerInvoiceRow>(),
    {
      accessorKey: "invoiceNumber",
      header: "Invoice",
      cell: ({ row }) => (
        <StackedCell
          primary={<span className="font-mono text-[13px]">{row.original.invoiceNumber}</span>}
          secondary={formatOwnerInvoiceDate(row.original.invoiceDate)}
          className="min-w-[120px]"
        />
      ),
    },
  ];
  if (!hideOwner) {
    cols.push({
      id: "owner",
      accessorFn: (row) => row.owner.name,
      header: "Owner",
      cell: ({ row }) => (
        <EntityContextCell
          icon={UserRound}
          title={row.original.owner.name}
          subtitle={row.original.owner.phone || row.original.owner.email}
        />
      ),
    });
  }
  cols.push(
    {
      id: "period",
      accessorKey: "periodStart",
      header: "Period",
      cell: ({ row }) => (
        <StackedCell
          className="whitespace-nowrap"
          primary={formatPeriodMonth(row.original.periodStart)}
          secondary={unitCountLabel(row.original.unitCount)}
        />
      ),
    },
    {
      id: "amounts",
      accessorKey: "totalAmount",
      header: "Total / Bal",
      cell: ({ row }) => (
        <MoneyPairCell
          primary={formatMoney(row.original.totalAmount)}
          secondary={ownerInvoiceMoney(row.original.balance)}
          className={cn(row.original.status === "CANCELLED" && "opacity-60")}
        />
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => <OwnerInvoiceStatusPill row={row.original} />,
    },
    {
      accessorKey: "dueDate",
      header: "Due",
      cell: ({ row }) => {
        const overdue = row.original.isOverdue;
        return (
          <span
            className={cn(
              "inline-flex items-center gap-1.5 whitespace-nowrap text-sm",
              overdue ? "font-medium text-red-700" : "text-slate-600",
            )}
          >
            <Calendar className={cn("h-3.5 w-3.5", overdue ? "text-red-500" : "text-slate-400")} />
            {formatOwnerInvoiceDate(row.original.dueDate)}
          </span>
        );
      },
    },
    dataTableCreatedAtColumn<OwnerInvoiceRow>(),
    dataTableActionsColumn<OwnerInvoiceRow>((invoice) => (
      <OwnerInvoiceActions
        invoice={invoice}
        readOnly={readOnly}
        detailHref={detailHref}
        onAction={onAction}
      />
    )),
  );
  return cols;
}
