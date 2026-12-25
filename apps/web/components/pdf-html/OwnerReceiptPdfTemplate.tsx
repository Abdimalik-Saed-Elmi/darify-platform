"use client";

import React, { forwardRef, type ReactNode } from "react";
import type { CompanyPdfContext } from "./types";
import { PdfFooter } from "./shared/PdfFooter";
import { PdfHeaderLogo } from "./shared/PdfHeaderLogo";
import { brandGradient, formatPdfMoney, statusBadgeStyle } from "./shared/helpers";
import {
  formatOwnerInvoiceDate,
  formatOwnerInvoicePeriod,
  formatPeriodMonth,
  paymentSourceLabel,
  type OwnerInvoicePayment,
} from "@/lib/owner-invoices";

export type OwnerReceiptPdfTemplateProps = {
  payment: OwnerInvoicePayment;
  context: CompanyPdfContext;
};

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

function Row({ label, children, last }: { label: string; children: ReactNode; last?: boolean }) {
  return (
    <tr style={last ? undefined : { borderBottom: "1px solid #e5e7eb" }}>
      <td className="py-2 px-3" style={{ color: "#475569" }}>
        {label}
      </td>
      <td className="py-2 px-3 font-semibold" style={{ color: "#0f172a" }}>
        {children}
      </td>
    </tr>
  );
}

/**
 * A4 Receipt for an Owner Invoice Payment — shows whether it was paid from
 * the Owner's balance or into a Cash & Bank Account, and what is still owed.
 */
export const OwnerReceiptPdfTemplate = forwardRef<
  HTMLDivElement,
  OwnerReceiptPdfTemplateProps
