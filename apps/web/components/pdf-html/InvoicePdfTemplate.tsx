"use client";

import React, { forwardRef } from "react";
import type { CompanyPdfContext } from "./types";
import { PdfFooter } from "./shared/PdfFooter";
import { PdfHeaderLogo } from "./shared/PdfHeaderLogo";
import {
  brandGradient,
  formatPdfDate,
  formatPdfMoney,
  statusBadgeStyle,
} from "./shared/helpers";
import {
  INVOICE_STATUS_LABELS,
  type InvoiceRow,
} from "@/app/dashboard/admin/financial/_components/types";
import {
  CHARGE_LABELS,
  UTILITY_CHARGE_TYPES,
  invoiceChargeAmounts,
} from "@/lib/charges";
import { meterReadingLines } from "@/lib/utility-readings";
import {
  formatPeriodDate,
  formatPeriodRange,
  hasMixedChargePeriods,
  invoiceChargePeriods,
  invoicePeriodSummary,
  invoiceRentLines,
  type ChargePeriod,
} from "@/lib/billing-period";

/** "01 Aug 2026 –" / "31 Aug 2026" — each date kept on one line. */
function PeriodCell({ period }: { period: ChargePeriod | null }) {
  if (!period) return <>—</>;
  return (
    <>
      <span style={{ whiteSpace: "nowrap" }}>{formatPeriodDate(period.start)} –</span>{" "}
      <span style={{ whiteSpace: "nowrap" }}>{formatPeriodDate(period.end)}</span>
    </>
  );
}

export type InvoicePdfPayment = {
  id: string;
  amount: number;
  receiptNumber: string;
  paidAt: string;
  paymentMethod: { name: string };
  account: { name: string };
};

export type InvoicePdfData = InvoiceRow & {
  payments?: InvoicePdfPayment[];
};

export type InvoicePdfTemplateProps = {
  invoice: InvoicePdfData;
  context: CompanyPdfContext;
};

/**
 * A4 HTML invoice template inspired by the EBB Air style.
 * Designed to be html2canvas-rasterized at exactly 210mm width.
 */
export const InvoicePdfTemplate = forwardRef<
  HTMLDivElement,
  InvoicePdfTemplateProps
