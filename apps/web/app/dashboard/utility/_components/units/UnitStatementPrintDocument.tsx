"use client";

import { useUtilityPdfContext } from "@/components/pdf-html/useUtilityPdfContext";
import { UnitUtilityStatementPdfTemplate } from "@/components/pdf-html/UnitUtilityStatementPdfTemplate";
import type { UnitPendingBillsStatement } from "./types";

type Props = {
  statement: UnitPendingBillsStatement;
  preview?: boolean;
};

export function UnitStatementPrintDocument({
  statement,
  preview = false,
}: Props) {
  const { context, isLoading } = useUtilityPdfContext();

  if (isLoading) {
    return (
      <div className="flex justify-center py-12 text-sm text-slate-500">
        Loading statement document…
      </div>
    );
  }

  const document = (
    <UnitUtilityStatementPdfTemplate statement={statement} context={context} />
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