>(function OwnerReceiptPdfTemplate({ payment, context }, ref) {
  const money = (n: number) => formatPdfMoney(n, context.currency);
  const headerGradient = brandGradient(context.brandColor, context.accentColor);
  const fromBalance = payment.source === "OWNER_BALANCE";
  const settled = payment.invoiceBalanceAfter <= 0.005;
  const badge = statusBadgeStyle(
    payment.isCancelled ? "CANCELLED" : settled ? "PAID" : "PARTIALLY_PAID",
  );
  const inv = payment.ownerInvoice;

  return (
    <div ref={ref} style={{ width: "210mm", backgroundColor: "#ffffff" }}>
      <div
        data-pdf-page
        className="w-[210mm] pt-[6mm] px-[12mm] pb-[10mm] flex flex-col"
        style={{
          boxSizing: "border-box",
          backgroundColor: "#ffffff",
          color: "#1a1a1a",
          minWidth: "210mm",
          maxWidth: "210mm",
          minHeight: "297mm",
          position: "relative",
          fontFamily:
            '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
        }}
      >
        {payment.isCancelled && (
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
            }}
          >
            CANCELLED
          </div>
        )}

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
              style={{ color: "#0f172a", fontSize: "24px", letterSpacing: "0.02em" }}
            >
              PAYMENT RECEIPT
            </h1>
            <p className="text-xs mt-1" style={{ color: "#64748b" }}>
              Issued {formatOwnerInvoiceDate(payment.paidAt)}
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
              {badge.label}
            </div>
          </div>
        </div>

        {payment.isCancelled && (
          <div
            className="mb-4 px-3 py-2 rounded text-[11px]"
            style={{ backgroundColor: "#fef2f2", border: "1px solid #fecaca", color: "#991b1b" }}
          >
            <strong>This payment was cancelled</strong>
            {payment.cancelledAt ? ` on ${formatOwnerInvoiceDate(payment.cancelledAt)}` : ""}
            {payment.cancelReason ? ` — ${payment.cancelReason}` : ""}. Its amount no longer counts
            towards the owner invoice.
          </div>
        )}

        {/* Banner */}
        <div className="flex justify-between items-end mb-4">
          <div>
            <h2 className="text-xl font-normal">
              Receipt{" "}
              <span className="font-bold uppercase" style={{ color: context.brandColor }}>
                #{payment.receiptNumber}
              </span>
            </h2>
            <p className="text-xs mt-1" style={{ color: "#4b5563" }}>
              {settled
                ? "This payment settles the owner invoice in full."
                : "Part payment — a balance remains on the owner invoice."}
            </p>
          </div>
          <div className="text-right">
            <p
              className="text-[10px] uppercase tracking-widest font-bold"
              style={{ color: "#15803d" }}
            >
              Amount Paid
            </p>
            <p className="text-2xl font-bold tabular-nums" style={{ color: "#15803d" }}>
              {money(payment.amount)}
            </p>
            <p className="text-[10px] mt-0.5" style={{ color: "#4b5563" }}>
              {paymentSourceLabel(payment)}
            </p>
          </div>
        </div>

        {/* Received from + invoice */}
        <div className="grid grid-cols-2 gap-6 mb-4">
          <div>
            <SectionTitle>Received From (Owner)</SectionTitle>
            <div className="space-y-0.5 text-sm">
              <p className="font-bold uppercase" style={{ color: "#0f172a" }}>
                {payment.owner.name}
              </p>
              {payment.owner.phone && (
                <p className="text-xs" style={{ color: "#475569" }}>
                  {payment.owner.phone}
                </p>
              )}
              {payment.owner.email && (
                <p className="text-xs" style={{ color: "#475569" }}>
                  {payment.owner.email}
                </p>
              )}
            </div>
          </div>
          <div>
            <SectionTitle>Owner Invoice</SectionTitle>
            <div className="space-y-0.5 text-sm">
              <p className="font-bold" style={{ color: context.brandColor }}>
                {inv.invoiceNumber}
              </p>
              <p className="text-xs" style={{ color: "#475569" }}>
                Owner service charge — {formatPeriodMonth(inv.periodStart)}
              </p>
              <p className="text-xs" style={{ color: "#475569" }}>
                {formatOwnerInvoicePeriod(inv.periodStart, inv.periodEnd)}
              </p>
            </div>
          </div>
        </div>

        {/* Details */}
        <div className="mb-4">
          <h3 className="text-base font-bold mb-2">Payment Details</h3>
          <div className="border-2" style={{ borderColor: "#0f172a" }}>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-white text-[11px] font-bold uppercase" style={{ background: headerGradient }}>
                  <th
                    className="py-2 px-3 border-r"
                    style={{ borderColor: "rgba(255,255,255,0.2)", width: "40%" }}
                  >
                    Field
                  </th>
                  <th className="py-2 px-3" style={{ width: "60%" }}>
                    Value
                  </th>
                </tr>
              </thead>
              <tbody className="text-[12px]">
                <Row label="Paid">
                  {fromBalance ? (
                    <>
                      Paid from balance
                      <span className="block text-[11px] font-normal" style={{ color: "#64748b" }}>
                        Taken from the owner&apos;s balance with {context.companyName}
                      </span>
                    </>
                  ) : (
                    paymentSourceLabel(payment)
                  )}
                </Row>
                {fromBalance && (
                  <Row label="Owner balance after">
                    <span className="tabular-nums">{payment.ownerBalanceAfter == null ? "—" : money(payment.ownerBalanceAfter)}</span>
                  </Row>
                )}
                {!fromBalance && payment.paymentMethod && (
                  <Row label="Payment method">{payment.paymentMethod.name}</Row>
                )}
                {!fromBalance && payment.account && (
                  <Row label="Received into">{payment.account.name}</Row>
                )}
                {payment.reference && <Row label="Reference">{payment.reference}</Row>}
                <Row label="Payment date">{formatOwnerInvoiceDate(payment.paidAt)}</Row>
                <Row label="Invoice total">
                  <span className="tabular-nums">{money(inv.totalAmount)}</span>
                </Row>
                <Row label="Received by" last={!payment.recordedBy}>
                  {payment.recordedBy?.name ?? context.companyName}
                </Row>
              </tbody>
            </table>
          </div>
        </div>

        {/* Notes + summary */}
        <div className="grid grid-cols-2 gap-6 mb-4">
          <div>
            <SectionTitle>Notes</SectionTitle>
            <p className="text-[11px] whitespace-pre-line" style={{ color: "#334155" }}>
              {payment.notes ||
                "Thank you for your payment. Please retain this receipt for your records."}
            </p>
          </div>
          <div>
            <SectionTitle>Summary</SectionTitle>
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span style={{ color: "#475569" }}>Amount paid</span>
                <span className="font-bold tabular-nums" style={{ color: "#15803d" }}>
                  {money(payment.amount)}
                </span>
              </div>
              <div
                className="flex justify-between items-center mt-2 px-3 py-2 rounded"
                style={{
                  background: settled ? "#dcfce7" : "#fef3c7",
                  color: settled ? "#15803d" : "#a16207",
                }}
              >
                <span className="text-xs font-bold uppercase tracking-wide">
                  Outstanding after this payment
                </span>
                <span className="font-bold tabular-nums" style={{ fontSize: "14px" }}>
                  {money(payment.invoiceBalanceAfter)}
                </span>
              </div>
            </div>
          </div>
        </div>

        <PdfFooter
          context={context}
          referenceLabel="Receipt Reference"
          referenceValue={payment.receiptNumber}
          thankYouText="Thank you for your payment."
          noticeText="This receipt confirms the amount above was received against the owner invoice shown. Please retain it for your records."
        />
      </div>
    </div>
  );
});
