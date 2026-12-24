"use client";

import React, { forwardRef, type CSSProperties, type ReactNode } from "react";
import type { CompanyPdfContext } from "./types";
import { PdfHeaderLogo } from "./shared/PdfHeaderLogo";
import {
  brandGradient,
  footerStrokeGradient,
  formatPdfMoney,
  statusBadgeStyle,
} from "./shared/helpers";
import {
  OWNER_INVOICE_STATUS_LABELS,
  formatOwnerInvoiceDate,
  formatOwnerInvoicePeriod,
  formatPeriodMonth,
  paymentSourceLabel,
  isPartOfOwnerInvoice,
  unitCountLabel,
  type OwnerInvoiceDetail,
  type OwnerInvoiceLine,
} from "@/lib/owner-invoices";

export type OwnerInvoicePdfTemplateProps = {
  invoice: OwnerInvoiceDetail;
  context: CompanyPdfContext;
};

/** Appendix rows per A4 page (building headers count as a row). */
const APPENDIX_ROWS_PER_PAGE = 32;

const FONT =
  '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

const PAGE_STYLE: CSSProperties = {
  boxSizing: "border-box",
  width: "210mm",
  minWidth: "210mm",
  maxWidth: "210mm",
  height: "297mm",
  padding: "10mm 12mm 8mm",
  backgroundColor: "#ffffff",
  color: "#1a1a1a",
  fontFamily: FONT,
  display: "flex",
  flexDirection: "column",
  position: "relative",
  overflow: "hidden",
};

type AppendixItem =
  | { kind: "group"; building: string; units: number; subtotal: number; cont: boolean }
  | { kind: "unit"; line: OwnerInvoiceLine };

/** Units grouped by Building, split into fixed-size pages (group header repeated as "cont."). */
function appendixPages(lines: OwnerInvoiceLine[]): AppendixItem[][] {
  const groups = new Map<string, OwnerInvoiceLine[]>();
  const sorted = [...lines].sort(
    (a, b) =>
      a.buildingName.localeCompare(b.buildingName) ||
      a.unitLabel.localeCompare(b.unitLabel, undefined, { numeric: true }),
  );
  for (const l of sorted) {
    const list = groups.get(l.buildingName) ?? [];
    list.push(l);
    groups.set(l.buildingName, list);
  }

  const pages: AppendixItem[][] = [];
  let page: AppendixItem[] = [];
  const flush = () => {
    if (page.length) pages.push(page);
    page = [];
  };
  for (const [building, units] of groups) {
    const header = (cont: boolean): AppendixItem => ({
      kind: "group",
      building,
      units: units.length,
      subtotal: units.reduce((s, u) => s + u.amount, 0),
      cont,
    });
    // Never leave a building header alone at the bottom of a page.
    if (page.length >= APPENDIX_ROWS_PER_PAGE - 1) flush();
    page.push(header(false));
    for (const line of units) {
      if (page.length >= APPENDIX_ROWS_PER_PAGE) {
        flush();
        page.push(header(true));
      }
      page.push({ kind: "unit", line });
    }
  }
  flush();
  return pages;
}

function PageHeader({
  context,
  title,
  invoice,
  compact = false,
}: {
  context: CompanyPdfContext;
  title: string;
  invoice: OwnerInvoiceDetail;
  compact?: boolean;
}) {
  const badge = statusBadgeStyle(invoice.status);
  return (
    <div
      className="flex justify-between items-start"
      style={{ marginBottom: compact ? "4mm" : "5mm" }}
    >
      <div className="flex items-center gap-4 shrink-0" style={{ maxWidth: "60%" }}>
        <PdfHeaderLogo context={context} />
        <div className="min-w-0">
          <p
            className="text-base font-bold uppercase"
            style={{ color: "#0f172a", letterSpacing: "0.02em" }}
          >
            {context.companyName}
          </p>
          {context.show.subtitle && context.subtitle && (
            <p className="text-[11px]" style={{ color: "#64748b" }}>
              {context.subtitle}
            </p>
          )}
          {context.contact.address && (
            <p className="text-[11px]" style={{ color: "#64748b" }}>
              {context.contact.address}
            </p>
          )}
          {(context.contact.phone || context.contact.email) && (
            <p className="text-[11px]" style={{ color: "#64748b" }}>
              {[context.contact.phone, context.contact.email].filter(Boolean).join(" · ")}
            </p>
          )}
          {context.show.taxId && context.taxId && (
            <p className="text-[11px]" style={{ color: "#64748b" }}>
              Tax ID: {context.taxId}
            </p>
          )}
        </div>
      </div>
      <div className="text-right shrink-0">
        <h1
          className="font-bold tracking-tight"
          style={{ color: "#0f172a", fontSize: compact ? "18px" : "24px", letterSpacing: "0.02em" }}
        >
          {title}
        </h1>
        <p className="text-xs mt-1" style={{ color: "#64748b" }}>
          #{invoice.invoiceNumber}
        </p>
        {!compact && (
          <div
            className="inline-flex items-center mt-2 rounded-full"
            style={{
              backgroundColor: badge.background,
              color: badge.color,
              border: `1px solid ${badge.border}`,
              padding: "4px 12px",
              fontSize: "10px",
              fontWeight: 700,
              letterSpacing: "0.08em",
            }}
          >
            {OWNER_INVOICE_STATUS_LABELS[invoice.status].toUpperCase()}
          </div>
        )}
      </div>
    </div>
  );
}

