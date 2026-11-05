"use client";

import { BillPdfTemplate } from "@/components/pdf-html/BillPdfTemplate";
import { useUtilityPdfContext } from "@/components/pdf-html/useUtilityPdfContext";
import type { BillPdfData } from "@/components/pdf-html/BillPdfTemplate";

type Props = {
  bill: BillPdfData;
  preview?: boolean;
};

export function BillPrintDocument({ bill, preview = false }: Props) {
  const { context, isLoading } = useUtilityPdfContext();

  if (isLoading) {
    return (
      <div className="flex justify-center py-12 text-sm text-slate-500">
        Loading bill document…
      </div>
    );
  }

  const document = <BillPdfTemplate bill={bill} context={context} />;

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
