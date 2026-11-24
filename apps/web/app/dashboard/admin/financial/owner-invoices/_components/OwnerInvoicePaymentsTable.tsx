"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertTriangle, Ban, CircleDollarSign, Eye, Send, UserRound } from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTablePaginationControls } from "@/components/ui/data-table-pagination";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import {
  ActionIconBtn,
  EntityContextCell,
  MoneyPairCell,
  StackedCell,
  StatusPill,
  dataTableActionsColumn,
  dataTableIndexColumn,
  stopRowClick,
} from "@/components/ui/data-table-cells";
import { DownloadOwnerReceiptPdfButton } from "@/components/pdf-html/DownloadOwnerReceiptPdfButton";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  OWNER_INVOICE_API,
  formatOwnerInvoiceDate,
  formatPeriodMonth,
  ownerInvoiceKeys,
  paymentSourceLabel,
  type OwnerInvoicePayment,
} from "@/lib/owner-invoices";
import { CancelWithReasonDialog } from "./OwnerInvoiceDialogs";
import { OwnerSendDialog } from "./OwnerSendDialog";

const PAGE_SIZE = 10;

const DEFAULT_INVOICE_HREF = (id: string) => `/dashboard/admin/financial/owner-invoices/${id}`;

export function PaymentSourcePill({ payment }: { payment: OwnerInvoicePayment }) {
  return payment.source === "OWNER_BALANCE" ? (
    <StatusPill
      label="Paid from balance"
      tone="bg-violet-50 text-violet-800 ring-1 ring-violet-600/15"
    />
  ) : (
    <StatusPill
      label={paymentSourceLabel(payment)}
      tone="bg-slate-100 text-slate-700 ring-1 ring-slate-400/15"
    />
  );
}

export function OwnerPaymentStatusPill({ payment }: { payment: OwnerInvoicePayment }) {
  return payment.isCancelled ? (
    <span title={payment.cancelReason ?? undefined}>
      <StatusPill label="Cancelled" tone="bg-slate-100 text-slate-500 ring-1 ring-slate-400/15" />
    </span>
  ) : (
    <StatusPill label="Received" tone="bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15" />
  );
}

/**
 * Colored action icons for one Owner Invoice Payment — receipt PDF, send
 * receipt, cancel payment (staff only) and, optionally, open its invoice.
 */
export function OwnerPaymentActionIcons({
  payment,
  readOnly = false,
  pdfContextEndpoint,
  invoiceHref,
  onSend,
  onCancel,
  extra,
}: {
  payment: OwnerInvoicePayment;
  readOnly?: boolean;
  pdfContextEndpoint?: string;
  invoiceHref?: string;
  onSend?: (p: OwnerInvoicePayment) => void;
  onCancel?: (p: OwnerInvoicePayment) => void;
  extra?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-end gap-1.5" data-no-row-click>
      {invoiceHref && (
        <ActionIconBtn
          href={invoiceHref}
          label={`View ${payment.ownerInvoice.invoiceNumber}`}
          icon={Eye}
          className="bg-sky-500 hover:bg-sky-600"
        />
      )}
      <span onClick={stopRowClick} onKeyDown={stopRowClick}>
        <DownloadOwnerReceiptPdfButton
          payment={payment}
          iconOnly
          variant="default"
          label="Download receipt"
          pdfContextEndpoint={pdfContextEndpoint}
          className="h-7 w-7 rounded-md bg-indigo-500 text-white shadow-sm hover:bg-indigo-600 [&_svg]:h-3.5 [&_svg]:w-3.5"
        />
      </span>
      {!readOnly && !payment.isCancelled && onSend && (
        <ActionIconBtn
          label="Send receipt"
          icon={Send}
          className="bg-amber-500 hover:bg-amber-600"
          onClick={() => onSend(payment)}
        />
      )}
      {!readOnly && !payment.isCancelled && onCancel && (
        <ActionIconBtn
          label="Cancel payment"
          icon={Ban}
          className="bg-red-500 hover:bg-red-600"
          onClick={() => onCancel(payment)}
        />
      )}
      {extra}
    </div>
  );
}