function PageFooter({
  context,
  invoice,
  page,
  pages,
  note,
}: {
  context: CompanyPdfContext;
  invoice: OwnerInvoiceDetail;
  page: number;
  pages: number;
  note?: ReactNode;
}) {
  return (
    <div style={{ marginTop: "auto", paddingTop: "4mm" }}>
      {note && (
        <p className="text-[10px] italic mb-2" style={{ color: "#64748b" }}>
          {note}
        </p>
      )}
      <div
        className="flex justify-between items-end text-[10px] pt-2"
        style={{ borderTop: "1px solid #e5e7eb", color: "#64748b" }}
      >
        <span>
          {context.footerText ||
            [context.companyName, context.contact.phone, context.contact.email]
              .filter(Boolean)
              .join(" · ")}
        </span>
        <span className="shrink-0 tabular-nums" style={{ marginLeft: "6mm" }}>
          {invoice.invoiceNumber} · Page {page} of {pages}
        </span>
      </div>
      <div
        style={{
          height: "3px",
          marginTop: "2mm",
          borderRadius: "2px",
          background: footerStrokeGradient(context.brandColor, context.accentColor),
        }}
      />
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h4
      className="text-sm font-bold border-b-2 pb-1 mb-2"
      style={{ borderColor: "#0f172a", color: "#0f172a" }}
    >
      {children}
    </h4>
  );
}

const TH: CSSProperties = { borderColor: "rgba(255,255,255,0.2)" };

/**
 * A4 Owner Invoice: page 1 summarises the Owner Service Charge by Unit Type
 * and rate; appendix pages list every Unit billed, grouped by Building. Each
 * page is a `[data-pdf-page]` block for the multi-page PDF generator.
 */
export const OwnerInvoicePdfTemplate = forwardRef<
  HTMLDivElement,
  OwnerInvoicePdfTemplateProps
