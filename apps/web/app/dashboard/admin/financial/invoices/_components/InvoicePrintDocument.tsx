"use client";

import { InvoicePdfTemplate } from "@/components/pdf-html/InvoicePdfTemplate";
import { useCompanyPdfContext } from "@/components/pdf-html/useCompanyPdfContext";
import type { InvoicePdfData } from "@/components/pdf-html/InvoicePdfTemplate";

type Props = {
  invoice: InvoicePdfData;
  preview?: boolean;
};

export function InvoicePrintDocument({ invoice, preview = false }: Props) {
  const { context, isLoading } = useCompanyPdfContext();

  if (isLoading) {
    return (
      <div className="flex justify-center py-12 text-sm text-slate-500">
        Loading invoice…
      </div>
    );
  }

  const document = <InvoicePdfTemplate invoice={invoice} context={context} />;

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
