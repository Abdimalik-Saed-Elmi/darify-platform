"use client";

import { PaymentReceiptPdfTemplate } from "@/components/pdf-html/PaymentReceiptPdfTemplate";
import { useCompanyPdfContext } from "@/components/pdf-html/useCompanyPdfContext";
import type { FinancialPaymentDetail } from "../../_components/types";

type Props = {
  payment: FinancialPaymentDetail;
  /** Scale down for on-screen preview inside the detail page. */
  preview?: boolean;
};

export function PaymentReceiptDocument({ payment, preview = false }: Props) {
  const { context, isLoading } = useCompanyPdfContext();

  if (isLoading) {
    return (
      <div className="flex justify-center py-12 text-sm text-slate-500">
        Loading receipt…
      </div>
    );
  }

  const document = (
    <PaymentReceiptPdfTemplate payment={payment} context={context} />
  );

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