>(function InvoicePdfTemplate({ invoice, context }, ref) {
  const periodLabel = formatPeriodRange(invoice.periodStartDate, invoice.periodEndDate);
  const invoicePeriod: ChargePeriod = {
    start: String(invoice.periodStartDate),
    end: String(invoice.periodEndDate),
  };
  const chargePeriods = invoiceChargePeriods(invoice);
  // Charges covering different periods (rent Sep, utilities Aug) get a summary line.
  const mixedPeriods = hasMixedChargePeriods(invoice);
  const periodSummary = mixedPeriods ? invoicePeriodSummary(invoice) : [];
  const status = invoice.status;
  const badge = statusBadgeStyle(status);
  const statusLabel = INVOICE_STATUS_LABELS[status].toUpperCase();
  const subtotal = invoice.totalAmount;
  const balance = invoice.balance;
  const paid = invoice.paidAmount;

  const headerGradient = brandGradient(context.brandColor, context.accentColor);
  const isPaid = status === "PAID";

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
      {/* Header */}
      <div className="flex justify-between items-start mb-3">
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
            {context.show.website && context.contact.website && (
              <p className="text-[11px]" style={{ color: "#64748b" }}>
                {context.contact.website}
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
            style={{ color: "#0f172a", fontSize: "26px", letterSpacing: "0.02em" }}
          >
            INVOICE
          </h1>
          <p className="text-xs mt-1" style={{ color: "#64748b" }}>
            Issued {formatPdfDate(invoice.invoiceDate)}
          </p>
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
            {statusLabel}
          </div>
        </div>
      </div>

      {/* Billing Periods when the charges cover different periods */}
      {mixedPeriods && (
        <div
          className="flex items-center gap-3 mb-4 px-3 py-2 rounded"
          style={{
            backgroundColor: "#f8fafc",
            border: "1px solid #e2e8f0",
            borderLeft: `3px solid ${context.brandColor}`,
          }}
        >
          <span
            className="text-[9px] uppercase font-bold shrink-0"
            style={{ color: "#64748b", letterSpacing: "0.12em" }}
          >
            Billing periods
          </span>
          <span className="text-[11px]" style={{ color: "#0f172a" }}>
            {periodSummary.map((part, i) => (
              <React.Fragment key={part.label}>
                {i > 0 && (
                  <span className="mx-2" style={{ color: "#cbd5e1" }}>
                    ·
                  </span>
                )}
                <span style={{ color: "#475569" }}>{part.label}:</span>{" "}
                <span className="font-semibold">{part.period}</span>
              </React.Fragment>
            ))}
          </span>
        </div>
      )}

      {/* Big confirmation banner */}
      <div className="flex justify-between items-end mb-4">
        <div>
          <h2 className="text-xl font-normal">
            Invoice{" "}
            <span
              className="font-bold uppercase"
              style={{ color: context.brandColor }}
            >
              #{invoice.invoiceNumber}
            </span>
          </h2>
          <p className="text-xs mt-1" style={{ color: "#4b5563" }}>
            {isPaid
              ? "This invoice has been settled in full."
              : "Please settle this invoice by the due date."}
          </p>
        </div>
        <div className="text-right">
          <p
            className="text-[10px] uppercase tracking-widest font-bold"
            style={{ color: "#64748b" }}
          >
            {isPaid ? "Amount Paid" : "Amount Due"}
          </p>
          <p
            className="text-2xl font-bold tabular-nums"
            style={{ color: isPaid ? "#15803d" : context.brandColor }}
          >
            {formatPdfMoney(isPaid ? subtotal : balance, context.currency)}
          </p>
          <p className="text-[10px] mt-0.5" style={{ color: "#4b5563" }}>
            Due {formatPdfDate(invoice.dueDate)}
          </p>
        </div>
      </div>

      {/* Bill To + Property */}
      <div className="grid grid-cols-2 gap-6 mb-4">
        <div>
          <h4
            className="text-sm font-bold border-b-2 pb-1 mb-2"
            style={{ borderColor: "#0f172a" }}
          >
            Bill To
          </h4>
          <div className="space-y-0.5 text-sm">
            <p className="font-bold uppercase" style={{ color: "#0f172a" }}>
              {invoice.tenant.displayName || "—"}
            </p>
            {invoice.tenant.contactPhone && (
              <p className="text-xs" style={{ color: "#475569" }}>
                {invoice.tenant.contactPhone}
              </p>
            )}
            {invoice.tenant.contactEmail && (
              <p className="text-xs" style={{ color: "#475569" }}>
                {invoice.tenant.contactEmail}
              </p>
            )}
          </div>
        </div>
        <div>
          <h4
            className="text-sm font-bold border-b-2 pb-1 mb-2"
            style={{ borderColor: "#0f172a" }}
          >
            Property
          </h4>
          <div className="space-y-0.5 text-sm">
            <p className="font-bold" style={{ color: "#0f172a" }}>
              {invoice.unit.building.name}
            </p>
            <p className="text-xs" style={{ color: "#475569" }}>
              {invoice.unit.unitNumber}
            </p>
            {!mixedPeriods && (
              <p className="text-xs" style={{ color: "#475569" }}>
                Period: {periodLabel}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Line items table */}
      <div className="mb-4">
        <h3 className="text-base font-bold mb-2">Billing Summary</h3>
        <div className="border-2" style={{ borderColor: "#0f172a" }}>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr
                className="text-white text-[11px] font-bold uppercase"
                style={{
                  background: headerGradient,
                  boxShadow: "0 2px 4px rgba(0,0,0,0.08)",
                }}
              >
                <th
                  className="py-2 px-3 border-r"
                  style={{ borderColor: "rgba(255,255,255,0.2)", width: "50%" }}
                >
                  Description
                </th>
                <th
                  className="py-2 px-3 border-r text-center"
                  style={{ borderColor: "rgba(255,255,255,0.2)", width: "26%" }}
                >
                  Period
                </th>
                <th
                  className="py-2 px-3 text-right"
                  style={{ width: "24%" }}
                >
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {(() => {
                const charges = invoiceChargeAmounts(invoice);
                const rent = charges.RENT;
                const deposit = charges.SECURITY_DEPOSIT;
                const rows: Array<{
                  key: string;
                  title: string;
                  subtitle?: string;
                  period: ChargePeriod | null;
                  amount: number;
                  readings?: string[];
                }> = [];

                const rentLines = invoiceRentLines(invoice);
                if (rent > 0 && rentLines) {
                  // Back rent + current: one rent line per Billing Period.
                  for (const line of rentLines) {
                    rows.push({
                      key: line.key,
                      title: line.label,
                      subtitle: `${invoice.unit.building.name} · ${invoice.unit.unitNumber}`,
                      period: line.period,
                      amount: line.amount,
                    });
                  }
                } else if (rent > 0) {
                  rows.push({
                    key: "rent",
                    title: `Rent — ${invoice.rentPeriod}`,
                    subtitle: `${invoice.unit.building.name} · ${invoice.unit.unitNumber}`,
                    period: chargePeriods.RENT ?? invoicePeriod,
                    amount: rent,
                  });
                }
                if (deposit > 0) {
                  rows.push({
                    key: "deposit",
                    title: "Security deposit",
                    subtitle: `${invoice.unit.building.name} · ${invoice.unit.unitNumber}`,
                    period: null,
                    amount: deposit,
                  });
                }
                for (const t of UTILITY_CHARGE_TYPES) {
                  if (charges[t] > 0) {
                    rows.push({
                      key: t,
                      title: CHARGE_LABELS[t],
                      subtitle: `${invoice.unit.building.name} · ${invoice.unit.unitNumber}`,
                      period: chargePeriods[t] ?? invoicePeriod,
                      amount: charges[t],
                      readings: meterReadingLines(invoice.utilityCharges, t),
                    });
                  }
                }
                if (rows.length === 0) {
                  rows.push({
                    key: "total",
                    title: `Rent — ${invoice.rentPeriod}`,
                    subtitle: `${invoice.unit.building.name} · ${invoice.unit.unitNumber}`,
                    period: invoicePeriod,
                    amount: invoice.totalAmount,
                  });
                }

                return rows.map((row) => (
                  <tr
                    key={row.key}
                    className="text-[12px]"
                    style={{ borderBottom: "1px solid #e5e7eb" }}
                  >
                    <td className="py-3 px-3 align-top">
                      <p className="font-bold" style={{ color: "#0f172a" }}>
                        {row.title}
                      </p>
                      {row.subtitle ? (
                        <p
                          className="text-[10px] mt-0.5"
                          style={{ color: "#64748b" }}
                        >
                          {row.subtitle}
                        </p>
                      ) : null}
                      {row.readings?.map((line, i) => (
                        <p
                          key={i}
                          className="text-[10px] mt-0.5 tabular-nums"
                          style={{ color: "#334155" }}
                        >
                          {line}
                        </p>
                      ))}
                    </td>
                    <td
                      className="py-3 px-3 text-center text-[10px] align-top"
                      style={{ color: "#475569" }}
                    >
                      <PeriodCell period={row.period} />
                    </td>
                    <td
                      className="py-3 px-3 text-right font-bold tabular-nums align-top"
                      style={{ color: "#0f172a" }}
                    >
                      {formatPdfMoney(row.amount, context.currency)}
                    </td>
                  </tr>
                ));
              })()}
            </tbody>
          </table>
        </div>
      </div>

      {/* Totals + payments breakdown */}
      <div className="grid grid-cols-2 gap-6 mb-4">
        <div>
          {invoice.payments && invoice.payments.length > 0 ? (
            <div>
              <h4
                className="text-sm font-bold border-b-2 pb-1 mb-2"
                style={{ borderColor: "#0f172a" }}
              >
                Payment History
              </h4>
              <div className="space-y-1 text-xs">
                {invoice.payments.slice(0, 4).map((p) => (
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
                        {formatPdfDate(p.paidAt)} · {p.paymentMethod.name}
                      </p>
                    </div>
                    <p className="font-bold tabular-nums" style={{ color: "#15803d" }}>
                      {formatPdfMoney(p.amount, context.currency)}
                    </p>
                  </div>
                ))}
                {invoice.payments.length > 4 && (
                  <p className="text-[10px] italic" style={{ color: "#64748b" }}>
                    + {invoice.payments.length - 4} more payment(s)
                  </p>
                )}
              </div>
            </div>
          ) : context.show.bankDetails && context.bankDetails ? (
            <div>
              <h4
                className="text-sm font-bold border-b-2 pb-1 mb-2"
                style={{ borderColor: "#0f172a" }}
              >
                Payment Instructions
              </h4>
              <p
                className="text-[11px] whitespace-pre-line"
                style={{ color: "#334155" }}
              >
                {context.bankDetails}
              </p>
            </div>
          ) : (
            <div>
              <h4
                className="text-sm font-bold border-b-2 pb-1 mb-2"
                style={{ borderColor: "#0f172a" }}
              >
                Notes
              </h4>
              <p
                className="text-[11px] whitespace-pre-line"
                style={{ color: "#334155" }}
              >
                {invoice.notes ||
                  "Please reference the invoice number above when making your payment."}
              </p>
            </div>
          )}
        </div>

        <div>
          <h4
            className="text-sm font-bold border-b-2 pb-1 mb-2"
            style={{ borderColor: "#0f172a" }}
          >
            Totals
          </h4>
          <div className="space-y-1 text-sm">
            <div className="flex justify-between">
              <span style={{ color: "#475569" }}>Subtotal</span>
              <span className="font-medium tabular-nums">
                {formatPdfMoney(subtotal, context.currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: "#475569" }}>Paid</span>
              <span className="font-medium tabular-nums">
                {formatPdfMoney(paid, context.currency)}
              </span>
            </div>
            <div
              className="flex justify-between pt-2 mt-1 border-t-2"
              style={{ borderColor: "#0f172a" }}
            >
              <span className="font-bold">Total</span>
              <span className="font-bold tabular-nums">
                {formatPdfMoney(subtotal, context.currency)}
              </span>
            </div>
            <div
              className="flex justify-between items-center mt-2 px-3 py-2 rounded"
              style={{
                background: isPaid ? "#dcfce7" : headerGradient,
                color: isPaid ? "#15803d" : "#ffffff",
              }}
            >
              <span className="text-xs font-bold uppercase tracking-wide">
                {isPaid ? "Settled" : "Amount Due"}
              </span>
              <span className="font-bold tabular-nums" style={{ fontSize: "16px" }}>
                {formatPdfMoney(isPaid ? 0 : balance, context.currency)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Notes (when payments are also shown) */}
      {invoice.notes &&
        invoice.payments &&
        invoice.payments.length > 0 && (
          <div className="mb-4">
            <h4
              className="text-sm font-bold border-b-2 pb-1 mb-2"
              style={{ borderColor: "#0f172a" }}
            >
              Notes
            </h4>
            <p
              className="text-[11px] whitespace-pre-line"
              style={{ color: "#334155" }}
            >
              {invoice.notes}
            </p>
          </div>
        )}

      <PdfFooter
        context={context}
        referenceLabel="Invoice Reference"
        referenceValue={invoice.invoiceNumber}
        thankYouText={
          isPaid
            ? "Thank you for your payment."
            : "Thank you for your business."
        }
        noticeText={
          isPaid
            ? "This invoice is fully paid. Please retain this document for your records."
            : "Please remit payment by the due date to avoid late fees. Reference the invoice number when making payment."
        }
      />
    </div>
  );
});