/** Send-receipt and cancel-payment dialogs for OwnerPaymentActionIcons. */
export function OwnerPaymentDialogs({
  sendTarget,
  cancelTarget,
  onCloseSend,
  onCloseCancel,
}: {
  sendTarget: OwnerInvoicePayment | null;
  cancelTarget: OwnerInvoicePayment | null;
  onCloseSend: () => void;
  onCloseCancel: () => void;
}) {
  const queryClient = useQueryClient();
  const cancelPayment = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const res = await apiFetch(OWNER_INVOICE_API.cancelPayment(id), {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      if (!res.success) throw new Error(formatApiError(res.error) || "Could not cancel payment");
    },
    onSuccess: () => {
      adminToast({ title: "Payment cancelled", description: "Its effect has been reversed." });
      queryClient.invalidateQueries({ queryKey: ownerInvoiceKeys.all });
      if (cancelTarget) queryClient.invalidateQueries({ queryKey: ["owner-ledger", cancelTarget.ownerId] });
      queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
      onCloseCancel();
    },
    onError: (e: Error) =>
      adminToast({ title: "Cannot cancel payment", description: e.message, variant: "destructive" }),
  });

  return (
    <>
      <CancelWithReasonDialog
        open={Boolean(cancelTarget)}
        onOpenChange={(v) => !v && onCloseCancel()}
        title={`Cancel payment ${cancelTarget?.receiptNumber ?? ""}?`}
        description={
          cancelTarget?.source === "OWNER_BALANCE"
            ? "The amount goes back to the owner's ledger balance and the invoice balance goes up again."
            : "The amount is taken back out of the Cash & Bank Account and the invoice balance goes up again."
        }
        confirmLabel="Cancel payment"
        pending={cancelPayment.isPending}
        onConfirm={(reason) => cancelTarget && cancelPayment.mutate({ id: cancelTarget.id, reason })}
      />
      <OwnerSendDialog
        open={Boolean(sendTarget)}
        onOpenChange={(v) => !v && onCloseSend()}
        kind="receipt"
        payment={sendTarget ?? undefined}
      />
    </>
  );
}

/**
 * Server-paginated Owner Invoice Payments (Owner profile "Payments" tab and
 * the Owner portal). Cancelled payments are included and struck through.
 */
