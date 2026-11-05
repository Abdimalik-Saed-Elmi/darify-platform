"use client";

import React, { forwardRef } from "react";
import type { CompanyPdfContext } from "./types";
import { PdfFooter } from "./shared/PdfFooter";
import { PdfHeaderLogo } from "./shared/PdfHeaderLogo";
import {
  brandGradient,
  formatPdfDate,
  formatPdfMoney,
} from "./shared/helpers";
import { formatUnitContext } from "@/lib/format-unit-label";
import {
  BILL_STATUS_BADGE,
  UTILITY_TYPE_BADGE,
  type UtilityBill,
} from "@/app/dashboard/utility/_components/types";

export type BillPdfData = UtilityBill;

export type BillPdfTemplateProps = {
  bill: BillPdfData;
  context: CompanyPdfContext;
};

function billStatusBadgeStyle(status: UtilityBill["status"]) {
  switch (status) {
    case "PAID":
      return {
        background: "#dcfce7",
        color: "#15803d",
        border: "#86efac",
      };
    case "SENT":
    case "DRAFT":
      return {
        background: "#dbeafe",
        color: "#1d4ed8",
        border: "#93c5fd",
      };
    case "CANCELLED":
      return {
        background: "#fee2e2",
        color: "#b91c1c",
        border: "#fca5a5",
      };
  }
}

