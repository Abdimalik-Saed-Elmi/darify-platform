"use client";

import React, { forwardRef } from "react";
import type { CompanyPdfContext } from "./types";
import { PdfFooter } from "./shared/PdfFooter";
import { PdfStatementHeader } from "./shared/PdfStatementHeader";
import { formatPdfDate, formatPdfMoney } from "./shared/helpers";
import { minorToMajor } from "@/lib/association-statements";
import { associationDocumentLabels, type LevyNoticePrintable } from "@/lib/association-levy-documents";

export type AssocLevyNoticePdfTemplateProps = {
  notice: LevyNoticePrintable;
  context: CompanyPdfContext;
};

/**
 * The levy notice (brief 9 AS): one Levy, to one owner, for one Unit and one period, on the
 * statement document's page, header and footer. It names its association in the header scope, in
 * its own block and in the footer reference (R6-D-3), and shows a levy reopened by a cancelled
 * payment as reopened, with the date (R6-D-1).
 */
export const AssocLevyNoticePdfTemplate = forwardRef<HTMLDivElement, AssocLevyNoticePdfTemplateProps>(
  function AssocLevyNoticePdfTemplate({ notice, context }, ref) {
    const labels = associationDocumentLabels(notice);
    const money = (minor: number) => formatPdfMoney(minorToMajor(minor), notice.currency || context.currency);
    const levy = notice.levy;
    return (
      <div
        ref={ref}
        className="w-[210mm] pt-[6mm] px-[12mm] pb-[10mm] flex flex-col"
        style={{ boxSizing: "border-box", backgroundColor: "#ffffff", color: "#1a1a1a", minWidth: "210mm", maxWidth: "210mm", margin: "0 auto" }}
      >
        <PdfStatementHeader context={context} title={labels.title} generatedAt={notice.generatedAt} scope={labels.scope} />

        <div className="grid grid-cols-2 gap-6 mb-4">
          <div>
            <h4 className="text-sm font-bold border-b-2 pb-1 mb-2" style={{ borderColor: "#0f172a" }}>Association</h4>
            <p className="font-bold text-sm" data-testid="association-name" style={{ color: "#0f172a" }}>{labels.associationName}</p>
            <p className="text-xs" style={{ color: "#475569" }}>{notice.issuer}</p>
          </div>
          <div>
            <h4 className="text-sm font-bold border-b-2 pb-1 mb-2" style={{ borderColor: "#0f172a" }}>Owner</h4>
            <p className="font-bold uppercase text-sm" style={{ color: "#0f172a" }}>{notice.owner.name}</p>
            <p className="text-xs" style={{ color: "#475569" }}>Unit {notice.unit.unitNumber ?? "—"}</p>
          </div>
        </div>

        <table className="w-full text-left text-[11px] mb-4 border-2" style={{ borderColor: "#0f172a" }}>
          <tbody>
            <tr><td className="py-1.5 px-2 font-bold">Levy</td><td className="py-1.5 px-2">{levy.levyNumber}</td></tr>
            <tr><td className="py-1.5 px-2 font-bold">Period</td><td className="py-1.5 px-2">{formatPdfDate(levy.periodStart)} – {formatPdfDate(levy.periodEnd)}</td></tr>
            <tr><td className="py-1.5 px-2 font-bold">Due</td><td className="py-1.5 px-2">{formatPdfDate(levy.dueDate)}</td></tr>
            <tr><td className="py-1.5 px-2 font-bold">Amount</td><td className="py-1.5 px-2 tabular-nums">{money(levy.amountMinor)}</td></tr>
            <tr><td className="py-1.5 px-2 font-bold">Paid</td><td className="py-1.5 px-2 tabular-nums">{money(levy.paidMinor)}</td></tr>
            <tr><td className="py-1.5 px-2 font-bold">Outstanding</td><td className="py-1.5 px-2 tabular-nums font-bold">{money(levy.outstandingMinor)}</td></tr>
          </tbody>
        </table>

        {levy.reopened && (
          <div className="mb-4 rounded-md border px-3 py-2 text-[11px]" data-testid="reopened" style={{ borderColor: "#f59e0b", backgroundColor: "#fffbeb", color: "#92400e" }}>
            <p className="font-bold">Reopened {formatPdfDate(levy.reopenedOn)}</p>
            {levy.reopenings.map((r, i) => (
              <p key={`${r.receiptNumber}-${i}`}>
                Payment {r.receiptNumber} ({money(r.amountMinor)}) was cancelled on {formatPdfDate(r.reopenedAt)}: {r.reason}
              </p>
            ))}
          </div>
        )}

        <div className="mt-auto">
          <PdfFooter
            context={context}
            referenceLabel="Levy notice"
            referenceValue={labels.reference}
            thankYouText="Please pay this levy by its due date."
            noticeText="Levies are the association's money, held in its own fund; they are not the managing company's income."
          />
        </div>
      </div>
    );
  },
);
