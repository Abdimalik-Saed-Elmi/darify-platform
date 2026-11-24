"use client";

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import {
  Bell,
  Calendar,
  CreditCard,
  Eye,
  Pencil,
  Trash2,
  User,
} from "lucide-react";
import { DownloadInvoicePdfButton } from "@/components/pdf-html";
import { useRouter } from "@/lib/portal-nav";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
  EntityContextCell,
  MoneyPairCell,
  StackedCell,
  stopRowClick,
} from "@/components/ui/data-table-cells";
import type { InvoiceRow } from "../../_components/types";
import {
  INVOICE_FILTER_STATUS_OPTIONS,
  formatMoney,
  isInvoiceOverdue,
} from "../../_components/types";
import { InvoiceStatusDisplay } from "../../_components/InvoiceStatusDisplay";
import { invoicePeriodSummary } from "@/lib/billing-period";

function formatShortDate(value: string) {
  return new Date(value).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export const statusFilterFn: FilterFn<InvoiceRow> = (
  row,
  columnId,
  filterValue,
) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) {
    return true;
  }
  const selected = filterValue[0];
  const status = row.getValue(columnId) as InvoiceRow["status"];
  if (selected === "UNPAID") {
    return status === "PENDING" || status === "OVERDUE";
  }
  if (selected === "PAID_OR_PARTIAL") {
    return status === "PAID" || status === "PARTIALLY_PAID";
  }
  return status === selected;
};

export const filterOptions: Record<string, { label: string; value: string }[]> = {
  status: INVOICE_FILTER_STATUS_OPTIONS.map((o) => ({
    label: o.label,
    value: o.value,
  })),
};

type InvoiceActionsProps = {
  invoice: InvoiceRow;
  onReminder: (id: string) => void;
};

function InvoiceActions({ invoice, onReminder }: InvoiceActionsProps) {
  const router = useRouter();
  const canPay =
    invoice.status !== "PAID" && invoice.status !== "CANCELLED";
  const canRemind = canPay;
  const canEdit = invoice.status !== "CANCELLED";

  return (
    <div className="flex items-center justify-end gap-1.5" data-no-row-click>
      <ActionIconBtn
        href={`/dashboard/admin/financial/invoices/${invoice.id}`}
        label="View invoice"
        icon={Eye}
        className="bg-sky-500 hover:bg-sky-600"
      />
      {canEdit && (
        <ActionIconBtn
          href={`/dashboard/admin/financial/invoices/${invoice.id}/edit`}
          label="Edit invoice"
          icon={Pencil}
          className="bg-violet-500 hover:bg-violet-600"
        />
      )}
      <span onClick={stopRowClick} onKeyDown={stopRowClick}>
        <DownloadInvoicePdfButton
          invoice={invoice}
          iconOnly
          size="icon"
          variant="default"
          label="Download PDF"
          className="h-8 w-8 bg-indigo-500 text-white hover:bg-indigo-600"
        />
      </span>
      {canRemind && (
        <ActionIconBtn
          label="Send reminder"
          icon={Bell}
          className="bg-amber-500 hover:bg-amber-600"
          onClick={() => onReminder(invoice.id)}
        />
      )}
      {canPay && (
        <ActionIconBtn
          label="Record payment"
          icon={CreditCard}
          className="bg-emerald-500 hover:bg-emerald-600"
          onClick={() =>
            router.push(
              `/dashboard/admin/financial/payments/record?invoiceId=${invoice.id}`,
            )
          }
        />
      )}
    </div>
  );
}

/**
 * THERE IS NO DELETE ACTION ON A ROW ANY MORE (the owner, 16 November 2026, 18:45): the API refuses
 * every invoice delete, and "a control that cannot work is worse than no control". Cancelling is the
 * door, and since this morning it asks why.
 */
export function getInvoiceColumns(onReminder: (id: string) => void): ColumnDef<InvoiceRow>[] {
  return [
    dataTableSelectColumn<InvoiceRow>(),
    dataTableIndexColumn<InvoiceRow>(),
    {
      accessorKey: "invoiceNumber",
      header: "Invoice",
      cell: ({ row }) => {
        const inv = row.original;
        return (
          <StackedCell
            primary={inv.invoiceNumber}
            secondary={formatShortDate(inv.invoiceDate)}
            className="min-w-[120px]"
          />
        );
      },
    },
    {
      id: "tenantUnit",
      accessorFn: (row) => row.tenant.displayName ?? "",
      header: "Tenant & unit",
      cell: ({ row }) => {
        const inv = row.original;
        return (
          <EntityContextCell
            icon={User}
            title={inv.tenant.displayName || "—"}
            subtitle={`${inv.unit.building.name} — ${inv.unit.unitNumber}`}
          />
        );
      },
    },
    {
      id: "amounts",
      accessorKey: "totalAmount",
      header: "Total / Bal",
      cell: ({ row }) => (
        <MoneyPairCell
          primary={formatMoney(row.original.totalAmount)}
          secondary={formatMoney(row.original.balance)}
        />
      ),
    },
    {
      id: "period",
      accessorKey: "periodStartDate",
      header: "Period",
      cell: ({ row }) => {
        // One line per Billing Period: "Rent Sep 2026" / "Utilities Aug 2026".
        const parts = invoicePeriodSummary(row.original);
        return (
          <div className="min-w-[120px] space-y-0.5 text-sm">
            {parts.map((p) => (
              <p key={p.label} className="whitespace-nowrap">
                {parts.length > 1 && (
                  <span className="mr-1 text-xs text-slate-500">{p.label}</span>
                )}
                <span className="text-slate-700">{p.period}</span>
              </p>
            ))}
          </div>
        );
      },
    },
    {
      accessorKey: "status",
      header: "Status",
      filterFn: statusFilterFn,
      cell: ({ row }) => (
        <InvoiceStatusDisplay
          status={row.original.status}
          dueDate={row.original.dueDate}
        />
      ),
    },
    {
      accessorKey: "dueDate",
      header: "Due",
      cell: ({ row }) => {
        const overdue = isInvoiceOverdue(
          row.original.status,
          row.original.dueDate,
        );
        return (
          <span
            className={`inline-flex items-center gap-1.5 whitespace-nowrap text-sm ${
              overdue ? "font-medium text-red-700" : "text-slate-600"
            }`}
          >
            <Calendar
              className={`h-3.5 w-3.5 ${overdue ? "text-red-500" : "text-slate-400"}`}
            />
            {formatShortDate(row.original.dueDate)}
          </span>
        );
      },
    },
    /*
     * THE UPDATED COLUMN IS GONE (Phase 7.4a, 17 November 2026).
     *
     * He ruled it cut from the five money tables, and it was reported to him as cut. It was not: four
     * of the five were done, and this one still DECLARED it explicitly. `dateColumns={false}` on the
     * list does not help - that flag only stops the shared table ADDING date columns of its own
     * (`components/ui/data-table.tsx:211` returns the columns exactly as passed), so a column declared
     * here renders regardless. About 92px of width, on the widest money table in the product.
     *
     * Found by reading Phase 7 against the source rather than against the report that closed it.
     */
    dataTableActionsColumn<InvoiceRow>((invoice) => (
      <InvoiceActions invoice={invoice} onReminder={onReminder} />
    )),
  ];
}

export const columns: ColumnDef<InvoiceRow>[] = getInvoiceColumns(() => {});