export const BillPdfTemplate = forwardRef<HTMLDivElement, BillPdfTemplateProps>(
  function BillPdfTemplate({ bill, context }, ref) {
    const isWaste = bill.utilityCompany.type === "WASTE";
    const isPaid = bill.status === "PAID";
    const statusLabel = BILL_STATUS_BADGE[bill.status].label.toUpperCase();
    const typeLabel = UTILITY_TYPE_BADGE[bill.utilityCompany.type].label;
    const badge = billStatusBadgeStyle(bill.status);
    const headerGradient = brandGradient(context.brandColor, context.accentColor);

    const periodLabel =
      bill.billingPeriodStart && bill.billingPeriodEnd
        ? `${formatPdfDate(bill.billingPeriodStart)} – ${formatPdfDate(bill.billingPeriodEnd)}`
        : formatPdfDate(bill.issueDate);

    const unitLabel = bill.unit
      ? formatUnitContext(bill.unit.building.name, bill.unit.unitNumber)
      : bill.utilityCustomer.houseNo;

    const paymentInstructions =
      bill.utilityCompany.paymentInstructions ||
      (context.show.bankDetails ? context.bankDetails : null);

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
        <div className="flex justify-between items-start mb-3">
          <div
            className="flex items-center gap-4 shrink-0"
            style={{ maxWidth: "60%" }}
          >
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
              UTILITY BILL
            </h1>
            <p className="text-xs mt-1" style={{ color: "#64748b" }}>
              Issued {formatPdfDate(bill.issueDate)}
            </p>
            <p className="text-[10px] mt-0.5" style={{ color: "#64748b" }}>
              {typeLabel} · {bill.utilityCompany.name}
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

        <div className="flex justify-between items-end mb-4">
          <div>
            <h2 className="text-xl font-normal">
              Bill{" "}
              <span
                className="font-bold uppercase"
                style={{ color: context.brandColor }}
              >
                #{bill.billNumber}
              </span>
            </h2>
            <p className="text-xs mt-1" style={{ color: "#4b5563" }}>
              {isPaid
                ? "This utility bill has been paid in full."
                : "Please settle this bill by the due date."}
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
              {formatPdfMoney(bill.totalAmount, context.currency)}
            </p>
            {bill.dueDate && (
              <p className="text-[10px] mt-0.5" style={{ color: "#4b5563" }}>
                Due {formatPdfDate(bill.dueDate)}
              </p>
            )}
          </div>
        </div>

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
                {bill.utilityCustomer.customerName}
              </p>
              {bill.utilityCustomer.area && (
                <p className="text-xs" style={{ color: "#475569" }}>
                  {bill.utilityCustomer.area}
                </p>
              )}
              <p className="text-xs" style={{ color: "#475569" }}>
                {bill.utilityCustomer.houseNo}
              </p>
            </div>
          </div>
          <div>
            <h4
              className="text-sm font-bold border-b-2 pb-1 mb-2"
              style={{ borderColor: "#0f172a" }}
            >
              Service Location
            </h4>
            <div className="space-y-0.5 text-sm">
              <p className="font-bold" style={{ color: "#0f172a" }}>
                {unitLabel}
              </p>
              <p className="text-xs" style={{ color: "#475569" }}>
                Billing period: {periodLabel}
              </p>
              <p className="text-xs" style={{ color: "#475569" }}>
                Service: {typeLabel}
              </p>
            </div>
          </div>
        </div>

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
                    style={{ borderColor: "rgba(255,255,255,0.2)", width: "55%" }}
                  >
                    Description
                  </th>
                  <th
                    className="py-2 px-3 border-r text-center"
                    style={{ borderColor: "rgba(255,255,255,0.2)", width: "20%" }}
                  >
                    Usage
                  </th>
                  <th
                    className="py-2 px-3 text-right"
                    style={{ width: "25%" }}
                  >
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {isWaste ? (
                  <tr
                    className="text-[12px]"
                    style={{ borderBottom: "1px solid #e5e7eb" }}
                  >
                    <td className="py-3 px-3 align-top">
                      <p className="font-bold" style={{ color: "#0f172a" }}>
                        Fixed waste management fee
                      </p>
                      <p
                        className="text-[10px] mt-0.5"
                        style={{ color: "#64748b" }}
                      >
                        Flat amount for this period
                      </p>
                    </td>
                    <td
                      className="py-3 px-3 text-center text-[10px] align-top"
                      style={{ color: "#475569" }}
                    >
                      —
                    </td>
                    <td
                      className="py-3 px-3 text-right font-bold tabular-nums align-top"
                      style={{ color: "#0f172a" }}
                    >
                      {formatPdfMoney(bill.usageCost, context.currency)}
                    </td>
                  </tr>
                ) : (
                  <>
                    <tr
                      className="text-[12px]"
                      style={{ borderBottom: "1px solid #e5e7eb" }}
                    >
                      <td className="py-3 px-3 align-top">
                        <p className="font-bold" style={{ color: "#0f172a" }}>
                          {typeLabel} consumption
                        </p>
                        <p
                          className="text-[10px] mt-0.5"
                          style={{ color: "#64748b" }}
                        >
                          {bill.previousReading.toLocaleString()} →{" "}
                          {bill.currentReading.toLocaleString()} {bill.unitLabel}
                        </p>
                      </td>
                      <td
                        className="py-3 px-3 text-center font-medium tabular-nums align-top"
                        style={{ color: "#0f172a" }}
                      >
                        {bill.unitsUsed.toLocaleString()} {bill.unitLabel}
                      </td>
                      <td
                        className="py-3 px-3 text-right font-bold tabular-nums align-top"
                        style={{ color: "#0f172a" }}
                      >
                        {formatPdfMoney(bill.usageCost, context.currency)}
                      </td>
                    </tr>
                    <tr
                      className="text-[10px]"
                      style={{ borderBottom: "1px solid #e5e7eb" }}
                    >
                      <td className="py-2 px-3" colSpan={3} style={{ color: "#64748b" }}>
                        Rate: {formatPdfMoney(bill.ratePerUnit, context.currency)} per{" "}
                        {bill.unitLabel}
                      </td>
                    </tr>
                  </>
                )}
                {bill.previousBalance > 0 && (
                  <tr
                    className="text-[12px]"
                    style={{ borderBottom: "1px solid #e5e7eb" }}
                  >
                    <td className="py-3 px-3 align-top">
                      <p className="font-bold" style={{ color: "#0f172a" }}>
                        Previous balance
                      </p>
                    </td>
                    <td className="py-3 px-3 text-center align-top">—</td>
                    <td
                      className="py-3 px-3 text-right font-bold tabular-nums align-top"
                      style={{ color: "#a16207" }}
                    >
                      {formatPdfMoney(bill.previousBalance, context.currency)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-6 mb-4">
          <div>
            {paymentInstructions ? (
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
                  {paymentInstructions}
                </p>
              </div>
            ) : bill.notes ? (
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
                  {bill.notes}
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
                <p className="text-[11px]" style={{ color: "#334155" }}>
                  Please reference bill number {bill.billNumber} when making
                  payment.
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
              {!isWaste && (
                <div className="flex justify-between">
                  <span style={{ color: "#475569" }}>Usage cost</span>
                  <span className="font-medium tabular-nums">
                    {formatPdfMoney(bill.usageCost, context.currency)}
                  </span>
                </div>
              )}
              {bill.previousBalance > 0 && (
                <div className="flex justify-between">
                  <span style={{ color: "#475569" }}>Previous balance</span>
                  <span className="font-medium tabular-nums">
                    {formatPdfMoney(bill.previousBalance, context.currency)}
                  </span>
                </div>
              )}
              <div
                className="flex justify-between pt-2 mt-1 border-t-2"
                style={{ borderColor: "#0f172a" }}
              >
                <span className="font-bold">Total</span>
                <span className="font-bold tabular-nums">
                  {formatPdfMoney(bill.totalAmount, context.currency)}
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
                  {isPaid ? "Paid" : "Amount Due"}
                </span>
                <span
                  className="font-bold tabular-nums"
                  style={{ fontSize: "16px" }}
                >
                  {formatPdfMoney(
                    isPaid ? bill.totalAmount : bill.totalAmount,
                    context.currency,
                  )}
                </span>
              </div>
              {isPaid && bill.paidAt && (
                <p className="text-[10px] text-right" style={{ color: "#64748b" }}>
                  Paid on {formatPdfDate(bill.paidAt)}
                </p>
              )}
            </div>
          </div>
        </div>

        {bill.notes && paymentInstructions && (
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
              {bill.notes}
            </p>
          </div>
        )}

        <PdfFooter
          context={context}
          referenceLabel="Bill Reference"
          referenceValue={bill.billNumber}
          thankYouText={
            isPaid
              ? "Thank you for your payment."
              : "Thank you for your business."
          }
          noticeText={
            isPaid
              ? "This bill is fully paid. Please retain this document for your records."
              : "Please remit payment by the due date. Reference the bill number when making payment."
          }
        />
      </div>
    );
  },
);
