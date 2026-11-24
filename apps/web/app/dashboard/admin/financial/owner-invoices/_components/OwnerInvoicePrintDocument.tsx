"use client";

import { OwnerInvoicePdfTemplate } from "@/components/pdf-html/OwnerInvoicePdfTemplate";
import { useCompanyPdfContext } from "@/components/pdf-html/useCompanyPdfContext";
import type { OwnerInvoiceDetail } from "@/lib/owner-invoices";

type Props = {
  invoice: OwnerInvoiceDetail;
  preview?: boolean;
  /** PDF branding endpoint; the Owner portal passes OWNER_PORTAL_API.pdfContext. */
  pdfContextEndpoint?: string;
};

/** Owner Invoice document — mirrors the tenant InvoicePrintDocument (preview frame or bare for print). */
export function OwnerInvoicePrintDocument({ invoice, preview = false, pdfContextEndpoint }: Props) {
  const { context, isLoading } = useCompanyPdfContext(pdfContextEndpoint);

  if (isLoading) {
    return (
      <div className="flex justify-center py-12 text-sm text-slate-500">
        Loading invoice…
      </div>
    );
  }

  const document = <OwnerInvoicePdfTemplate invoice={invoice} context={context} />;

  if (preview) {
    return (
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-100/80 p-4 md:p-6">
        <div className="mx-auto w-full max-w-[210mm] shadow-lg ring-1 ring-slate-200/80">
          {document}
        </div>
      </div>
    );
  }

  return document;
}
