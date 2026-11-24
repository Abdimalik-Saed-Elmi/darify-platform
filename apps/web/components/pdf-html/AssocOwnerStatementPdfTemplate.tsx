"use client";

import React, { forwardRef } from "react";
import type { CompanyPdfContext } from "./types";
import { PdfFooter } from "./shared/PdfFooter";
import { PdfStatementHeader } from "./shared/PdfStatementHeader";
import { brandGradient, formatPdfDate, formatPdfMoney } from "./shared/helpers";
import { minorToMajor, type AssocOwnerStatement } from "@/lib/association-statements";

export type AssocOwnerStatementPdfTemplateProps = {
  statement: AssocOwnerStatement;
  context: CompanyPdfContext;
};

/**
 * An association owner's statement for one period (brief 8 section E): the
 * statement document of UnitUtilityStatementPdfTemplate (same page, header,
 * table and footer styling, through the shared PdfStatementHeader and
 * PdfFooter) with levies, payments, arrears and credit as its content.
 * Payment rows list how each payment was applied, in order.
 */
export const AssocOwnerStatementPdfTemplate = forwardRef<
  HTMLDivElement,
  AssocOwnerStatementPdfTemplateProps
>(function AssocOwnerStatementPdfTemplate({ statement, context }, ref) {
  const headerGradient = brandGradient(context.brandColor, context.accentColor);
  const money = (minor: number) =>
    formatPdfMoney(minorToMajor(minor), statement.currency || context.currency);
  const period = `${formatPdfDate(statement.period.from)} – ${formatPdfDate(statement.period.to)}`;
  const th = { borderColor: "rgba(255,255,255,0.2)" };

  return (
    <div
      ref={ref}
      className="w-[210mm] pt-[6mm] px-[12mm] pb-[10mm] flex flex-col"
      style={{
        boxSizing: "border-box",
        backgroundColor: "#ffffff",
        color: "#1a1a1a",
        minWidth: "210mm",
        maxWidth: "210mm",
        margin: "0 auto",
        fontFamily:
          '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
      }}
    >
      <PdfStatementHeader
        context={context}
        title="OWNER STATEMENT"
        generatedAt={statement.generatedAt}
        scope={<>Association levies · {period}</>}
      />

      <div className="flex justify-between items-end mb-4">
        <div>
          <h2 className="text-xl font-normal">
            <span className="font-bold uppercase" style={{ color: context.brandColor }}>
              {statement.owner.name}
            </span>
          </h2>
          <p className="text-xs mt-1" style={{ color: "#4b5563" }}>
            {statement.association.name}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[10px] uppercase tracking-widest font-bold" style={{ color: "#64748b" }}>
            {statement.closingBalanceMinor < 0 ? "In Credit" : "Balance Due"}
          </p>
          <p className="text-2xl font-bold tabular-nums" style={{ color: context.brandColor }}>
            {money(Math.abs(statement.closingBalanceMinor))}
          </p>
          <p className="text-[10px] mt-0.5" style={{ color: "#4b5563" }}>
            as at {formatPdfDate(statement.period.to)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6 mb-4">
        <div>
          <h4 className="text-sm font-bold border-b-2 pb-1 mb-2" style={{ borderColor: "#0f172a" }}>
            Owner
          </h4>
          <div className="space-y-0.5 text-sm">
            <p className="font-bold uppercase" style={{ color: "#0f172a" }}>
              {statement.owner.name}
            </p>
            {statement.owner.phone && (
              <p className="text-xs" style={{ color: "#475569" }}>{statement.owner.phone}</p>
            )}
            {statement.owner.email && (
              <p className="text-xs" style={{ color: "#475569" }}>{statement.owner.email}</p>
            )}
          </div>
        </div>
        <div>
          <h4 className="text-sm font-bold border-b-2 pb-1 mb-2" style={{ borderColor: "#0f172a" }}>
            Association
          </h4>
          <div className="space-y-0.5 text-sm">
            <p className="font-bold" style={{ color: "#0f172a" }}>{statement.association.name}</p>
            <p className="text-xs" style={{ color: "#475569" }}>Period {period}</p>
          </div>
        </div>
      </div>

      <div
        className="mb-4 grid gap-2 rounded-md border px-3 py-2.5 text-center"
        style={{ borderColor: "#e2e8f0", backgroundColor: "#f8fafc", gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}
      >
        {[
          ["Opening balance", statement.openingBalanceMinor],
          ["Levies", statement.totalLeviedMinor],
          ["Payments", statement.totalPaidMinor],
          ["Closing balance", statement.closingBalanceMinor],
        ].map(([label, minor]) => (
          <div key={label as string}>
            <p className="text-[9px] uppercase tracking-wider font-bold" style={{ color: "#64748b" }}>
              {label}
            </p>
            <p className="text-sm font-bold tabular-nums" style={{ color: "#0f172a" }}>
              {money(minor as number)}
            </p>
          </div>
        ))}
      </div>

      <div className="mb-4">
        <h3 className="text-sm font-bold mb-2" style={{ color: "#0f172a" }}>Statement</h3>
        <div className="border-2" style={{ borderColor: "#0f172a" }}>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="text-white text-[10px] font-bold uppercase" style={{ background: headerGradient }}>
                <th className="py-2 px-2 border-r" style={{ ...th, width: "14%" }}>Date</th>
                <th className="py-2 px-2 border-r" style={{ ...th, width: "38%" }}>Description</th>
                <th className="py-2 px-2 border-r text-right" style={{ ...th, width: "16%" }}>Levied</th>
                <th className="py-2 px-2 border-r text-right" style={{ ...th, width: "16%" }}>Paid</th>
                <th className="py-2 px-2 text-right" style={{ width: "16%" }}>Balance</th>
              </tr>
            </thead>
            <tbody>
              <tr className="text-[11px]" style={{ borderBottom: "1px solid #e5e7eb", backgroundColor: "#f8fafc" }}>
                <td className="py-2 px-2" style={{ color: "#475569" }}>{formatPdfDate(statement.period.from)}</td>
                <td className="py-2 px-2 font-bold" style={{ color: "#0f172a" }} colSpan={3}>Opening balance</td>
                <td className="py-2 px-2 text-right font-bold tabular-nums">{money(statement.openingBalanceMinor)}</td>
              </tr>
              {statement.lines.map((line, i) => (
                <tr key={`${line.reference}-${i}`} className="text-[11px]" style={{ borderBottom: "1px solid #e5e7eb" }}>
                  <td className="py-2.5 px-2 align-top" style={{ color: "#475569" }}>{formatPdfDate(line.date)}</td>
                  <td className="py-2.5 px-2 align-top">
                    <p className="font-bold" style={{ color: "#0f172a" }}>{line.description}</p>
                    <p className="text-[9px]" style={{ color: "#64748b" }}>
                      {line.reference}
                      {line.dueDate ? ` · due ${formatPdfDate(line.dueDate)}` : ""}
                    </p>
                    {line.allocations && line.allocations.length > 0 && (
                      <div className="mt-1 space-y-0.5 text-[9px]" style={{ color: "#475569" }}>
                        {line.allocations.map((a) => (
                          <p key={`${a.levyId}-${a.sequence}`}>
                            {a.sequence}. Applied to {a.levyNumber}: {money(a.amountMinor)}
                          </p>
                        ))}
                      </div>
                    )}
                    {!!line.unappliedMinor && (
                      <p className="text-[9px] mt-0.5" style={{ color: "#a16207" }}>
                        Held as credit: {money(line.unappliedMinor)}
                      </p>
                    )}
                  </td>
                  <td className="py-2.5 px-2 text-right align-top tabular-nums">
                    {line.debitMinor ? money(line.debitMinor) : "—"}
                  </td>
                  <td className="py-2.5 px-2 text-right align-top tabular-nums">
                    {line.creditMinor ? money(line.creditMinor) : "—"}
                  </td>
                  <td className="py-2.5 px-2 text-right align-top font-bold tabular-nums" style={{ color: "#0f172a" }}>
                    {money(line.balanceMinor)}
                  </td>
                </tr>
              ))}
              {statement.lines.length === 0 && (
                <tr className="text-[11px]">
                  <td className="py-4 px-2 text-center" style={{ color: "#64748b" }} colSpan={5}>
                    No levies or payments in this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6 mb-4">
        <div>
          <h4 className="text-sm font-bold border-b-2 pb-1 mb-2" style={{ borderColor: "#0f172a" }}>
            Arrears at {formatPdfDate(statement.period.to)}
          </h4>
          {statement.arrears.levies.length === 0 ? (
            <p className="text-xs" style={{ color: "#64748b" }}>No levy is outstanding.</p>
          ) : (
            <table className="w-full text-left text-[10px]">
              <tbody>
                {statement.arrears.levies.map((l) => (
                  <tr key={l.levyId} style={{ borderBottom: "1px solid #e5e7eb" }}>
                    <td className="py-1">
                      {l.levyNumber}
                      {l.reopened && (
                        <span className="ml-1 text-[9px] font-bold" style={{ color: "#92400e" }}>
                          reopened {formatPdfDate(l.reopenedOn)}
                        </span>
                      )}
                    </td>
                    <td className="py-1" style={{ color: "#475569" }}>due {formatPdfDate(l.dueDate)}</td>
                    <td className="py-1 text-right tabular-nums font-bold">{money(l.outstandingMinor)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="pt-1 font-bold" colSpan={2}>Total arrears</td>
                  <td className="pt-1 text-right tabular-nums font-bold">{money(statement.arrears.totalMinor)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
        <div>
          <h4 className="text-sm font-bold border-b-2 pb-1 mb-2" style={{ borderColor: "#0f172a" }}>
            Credit held
          </h4>
          <p className="text-sm font-bold tabular-nums" style={{ color: "#0f172a" }}>
            {money(statement.creditMinor)}
          </p>
          <p className="text-[10px] mt-0.5" style={{ color: "#64748b" }}>
            Payments received beyond the levies they paid; applied to the next levy, oldest first.
          </p>
        </div>
      </div>

      <div className="mt-auto">
        <PdfFooter
          context={context}
          referenceLabel="Statement"
          referenceValue={`${statement.association.name} · ${statement.period.to.slice(0, 7)}`}
          thankYouText="Please settle any balance due by the levy due dates."
          noticeText="Levies are the association's money, held in its own fund; they are not the managing company's income."
        />
      </div>
    </div>
  );
});
