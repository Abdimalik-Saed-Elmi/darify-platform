"use client";

// Follows: app/dashboard/admin/financial/payments/_components/PaymentReceiptDocument.tsx (catalogue row 12)
// The levy receipt template, on screen scaled as a preview or bare inside PrintRoot.

import { AssocLevyReceiptPdfTemplate } from "@/components/pdf-html";
import { useCompanyPdfContext } from "@/components/pdf-html/useCompanyPdfContext";
import type { LevyReceiptPrintable } from "@/lib/association-levy-documents";

type Props = {
  receipt: LevyReceiptPrintable;
  /** Scale down for on-screen preview inside the detail page. */
  preview?: boolean;
};

export function LevyReceiptDocument({ receipt, preview = false }: Props) {
  const { context, isLoading } = useCompanyPdfContext();

  if (isLoading) {
    return <div className="flex justify-center py-12 text-sm text-slate-500">Loading receipt…</div>;
  }

  const document = <AssocLevyReceiptPdfTemplate receipt={receipt} context={context} />;

  if (preview) {
    return (
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-100/80 p-4 md:p-6">
        <div className="mx-auto w-full max-w-[210mm] shadow-lg ring-1 ring-slate-200/80">{document}</div>
      </div>
    );
  }

  return document;
}