export function OwnerInvoicePaymentsTable({
  ownerId,
  hideOwner = false,
  title,
  description,
  endpoint = OWNER_INVOICE_API.payments,
  invoiceHref = DEFAULT_INVOICE_HREF,
  pdfContextEndpoint,
  renderActions,
  readOnly = false,
}: {
  ownerId?: string;
  hideOwner?: boolean;
  title?: string;
  description?: string;
  endpoint?: string;
  invoiceHref?: (id: string) => string;
  pdfContextEndpoint?: string;
  renderActions?: (p: OwnerInvoicePayment) => ReactNode;
  /** Owner portal: view and download only. */
  readOnly?: boolean;
}) {
  const [page, setPage] = useState(1);
  const [sendTarget, setSendTarget] = useState<OwnerInvoicePayment | null>(null);
  const [cancelTarget, setCancelTarget] = useState<OwnerInvoicePayment | null>(null);
  const params = { ownerId, page, endpoint };
  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ownerInvoiceKeys.payments(params),
    queryFn: async () => {
      const qs = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
        includeCancelled: "true",
      });
      if (ownerId) qs.set("ownerId", ownerId);
      const res = await apiFetch<OwnerInvoicePayment[]>(`${endpoint}?${qs}`);
      if (!res.success) throw new Error(formatApiError(res.error) || "Failed to load payments");
      return { rows: res.data ?? [], pagination: res.pagination };
    },
    placeholderData: (prev) => prev,
    staleTime: 15 * 1000,
  });

  const columns = useMemo<ColumnDef<OwnerInvoicePayment>[]>(() => {
    const cols: ColumnDef<OwnerInvoicePayment>[] = [
      dataTableIndexColumn<OwnerInvoicePayment>(),
      {
        id: "receipt",
        header: "Receipt",
        cell: ({ row }) => (
          <StackedCell
            className="min-w-[120px] whitespace-nowrap"
            primary={
              <span
                className={cn(
                  "font-mono text-[13px]",
                  row.original.isCancelled && "text-slate-400 line-through",
                )}
              >
                {row.original.receiptNumber}
              </span>
            }
            secondary={formatOwnerInvoiceDate(row.original.paidAt)}
          />
        ),
      },
    ];
    if (!hideOwner) {
      cols.push({
        id: "owner",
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
        id: "invoice",
        header: "Owner invoice",
        cell: ({ row }) => (
          <StackedCell
            className="whitespace-nowrap"
            primary={<span className="font-mono text-[13px]">{row.original.ownerInvoice.invoiceNumber}</span>}
            secondary={formatPeriodMonth(row.original.ownerInvoice.periodStart)}
          />
        ),
      },
      {
        id: "source",
        header: "Paid via",
        cell: ({ row }) => (
          <StackedCell
            primary={<PaymentSourcePill payment={row.original} />}
            secondary={row.original.reference ? `Ref ${row.original.reference}` : undefined}
          />
        ),
      },
      {
        id: "amount",
        header: "Amount / Bal",
        cell: ({ row }) => (
          <MoneyPairCell
            primary={formatMoney(row.original.amount)}
            secondary={formatMoney(row.original.invoiceBalanceAfter)}
            className={cn(row.original.isCancelled && "line-through opacity-60")}
          />
        ),
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => <OwnerPaymentStatusPill payment={row.original} />,
      },
      dataTableActionsColumn<OwnerInvoicePayment>((p) => (
        <OwnerPaymentActionIcons
          payment={p}
          readOnly={readOnly}
          pdfContextEndpoint={pdfContextEndpoint}
          invoiceHref={invoiceHref(p.ownerInvoice.id)}
          onSend={setSendTarget}
          onCancel={setCancelTarget}
          extra={renderActions?.(p)}
        />
      )),
    );
    return cols;
  }, [hideOwner, invoiceHref, pdfContextEndpoint, renderActions, readOnly]);

  const rows = data?.rows ?? [];
  const totalItems = data?.pagination?.totalItems ?? rows.length;
  const totalPages = data?.pagination?.totalPages ?? 1;

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      {title && (
        <div className="border-b border-slate-100 bg-linear-to-r from-slate-50 to-white px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          {description && <p className="text-xs text-slate-500">{description}</p>}
        </div>
      )}
      {error ? (
        <div className="flex items-center gap-2 px-5 py-8 text-sm text-red-700">
          <AlertTriangle className="h-4 w-4" />
          {(error as Error).message}
        </div>
      ) : isLoading ? (
        <div className="p-6">
          <DataTableSkeleton />
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
          <div className="mb-4 flex size-14 items-center justify-center rounded-xl bg-muted">
            <CircleDollarSign className="size-7 text-muted-foreground" />
          </div>
          <p className="text-sm font-semibold text-slate-800">No owner invoice payments yet</p>
        </div>
      ) : (
        <div className={cn(isFetching && "opacity-70 transition-opacity")}>
          <DataTable
            columns={columns}
            data={rows}
            variant="clean"
            hideToolbar
            hidePagination
            getRowId={(r) => r.id}
            getRowHref={(r) => invoiceHref(r.ownerInvoice.id)}
            externalPagination={{ pageIndex: page - 1, pageSize: PAGE_SIZE }}
          />
          <div className="border-t border-slate-100 px-3 py-2">
            <DataTablePaginationControls
              pageIndex={page - 1}
              pageSize={PAGE_SIZE}
              pageCount={totalPages}
              totalRows={totalItems}
              onPageChange={(next) => setPage(next + 1)}
              showPageSize={false}
            />
          </div>
        </div>
      )}
      {!readOnly && (
        <OwnerPaymentDialogs
          sendTarget={sendTarget}
          cancelTarget={cancelTarget}
          onCloseSend={() => setSendTarget(null)}
          onCloseCancel={() => setCancelTarget(null)}
        />
      )}
    </div>
  );
}
