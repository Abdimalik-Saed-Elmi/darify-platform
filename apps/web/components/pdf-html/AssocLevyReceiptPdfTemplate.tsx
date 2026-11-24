"use client";

import React, { forwardRef } from "react";
import type { CompanyPdfContext } from "./types";
import { PdfFooter } from "./shared/PdfFooter";
import { PdfStatementHeader } from "./shared/PdfStatementHeader";
import { formatPdfDate, formatPdfMoney } from "./shared/helpers";
import { minorToMajor } from "@/lib/association-statements";
import { associationDocumentLabels, type LevyReceiptPrintable } from "@/lib/association-levy-documents";

export type AssocLevyReceiptPdfTemplateProps = {
  receipt: LevyReceiptPrintable;
  context: CompanyPdfContext;
};

/**
 * The receipt for one levy payment (brief 9 AS): number, date, amount, the levies it paid in
 * order, any credit held. It names its association in the header scope, in its own block and in the
 * footer reference (R6-D-3). A cancelled payment's receipt says CANCELLED, with the date.
 */
export const AssocLevyReceiptPdfTemplate = forwardRef<HTMLDivElement, AssocLevyReceiptPdfTemplateProps>(
  function AssocLevyReceiptPdfTemplate({ receipt, context }, ref) {
    const labels = associationDocumentLabels(receipt);
    const money = (minor: number) => formatPdfMoney(minorToMajor(minor), receipt.currency || context.currency);
    const r = receipt.receipt;
    return (
      <div
        ref={ref}
        className="w-[210mm] pt-[6mm] px-[12mm] pb-[10mm] flex flex-col"
        style={{ boxSizing: "border-box", backgroundColor: "#ffffff", color: "#1a1a1a", minWidth: "210mm", maxWidth: "210mm", margin: "0 auto" }}
      >
        <PdfStatementHeader context={context} title={labels.title} generatedAt={receipt.generatedAt} scope={labels.scope} />

        {r.status === "CANCELLED" && (
          <div className="mb-3 rounded-md border px-3 py-2 text-[11px] font-bold" data-testid="cancelled" style={{ borderColor: "#dc2626", color: "#991b1b", backgroundColor: "#fef2f2" }}>
            CANCELLED {formatPdfDate(r.cancelledAt)}{r.cancelReason ? `: ${r.cancelReason}` : ""}
          </div>
        )}

        <div className="grid grid-cols-2 gap-6 mb-4">
          <div>
            <h4 className="text-sm font-bold border-b-2 pb-1 mb-2" style={{ borderColor: "#0f172a" }}>Association</h4>
            <p className="font-bold text-sm" data-testid="association-name" style={{ color: "#0f172a" }}>{labels.associationName}</p>
            <p className="text-xs" style={{ color: "#475569" }}>{receipt.issuer}</p>
          </div>
          <div>
            <h4 className="text-sm font-bold border-b-2 pb-1 mb-2" style={{ borderColor: "#0f172a" }}>Received from</h4>
            <p className="font-bold uppercase text-sm" style={{ color: "#0f172a" }}>{receipt.owner.name}</p>
            <p className="text-xs" style={{ color: "#475569" }}>{formatPdfDate(r.paidAt)} · {money(r.amountMinor)}</p>
          </div>
        </div>

        <table className="w-full text-left text-[11px] mb-4 border-2" style={{ borderColor: "#0f172a" }}>
          <tbody>
            {r.allocations.map((a) => (
              <tr key={a.sequence}>
                <td className="py-1.5 px-2">{a.sequence}. Applied to {a.levyNumber}</td>
                <td className="py-1.5 px-2 text-right tabular-nums">{money(a.amountMinor)}</td>
              </tr>
            ))}
            {r.unappliedMinor > 0 && (
              <tr>
                <td className="py-1.5 px-2">Held as credit</td>
                <td className="py-1.5 px-2 text-right tabular-nums">{money(r.unappliedMinor)}</td>
              </tr>
            )}
            <tr>
              <td className="py-1.5 px-2 font-bold">Total received</td>
              <td className="py-1.5 px-2 text-right tabular-nums font-bold">{money(r.amountMinor)}</td>
            </tr>
          </tbody>
        </table>

        <div className="mt-auto">
          <PdfFooter
            context={context}
            referenceLabel="Receipt"
            referenceValue={labels.reference}
            thankYouText="Thank you for your payment."
            noticeText="Levies are the association's money, held in its own fund; they are not the managing company's income."
          />
        </div>
      </div>
    );
  },
);
