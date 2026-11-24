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
import type { FinancialPaymentDetail } from "@/app/dashboard/admin/financial/_components/types";
import { decodeHtmlEntities } from "@/lib/decode-html-entities";

export type PaymentReceiptPdfTemplateProps = {
  payment: FinancialPaymentDetail;
  context: CompanyPdfContext;
};

function formatDiscount(
  type: FinancialPaymentDetail["discountType"],
  value: number | null | undefined,
  currency: string,
): string | null {
  if (!type || type === "NONE" || value == null) return null;
  if (type === "PERCENTAGE") return `${value}%`;
  return formatPdfMoney(value, currency);
}

export const PaymentReceiptPdfTemplate = forwardRef<
  HTMLDivElement,
  PaymentReceiptPdfTemplateProps
>(function PaymentReceiptPdfTemplate({ payment, context }, ref) {
  const headerGradient = brandGradient(context.brandColor, context.accentColor);
  const status = payment.status;
  const badge = statusBadgeStyle(status);
  const isFullyPaid = status === "PAID";

  const remaining = payment.invoice?.balance ?? 0;
  const discount = formatDiscount(
    payment.discountType,
    payment.discountValue,
    context.currency,
  );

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
            style={{
              color: "#0f172a",
              fontSize: "24px",
              letterSpacing: "0.02em",
            }}
          >
            PAYMENT RECEIPT
          </h1>
          <p className="text-xs mt-1" style={{ color: "#64748b" }}>
            Issued {formatPdfDate(payment.paidAt)}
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

      {/* Big banner */}
      <div className="flex justify-between items-end mb-4">
        <div>
          <h2 className="text-xl font-normal">
            Receipt{" "}
            <span
              className="font-bold uppercase"
              style={{ color: context.brandColor }}
            >
              #{payment.receiptNumber}
            </span>
          </h2>
          <p className="text-xs mt-1" style={{ color: "#4b5563" }}>
            {isFullyPaid
              ? "This payment fully settles the linked invoice."
              : "This is a partial payment receipt. A balance remains."}
          </p>
        </div>
        <div className="text-right">
          <p
            className="text-[10px] uppercase tracking-widest font-bold"
            style={{ color: "#15803d" }}
          >
            Amount Paid
          </p>
          <p
            className="text-2xl font-bold tabular-nums"
            style={{ color: "#15803d" }}
          >
            {formatPdfMoney(payment.amount, context.currency)}
          </p>
          <p className="text-[10px] mt-0.5" style={{ color: "#4b5563" }}>
            {payment.paymentMethod.name} · {decodeHtmlEntities(payment.paymentMonth)}
          </p>
        </div>
      </div>

      {/* Received From + Property/Invoice */}
      <div className="grid grid-cols-2 gap-6 mb-4">
        <div>
          <h4
            className="text-sm font-bold border-b-2 pb-1 mb-2"
            style={{ borderColor: "#0f172a" }}
          >
            Received From
          </h4>
          <div className="space-y-0.5 text-sm">
            <p className="font-bold uppercase" style={{ color: "#0f172a" }}>
              {payment.tenant.displayName || "—"}
            </p>
            {payment.tenant.contactPhone && (
              <p className="text-xs" style={{ color: "#475569" }}>
                {payment.tenant.contactPhone}
              </p>
            )}
            {payment.tenant.contactEmail && (
              <p className="text-xs" style={{ color: "#475569" }}>
                {payment.tenant.contactEmail}
              </p>
            )}
          </div>
        </div>
        <div>
          <h4
            className="text-sm font-bold border-b-2 pb-1 mb-2"
            style={{ borderColor: "#0f172a" }}
          >
            Property &amp; Invoice
          </h4>
          <div className="space-y-0.5 text-sm">
            {payment.unit ? (
              <>
                <p className="font-bold" style={{ color: "#0f172a" }}>
                  {payment.unit.building.name}
                </p>
                <p className="text-xs" style={{ color: "#475569" }}>
                  {payment.unit.unitNumber}
                </p>
              </>
            ) : (
              <p style={{ color: "#475569" }}>—</p>
            )}
            {payment.invoice && (
              <p className="text-xs" style={{ color: "#475569" }}>
                Applied to{" "}
                <span
                  className="font-semibold"
                  style={{ color: context.brandColor }}
                >
                  {payment.invoice.invoiceNumber}
                </span>
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Payment details table */}
      <div className="mb-4">
        <h3 className="text-base font-bold mb-2">Payment Details</h3>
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
              <tr style={{ borderBottom: "1px solid #e5e7eb" }}>
                <td className="py-2 px-3" style={{ color: "#475569" }}>
                  Payment method
                </td>
                <td className="py-2 px-3 font-semibold" style={{ color: "#0f172a" }}>
                  {payment.paymentMethod.name}
                </td>
              </tr>
              <tr style={{ borderBottom: "1px solid #e5e7eb" }}>
                <td className="py-2 px-3" style={{ color: "#475569" }}>
                  Account received to
                </td>
                <td className="py-2 px-3 font-semibold" style={{ color: "#0f172a" }}>
                  {payment.account.name}
                </td>
              </tr>
              {payment.ownerAccount && (
                <tr style={{ borderBottom: "1px solid #e5e7eb" }}>
                  <td className="py-2 px-3" style={{ color: "#475569" }}>
                    Owner account credited
                  </td>
                  <td className="py-2 px-3 font-semibold" style={{ color: "#0f172a" }}>
                    {payment.ownerAccount.owner.name}
                    <span
                      className="block text-[11px] font-normal"
                      style={{ color: "#64748b" }}
                    >
                      Net{" "}
                      {formatPdfMoney(
                        payment.ownerAccount.netAmount,
                        context.currency,
                      )}{" "}
                      after fees
                    </span>
                  </td>
                </tr>
              )}
              <tr style={{ borderBottom: "1px solid #e5e7eb" }}>
                <td className="py-2 px-3" style={{ color: "#475569" }}>
                  Payment date
                </td>
                <td className="py-2 px-3 font-semibold" style={{ color: "#0f172a" }}>
                  {formatPdfDate(payment.paidAt)}
                </td>
              </tr>
              <tr style={{ borderBottom: "1px solid #e5e7eb" }}>
                <td className="py-2 px-3" style={{ color: "#475569" }}>
                  Payment month
                </td>
                <td className="py-2 px-3 font-semibold" style={{ color: "#0f172a" }}>
                  {decodeHtmlEntities(payment.paymentMonth)}
                  {payment.paymentPeriod
                    ? ` (${decodeHtmlEntities(payment.paymentPeriod)})`
                    : ""}
                </td>
              </tr>
              {payment.billedAmount != null && (
                <tr style={{ borderBottom: "1px solid #e5e7eb" }}>
                  <td className="py-2 px-3" style={{ color: "#475569" }}>
                    Billed amount
                  </td>
                  <td className="py-2 px-3 font-semibold tabular-nums" style={{ color: "#0f172a" }}>
                    {formatPdfMoney(payment.billedAmount, context.currency)}
                  </td>
                </tr>
              )}
              {discount && (
                <tr style={{ borderBottom: "1px solid #e5e7eb" }}>
                  <td className="py-2 px-3" style={{ color: "#475569" }}>
                    Discount
                  </td>
                  <td className="py-2 px-3 font-semibold" style={{ color: "#0f172a" }}>
                    {discount}
                  </td>
                </tr>
              )}
              {payment.recordedBy && (
                <tr>
                  <td className="py-2 px-3" style={{ color: "#475569" }}>
                    Received by
                  </td>
                  <td className="py-2 px-3 font-semibold" style={{ color: "#0f172a" }}>
                    {payment.recordedBy.name}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Summary block + notes */}
      <div className="grid grid-cols-2 gap-6 mb-4">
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
            {decodeHtmlEntities(payment.notes) ||
              "Thank you for your prompt payment. Please retain this receipt for your records."}
          </p>
        </div>
        <div>
          <h4
            className="text-sm font-bold border-b-2 pb-1 mb-2"
            style={{ borderColor: "#0f172a" }}
          >
            Summary
          </h4>
          <div className="space-y-1 text-sm">
            <div className="flex justify-between">
              <span style={{ color: "#475569" }}>Amount paid</span>
              <span className="font-bold tabular-nums" style={{ color: "#15803d" }}>
                {formatPdfMoney(payment.amount, context.currency)}
              </span>
            </div>
            {payment.invoice && (
              <div className="flex justify-between">
                <span style={{ color: "#475569" }}>Invoice balance after</span>
                <span className="font-medium tabular-nums">
                  {formatPdfMoney(remaining, context.currency)}
                </span>
              </div>
            )}
            <div
              className="flex justify-between items-center mt-2 px-3 py-2 rounded"
              style={{
                background: isFullyPaid
                  ? "#dcfce7"
                  : "#fef3c7",
                color: isFullyPaid ? "#15803d" : "#a16207",
              }}
            >
              <span className="text-xs font-bold uppercase tracking-wide">
                {isFullyPaid ? "Fully Settled" : "Partially Paid"}
              </span>
              <span
                className="font-bold tabular-nums"
                style={{ fontSize: "14px" }}
              >
                {isFullyPaid
                  ? "PAID"
                  : formatPdfMoney(remaining, context.currency)}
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
        noticeText="This receipt confirms the amount above has been received. Please retain it for your records."
      />
    </div>
  );
});
