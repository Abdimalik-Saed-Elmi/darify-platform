"use client";

import { ColumnDef } from "@tanstack/react-table";
import { Calendar, CreditCard, Eye, User } from "lucide-react";
import {
  ActionIconBtn,
  dataTableIndexColumn,
  EntityContextCell,
  numericColMeta,
  StackedCell,
} from "@/components/ui/data-table-cells";
import { formatMoney } from "@/app/dashboard/admin/financial/_components/types";
import { InvoiceStatusDisplay } from "@/app/dashboard/admin/financial/_components/InvoiceStatusDisplay";
import { isInvoiceOverdue } from "@/app/dashboard/admin/financial/_components/types";
import {
  CHARGE_LABELS,
  UTILITY_CHARGE_TYPES,
  toChargeAmounts,
  type ChargeType,
} from "@/lib/charges";

export type RentCollectionRow = {
  id: string;
  source: "invoice" | "payment";
  invoiceNumber: string | null;
  tenant: string;
  apartment: string;
  buildingName: string;
  unitNumber: string;
  month: string;
  rentAmount: number;
  securityDepositAmount: number;
  /** Per-charge billed amounts (rent, deposit, Utility Charges) when the server sends them. */
  charges?: Partial<Record<ChargeType, number>> | null;
  /** Per-charge collected amounts when the server sends them. */
  collected?: Partial<Record<ChargeType, number>> | null;
  totalAmount: number;
  paidAmount: number;
  unpaidAmount: number;
  paymentMethod: string;
  status: string;
  date: string;
  invoiceDate: string;
};

function formatShortDate(value: string) {
  return new Date(value).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatPeriod(month: string) {
  const [y, m] = month.split("-");
  if (!y || !m) return month;
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString(undefined, {
    month: "short",
    year: "numeric",
  });
}

const shrinkColMeta = {
  headClassName: "w-[1%] whitespace-nowrap",
  cellClassName: "w-[1%] whitespace-nowrap",
};

/** Utility Charges billed on a row (0 when the server sends no per-charge data). */
export function rowUtilitiesTotal(row: RentCollectionRow): number {
  const c = toChargeAmounts(row.charges);
  if (!c) return 0;
  return Math.round(UTILITY_CHARGE_TYPES.reduce((s, t) => s + c[t], 0) * 100) / 100;
}

const utilitiesColumn: ColumnDef<RentCollectionRow> = {
  id: "utilities",
  header: "Utilities",
  cell: ({ row }) => {
    const c = toChargeAmounts(row.original.charges);
    const types = c ? UTILITY_CHARGE_TYPES.filter((t) => c[t] > 0) : [];
    if (!c || types.length === 0) {
      return <span className="text-sm text-slate-300">—</span>;
    }
    return (
      <div className="text-right">
        <div className="text-sm font-medium tabular-nums text-sky-700">
          {formatMoney(rowUtilitiesTotal(row.original))}
        </div>
        <div className="mt-0.5 text-[10px] leading-tight text-slate-500">
          {types
            .map((t) => `${CHARGE_LABELS[t]} ${formatMoney(c[t])}`)
            .join(" · ")}
        </div>
      </div>
    );
  },
  meta: numericColMeta,
};

export function getRentCollectionColumns(
  options: { showUtilities?: boolean } = {},
): ColumnDef<RentCollectionRow>[] {
  return [
    dataTableIndexColumn<RentCollectionRow>(),
    {
      accessorKey: "invoiceNumber",
      header: "Invoice",
      cell: ({ row }) => {
        const r = row.original;
        return (
          <StackedCell
            primary={r.invoiceNumber ?? "—"}
            secondary={formatShortDate(r.invoiceDate)}
            className="min-w-[120px]"
          />
        );
      },
    },
    {
      id: "tenantUnit",
      accessorFn: (row) => row.tenant,
      header: "Tenant & unit",
      cell: ({ row }) => {
        const r = row.original;
        return (
          <EntityContextCell
            icon={User}
            title={r.tenant}
            subtitle={`${r.buildingName} — ${r.unitNumber}`}
          />
        );
      },
    },
    {
      accessorKey: "month",
      header: "Period",
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-sm text-slate-600">
          {formatPeriod(row.original.month)}
        </span>
      ),
      meta: shrinkColMeta,
    },
    {
      accessorKey: "rentAmount",
      header: "Rent",
      cell: ({ row }) => (
        <span className="text-sm font-medium tabular-nums text-slate-800">
          {formatMoney(row.original.rentAmount)}
        </span>
      ),
      meta: numericColMeta,
    },
    {
      accessorKey: "securityDepositAmount",
      header: "Deposit",
      cell: ({ row }) =>
        row.original.securityDepositAmount > 0 ? (
          <span className="text-sm font-medium tabular-nums text-violet-700">
            {formatMoney(row.original.securityDepositAmount)}
          </span>
        ) : (
          <span className="text-sm text-slate-300">—</span>
        ),
      meta: numericColMeta,
    },
    ...(options.showUtilities ? [utilitiesColumn] : []),
    {
      id: "paidUnpaid",
      header: "Paid / Unpaid",
      cell: ({ row }) => (
        <div className="min-w-0 text-right">
          <div className="text-sm font-semibold tabular-nums text-emerald-700">
            {formatMoney(row.original.paidAmount)}
          </div>
          <div
            className={
              row.original.unpaidAmount > 0
                ? "mt-0.5 text-xs tabular-nums text-red-600"
                : "mt-0.5 text-xs tabular-nums text-slate-400"
            }
          >
            Unpaid {formatMoney(row.original.unpaidAmount)}
          </div>
        </div>
      ),
      meta: numericColMeta,
    },
    {
      accessorKey: "paymentMethod",
      header: "Method",
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-1.5 text-sm text-slate-500">
          {row.original.paymentMethod !== "—" && (
            <CreditCard className="size-3.5 text-slate-400" />
          )}
          {row.original.paymentMethod === "—"
            ? "—"
            : row.original.paymentMethod}
        </span>
      ),
      meta: shrinkColMeta,
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <InvoiceStatusDisplay
          status={row.original.status}
          dueDate={row.original.date}
        />
      ),
      meta: shrinkColMeta,
    },
    {
      accessorKey: "date",
      header: "Due",
      cell: ({ row }) => {
        const overdue = isInvoiceOverdue(
          row.original.status,
          row.original.date,
        );
        return (
          <span
            className={`inline-flex items-center gap-1.5 whitespace-nowrap text-sm ${
              overdue ? "font-medium text-red-700" : "text-slate-600"
            }`}
          >
            <Calendar
              className={`size-3.5 ${overdue ? "text-red-500" : "text-slate-400"}`}
            />
            {formatShortDate(row.original.date)}
          </span>
        );
      },
      meta: shrinkColMeta,
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => {
        const r = row.original;
        if (r.source !== "invoice") return null;
        return (
          <div className="flex items-center justify-end gap-1.5" data-no-row-click>
            <ActionIconBtn
              href={`/dashboard/admin/financial/invoices/${r.id}`}
              label="View invoice"
              icon={Eye}
              className="bg-sky-500 hover:bg-sky-600"
            />
            {r.unpaidAmount > 0 && (
              <ActionIconBtn
                href={`/dashboard/admin/financial/payments/record?invoiceId=${r.id}`}
                label="Record payment"
                icon={CreditCard}
                className="bg-emerald-500 hover:bg-emerald-600"
              />
            )}
          </div>
        );
      },
      meta: shrinkColMeta,
    },
  ];
}
