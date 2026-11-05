"use client";

import { createPortal } from "react-dom";
import { AlertTriangle, FileText, Loader2, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PrintRoot } from "@/components/print/PrintRoot";
import { DownloadOwnerInvoicePdfButton } from "@/components/pdf-html/DownloadOwnerInvoicePdfButton";
import { formatMoney } from "@/lib/money";
import {
  formatPeriodMonth,
  unitCountLabel,
  type OwnerInvoiceDetail,
} from "@/lib/owner-invoices";
import { OwnerInvoicePrintDocument } from "./OwnerInvoicePrintDocument";
import { OwnerInvoiceStatusPill } from "./OwnerInvoiceColumns";
import { ownerPdfContextEndpoint, useOwnerInvoiceDetail } from "./owner-invoice-queries";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Already-loaded invoice (detail page); otherwise it is fetched by `invoiceId`. */
  invoice?: OwnerInvoiceDetail | null;
  invoiceId?: string | null;
  readOnly?: boolean;
};

/**
 * "Invoice Preview" in a dialog: the Owner Invoice PDF template at A4 with
 * Download and Print. Printing uses a PrintRoot portalled outside the dialog
 * (dialogs are hidden by print-styles.css).
 */
export function OwnerInvoicePreviewDialog({
  open,
  onOpenChange,
  invoice: given,
  invoiceId,
  readOnly = false,
}: Props) {
  const query = useOwnerInvoiceDetail(open && !given ? invoiceId : null, readOnly);
  const invoice = given ?? query.data ?? null;
  const pdfContextEndpoint = ownerPdfContextEndpoint(readOnly);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[96vw] max-w-5xl flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="border-b border-slate-100 bg-linear-to-r from-indigo-50/50 to-white px-5 py-4 text-left">
          <div className="flex flex-col gap-3 pr-8 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50">
                <FileText className="h-4 w-4 text-indigo-600" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                  Invoice Preview
                  {invoice && (
                    <span className="font-mono text-slate-600">· {invoice.invoiceNumber}</span>
                  )}
                  {invoice && <OwnerInvoiceStatusPill row={invoice} />}
                </DialogTitle>
                <DialogDescription className="truncate text-xs text-slate-500">
                  {invoice
                    ? `${invoice.owner.name} · ${formatPeriodMonth(invoice.periodStart)} · ${unitCountLabel(invoice.unitCount)} · ${formatMoney(invoice.totalAmount)}`
                    : "Print-ready owner invoice document"}
                </DialogDescription>
              </div>
            </div>
            {invoice && (
              <div className="flex shrink-0 flex-wrap gap-2">
                <DownloadOwnerInvoicePdfButton
                  invoice={invoice}
                  label="Download PDF"
                  pdfContextEndpoint={pdfContextEndpoint}
                />
                <Button variant="outline" size="sm" onClick={() => window.print()}>
                  <Printer className="mr-1.5 h-4 w-4" />
                  Print
                </Button>
              </div>
            )}
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
          {invoice ? (
            <OwnerInvoicePrintDocument
              invoice={invoice}
              preview
              pdfContextEndpoint={pdfContextEndpoint}
            />
          ) : query.error ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-red-700">
              <AlertTriangle className="h-4 w-4" />
              {(query.error as Error).message}
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin" />
              Loading invoice…
            </div>
          )}
        </div>
      </DialogContent>

      {open &&
        invoice &&
        typeof document !== "undefined" &&
        createPortal(
          <PrintRoot>
            <OwnerInvoicePrintDocument invoice={invoice} pdfContextEndpoint={pdfContextEndpoint} />
          </PrintRoot>,
          document.body,
        )}
    </Dialog>
  );
}