>(function OwnerInvoicePdfTemplate({ invoice, context }, ref) {
  const currency = context.currency;
  const money = (n: number | null) => (n == null ? "—" : formatPdfMoney(n, currency));
  const headerGradient = brandGradient(context.brandColor, context.accentColor);
  const isPaid = invoice.status === "PAID";
  const isCancelled = invoice.status === "CANCELLED";
  const periodMonth = formatPeriodMonth(invoice.periodStart);
  const periodRange = formatOwnerInvoicePeriod(invoice.periodStart, invoice.periodEnd);
  const activePayments = invoice.payments.filter((p) => !p.isCancelled);
  const appendix = appendixPages(invoice.lines);
  const totalPages = 1 + appendix.length;

  return (
    <div ref={ref} style={{ width: "210mm", backgroundColor: "#ffffff", fontFamily: FONT }}>
      {/* ---------------------------------------------------------- page 1 */}
      <div data-pdf-page style={PAGE_STYLE}>
        {isCancelled && (
          <div
            aria-hidden
            style={{
              position: "absolute",
              top: "120mm",
              left: "20mm",
              right: "20mm",
              textAlign: "center",
              transform: "rotate(-24deg)",
              fontSize: "88px",
              fontWeight: 800,
              letterSpacing: "0.1em",
              color: "rgba(220,38,38,0.10)",
              pointerEvents: "none",
            }}
          >
            CANCELLED
          </div>
        )}

        <PageHeader context={context} title="OWNER INVOICE" invoice={invoice} />

        {isCancelled && (
          <div
            className="mb-4 px-3 py-2 rounded text-[11px]"
            style={{
              backgroundColor: "#fef2f2",
              border: "1px solid #fecaca",
              color: "#991b1b",
            }}
          >
            <strong>This owner invoice was cancelled</strong>
            {invoice.cancelledAt ? ` on ${formatOwnerInvoiceDate(invoice.cancelledAt)}` : ""}
            {invoice.cancelReason ? ` — ${invoice.cancelReason}` : ""}. Nothing is owed on it.
          </div>
        )}

        {isPartOfOwnerInvoice(invoice) && (
          <div
            className="mb-4 px-3 py-2 rounded text-[11px]"
            style={{ backgroundColor: "#f0f9ff", border: "1px solid #bae6fd", color: "#075985" }}
          >
            <strong>Part of the invoice.</strong> It also covers units in other buildings, which are not shown here.
          </div>
        )}

        {/* Banner */}
        <div className="flex justify-between items-end mb-4">
          <div>
            <h2 className="text-xl font-normal">
              Owner service charge{" "}
              <span className="font-bold" style={{ color: context.brandColor }}>
                {periodMonth}
              </span>
            </h2>
            <p className="text-xs mt-1" style={{ color: "#4b5563" }}>
              Monthly service charge for {unitCountLabel(invoice.summary.totalUnits)} owned on{" "}
              {formatOwnerInvoiceDate(invoice.periodStart)}.
            </p>
          </div>
          {!isCancelled && (
            <div className="text-right">
              <p
                className="text-[10px] uppercase tracking-widest font-bold"
                style={{ color: "#64748b" }}
              >
                {isPaid ? "Amount paid" : "Balance due"}
              </p>
              <p
                className="text-2xl font-bold tabular-nums"
                style={{ color: isPaid ? "#15803d" : context.brandColor }}
              >
                {money(isPaid ? invoice.totalAmount : invoice.balance)}
              </p>
              <p className="text-[10px] mt-0.5" style={{ color: "#4b5563" }}>
                Due {formatOwnerInvoiceDate(invoice.dueDate)}
              </p>
            </div>
          )}
        </div>

        {/* Bill to + details */}
        <div className="grid grid-cols-2 gap-6 mb-5">
          <div>
            <SectionTitle>Bill To (Owner)</SectionTitle>
            <div className="space-y-0.5 text-sm">
              <p className="font-bold uppercase" style={{ color: "#0f172a" }}>
                {invoice.owner.name}
              </p>
              {invoice.owner.phone && (
                <p className="text-xs" style={{ color: "#475569" }}>
                  {invoice.owner.phone}
                </p>
              )}
              {invoice.owner.email && (
                <p className="text-xs" style={{ color: "#475569" }}>
                  {invoice.owner.email}
                </p>
              )}
            </div>
          </div>
          <div>
            <SectionTitle>Invoice Details</SectionTitle>
            <table className="w-full text-xs">
              <tbody>
                {[
                  ["Invoice no.", invoice.invoiceNumber],
                  ["Invoice date", formatOwnerInvoiceDate(invoice.invoiceDate)],
                  ["Due date", formatOwnerInvoiceDate(invoice.dueDate)],
                  ["Period", `${periodMonth} (${periodRange})`],
                ].map(([k, v]) => (
                  <tr key={k}>
                    <td className="py-0.5 pr-3" style={{ color: "#64748b", whiteSpace: "nowrap" }}>
                      {k}
                    </td>
                    <td className="py-0.5 font-semibold" style={{ color: "#0f172a" }}>
                      {v}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Summary by Unit Type + rate */}
        <div className="mb-5">
          <h3 className="text-base font-bold mb-2">Summary</h3>
          <div className="border-2" style={{ borderColor: "#0f172a" }}>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  className="text-white text-[11px] font-bold uppercase"
                  style={{ background: headerGradient }}
                >
                  <th className="py-2 px-3 border-r" style={{ ...TH, width: "38%" }}>
                    Description
                  </th>
                  <th className="py-2 px-3 border-r text-center" style={{ ...TH, width: "22%" }}>
                    Period
                  </th>
                  <th className="py-2 px-3 border-r text-center" style={{ ...TH, width: "10%" }}>
                    Units
                  </th>
                  <th className="py-2 px-3 border-r text-right" style={{ ...TH, width: "14%" }}>
                    Rate
                  </th>
                  <th className="py-2 px-3 text-right" style={{ width: "16%" }}>
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {invoice.summary.rows.map((row) => (
                  <tr
                    key={`${row.unitTypeName}-${row.rate}`}
                    className="text-[12px]"
                    style={{ borderBottom: "1px solid #e5e7eb" }}
                  >
                    <td className="py-2.5 px-3 align-top">
                      <p className="font-bold" style={{ color: "#0f172a" }}>
                        {row.description}
                      </p>
                      <p className="text-[10px] mt-0.5" style={{ color: "#64748b" }}>
                        Unit type {row.unitTypeName} · monthly per unit
                      </p>
                    </td>
                    <td
                      className="py-2.5 px-3 text-center text-[10px] align-top"
                      style={{ color: "#475569", whiteSpace: "nowrap" }}
                    >
                      {periodMonth}
                    </td>
                    <td className="py-2.5 px-3 text-center tabular-nums align-top">
                      {row.units}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums align-top">
                      {money(row.rate)}
                    </td>
                    <td
                      className="py-2.5 px-3 text-right font-bold tabular-nums align-top"
                      style={{ color: "#0f172a" }}
                    >
                      {money(row.amount)}
                    </td>
                  </tr>
                ))}
                <tr className="text-[12px]" style={{ backgroundColor: "#f8fafc" }}>
                  <td className="py-2.5 px-3 font-bold" colSpan={2}>
                    Total
                  </td>
                  <td className="py-2.5 px-3 text-center font-bold tabular-nums" colSpan={2}>
                    {unitCountLabel(invoice.summary.totalUnits)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                    {money(invoice.summary.totalAmount)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Payments + totals */}
        <div className="grid grid-cols-2 gap-6">
          <div>
            {activePayments.length > 0 ? (
              <>
                <SectionTitle>Payments Received</SectionTitle>
                <div className="space-y-1 text-xs">
                  {activePayments.slice(0, 5).map((p) => (
                    <div
                      key={p.id}
                      className="flex justify-between border-b py-1"
                      style={{ borderColor: "#e5e7eb" }}
                    >
                      <div>
                        <p className="font-medium" style={{ color: "#0f172a" }}>
                          {p.receiptNumber}
                        </p>
                        <p className="text-[10px]" style={{ color: "#64748b" }}>
                          {formatOwnerInvoiceDate(p.paidAt)} · {paymentSourceLabel(p)}
                        </p>
                      </div>
                      <p className="font-bold tabular-nums" style={{ color: "#15803d" }}>
                        {money(p.amount)}
                      </p>
                    </div>
                  ))}
                  {activePayments.length > 5 && (
                    <p className="text-[10px] italic" style={{ color: "#64748b" }}>
                      + {activePayments.length - 5} more payment(s)
                    </p>
                  )}
                </div>
              </>
            ) : context.show.bankDetails && context.bankDetails ? (
              <>
                <SectionTitle>Payment Instructions</SectionTitle>
                <p className="text-[11px] whitespace-pre-line" style={{ color: "#334155" }}>
                  {context.bankDetails}
                </p>
              </>
            ) : (
              <>
                <SectionTitle>Notes</SectionTitle>
                <p className="text-[11px] whitespace-pre-line" style={{ color: "#334155" }}>
                  {invoice.notes ||
                    "This charge may be paid by cash or bank, or taken from your owner balance on request. Please quote the invoice number."}
                </p>
              </>
            )}
            {invoice.notes && (activePayments.length > 0 || (context.show.bankDetails && context.bankDetails)) && (
              <div className="mt-3">
                <SectionTitle>Notes</SectionTitle>
                <p className="text-[11px] whitespace-pre-line" style={{ color: "#334155" }}>
                  {invoice.notes}
                </p>
              </div>
            )}
          </div>

          <div>
            <SectionTitle>Totals</SectionTitle>
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span style={{ color: "#475569" }}>
                  Total ({unitCountLabel(invoice.summary.totalUnits)})
                </span>
                <span className="font-medium tabular-nums">{money(invoice.totalAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: "#475569" }}>Payments received</span>
                <span className="font-medium tabular-nums">
                  {(invoice.paidAmount ?? 0) > 0 ? `− ${money(invoice.paidAmount)}` : money(invoice.paidAmount)}
                </span>
              </div>
              <div
                className="flex justify-between items-center mt-2 px-3 py-2 rounded"
                style={{
                  background: isPaid || isCancelled ? "#f1f5f9" : headerGradient,
                  color: isPaid ? "#15803d" : isCancelled ? "#475569" : "#ffffff",
                }}
              >
                <span className="text-xs font-bold uppercase tracking-wide">
                  {isPaid ? "Settled" : "Balance due"}
                </span>
                <span className="font-bold tabular-nums" style={{ fontSize: "16px" }}>
                  {money(isPaid || isCancelled ? 0 : invoice.balance)}
                </span>
              </div>
            </div>
          </div>
        </div>

        <PageFooter
          context={context}
          invoice={invoice}
          page={1}
          pages={totalPages}
          note={
            appendix.length > 0
              ? `Unit-by-unit detail on the following page${appendix.length > 1 ? "s" : ""}.`
              : undefined
          }
        />
      </div>

      {/* ---------------------------------------------------------- appendix */}
      {appendix.map((items, i) => (
        <div key={i} data-pdf-page style={PAGE_STYLE}>
          <PageHeader context={context} title="OWNER INVOICE" invoice={invoice} compact />
          <div className="flex justify-between items-end mb-2">
            <h3 className="text-base font-bold" style={{ color: "#0f172a" }}>
              Appendix — Units billed
            </h3>
            <p className="text-[10px]" style={{ color: "#64748b" }}>
              {invoice.owner.name} · {periodMonth} · {unitCountLabel(invoice.lines.length)}
            </p>
          </div>
          <div className="border-2" style={{ borderColor: "#0f172a" }}>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  className="text-white text-[10px] font-bold uppercase"
                  style={{ background: headerGradient }}
                >
                  <th className="py-1.5 px-3 border-r" style={{ ...TH, width: "36%" }}>
                    Building
                  </th>
                  <th className="py-1.5 px-3 border-r" style={{ ...TH, width: "22%" }}>
                    Unit
                  </th>
                  <th className="py-1.5 px-3 border-r" style={{ ...TH, width: "22%" }}>
                    Type
                  </th>
                  <th className="py-1.5 px-3 text-right" style={{ width: "20%" }}>
                    Rate
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, j) =>
                  item.kind === "group" ? (
                    <tr
                      key={`g-${j}`}
                      className="text-[10.5px]"
                      style={{ backgroundColor: "#f1f5f9", borderBottom: "1px solid #e2e8f0" }}
                    >
                      <td className="py-1.5 px-3 font-bold" colSpan={2} style={{ color: "#0f172a" }}>
                        {item.building}
                        {item.cont && (
                          <span className="font-normal" style={{ color: "#64748b" }}>
                            {" "}
                            (continued)
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 px-3" style={{ color: "#475569" }}>
                        {unitCountLabel(item.units)}
                      </td>
                      <td
                        className="py-1.5 px-3 text-right font-semibold tabular-nums"
                        style={{ color: "#0f172a" }}
                      >
                        {money(item.subtotal)}
                      </td>
                    </tr>
                  ) : (
                    <tr
                      key={item.line.id}
                      className="text-[10.5px]"
                      style={{ borderBottom: "1px solid #f1f5f9" }}
                    >
                      <td className="py-1 px-3" style={{ color: "#64748b" }}>
                        {item.line.buildingName}
                      </td>
                      <td className="py-1 px-3 font-medium" style={{ color: "#0f172a" }}>
                        {item.line.unitLabel}
                      </td>
                      <td className="py-1 px-3" style={{ color: "#334155" }}>
                        {item.line.unitTypeName || "—"}
                      </td>
                      <td className="py-1 px-3 text-right tabular-nums" style={{ color: "#0f172a" }}>
                        {money(item.line.rate)}
                      </td>
                    </tr>
                  ),
                )}
                {i === appendix.length - 1 && (
                  <tr className="text-[11px]" style={{ backgroundColor: "#f8fafc" }}>
                    <td className="py-1.5 px-3 font-bold" colSpan={2}>
                      Total
                    </td>
                    <td className="py-1.5 px-3 font-bold">
                      {unitCountLabel(invoice.lines.length)}
                    </td>
                    <td className="py-1.5 px-3 text-right font-bold tabular-nums">
                      {money(invoice.totalAmount)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <PageFooter context={context} invoice={invoice} page={i + 2} pages={totalPages} />
        </div>
      ))}
    </div>
  );
});
