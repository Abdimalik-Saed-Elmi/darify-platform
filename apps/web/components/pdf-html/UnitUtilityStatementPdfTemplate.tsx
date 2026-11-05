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
  formatUnitContext,
  formatUnitDisplay,
  formatUnitReference,
} from "@/lib/format-unit-label";
import {
  UTILITY_TYPE_BADGE,
  type UtilityType,
} from "@/app/dashboard/utility/_components/types";
import type {
  UnitPendingBillsStatement,
  UnitStatementPendingBill,
} from "@/app/dashboard/utility/_components/units/types";

export type UnitUtilityStatementPdfTemplateProps = {
  statement: UnitPendingBillsStatement;
  context: CompanyPdfContext;
};

const TYPE_ORDER: UtilityType[] = ["ELECTRICITY", "WATER", "WASTE"];

function billRowMeta(bill: UnitStatementPendingBill) {
  const isWaste = bill.utilityCompany.type === "WASTE";
  const period =
    bill.billingPeriodStart && bill.billingPeriodEnd
      ? `${formatPdfDate(bill.billingPeriodStart)} – ${formatPdfDate(bill.billingPeriodEnd)}`
      : formatPdfDate(bill.issueDate);
  const usage = isWaste
    ? "Fixed fee"
    : `${bill.unitsUsed} ${bill.unitLabel}`;
  return { period, usage, isWaste };
}

export const UnitUtilityStatementPdfTemplate = forwardRef<
  HTMLDivElement,
  UnitUtilityStatementPdfTemplateProps
>(function UnitUtilityStatementPdfTemplate({ statement, context }, ref) {
  const { unit, billsByType, totals, generatedAt } = statement;
  const headerGradient = brandGradient(context.brandColor, context.accentColor);
  const unitLabel = formatUnitContext(unit.building.name, unit.unitNumber);
  const unitDisplay = formatUnitDisplay(unit.unitNumber);
  const reference = formatUnitReference(unit.unitNumber);
  const pendingTypes = TYPE_ORDER.filter(
    (type) => (billsByType[type] ?? []).length > 0,
  );
  const pendingTypeLabels = pendingTypes
    .map((type) => UTILITY_TYPE_BADGE[type].label)
    .join(" · ");
  const totalByType: Record<UtilityType, number> = {
    ELECTRICITY: totals.electricity,
    WATER: totals.water,
    WASTE: totals.waste,
  };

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
          </div>
        </div>

        <div className="text-right shrink-0">
          <h1
            className="font-bold tracking-tight"
            style={{ color: "#0f172a", fontSize: "24px", letterSpacing: "0.02em" }}
          >
            UTILITY STATEMENT
          </h1>
          <p className="text-xs mt-1" style={{ color: "#64748b" }}>
            Generated {formatPdfDate(generatedAt)}
          </p>
          <p className="text-[10px] mt-0.5" style={{ color: "#64748b" }}>
            Pending unpaid bills only
            {pendingTypeLabels ? ` · ${pendingTypeLabels}` : ""}
          </p>
        </div>
      </div>

      <div className="flex justify-between items-end mb-4">
        <div>
          <h2 className="text-xl font-normal">
            <span
              className="font-bold uppercase"
              style={{ color: context.brandColor }}
            >
              {unitDisplay}
            </span>
          </h2>
          <p className="text-xs mt-1" style={{ color: "#4b5563" }}>
            Combined unpaid utility statement for this unit.
          </p>
        </div>
        <div className="text-right">
          <p
            className="text-[10px] uppercase tracking-widest font-bold"
            style={{ color: "#64748b" }}
          >
            Total Due
          </p>
          <p
            className="text-2xl font-bold tabular-nums"
            style={{ color: context.brandColor }}
          >
            {formatPdfMoney(totals.grandTotal, context.currency)}
          </p>
          <p className="text-[10px] mt-0.5" style={{ color: "#4b5563" }}>
            {totals.billCount} pending bill{totals.billCount === 1 ? "" : "s"}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6 mb-4">
        <div>
          <h4
            className="text-sm font-bold border-b-2 pb-1 mb-2"
            style={{ borderColor: "#0f172a" }}
          >
            Unit Profile
          </h4>
          <div className="space-y-0.5 text-sm">
            <p className="font-bold" style={{ color: "#0f172a" }}>
              {unitLabel}
            </p>
            <p className="text-xs" style={{ color: "#475569" }}>
              Floor {unit.floorNumber}
              {unit.unitType ? ` · ${unit.unitType}` : ""}
              {unit.sizeSqm != null ? ` · ${unit.sizeSqm} m²` : ""}
            </p>
            {(unit.rooms != null || unit.bathrooms != null) && (
              <p className="text-xs" style={{ color: "#475569" }}>
                {unit.rooms != null ? `${unit.rooms} rooms` : null}
                {unit.rooms != null && unit.bathrooms != null ? " · " : null}
                {unit.bathrooms != null ? `${unit.bathrooms} baths` : null}
              </p>
            )}
            {unit.building.address && (
              <p className="text-xs" style={{ color: "#475569" }}>
                {unit.building.address}
              </p>
            )}
            <p className="text-xs" style={{ color: "#475569" }}>
              Status: {unit.status}
            </p>
          </div>
        </div>
        <div>
          <h4
            className="text-sm font-bold border-b-2 pb-1 mb-2"
            style={{ borderColor: "#0f172a" }}
          >
            Occupant
          </h4>
          <div className="space-y-0.5 text-sm">
            {unit.tenant ? (
              <>
                <p className="font-bold uppercase" style={{ color: "#0f172a" }}>
                  {unit.tenant.displayName || "Tenant"}
                </p>
                {unit.tenant.contactPhone && (
                  <p className="text-xs" style={{ color: "#475569" }}>
                    {unit.tenant.contactPhone}
                  </p>
                )}
                {unit.tenant.contactEmail && (
                  <p className="text-xs" style={{ color: "#475569" }}>
                    {unit.tenant.contactEmail}
                  </p>
                )}
              </>
            ) : (
              <p className="text-xs" style={{ color: "#64748b" }}>
                No active tenant on record
              </p>
            )}
          </div>
        </div>
      </div>

      {pendingTypes.length > 0 && (
        <div
          className="mb-4 grid gap-2 rounded-md border px-3 py-2.5 text-center"
          style={{
            borderColor: "#e2e8f0",
            backgroundColor: "#f8fafc",
            gridTemplateColumns: `repeat(${pendingTypes.length}, minmax(0, 1fr))`,
          }}
        >
          {pendingTypes.map((type) => (
            <div key={type}>
              <p
                className="text-[9px] uppercase tracking-wider font-bold"
                style={{ color: "#64748b" }}
              >
                {UTILITY_TYPE_BADGE[type].label}
              </p>
              <p
                className="text-sm font-bold tabular-nums"
                style={{ color: "#0f172a" }}
              >
                {formatPdfMoney(totalByType[type], context.currency)}
              </p>
            </div>
          ))}
        </div>
      )}

      {pendingTypes.map((type) => {
        const rows = billsByType[type] ?? [];
        const typeLabel = UTILITY_TYPE_BADGE[type].label;
        return (
          <div key={type} className="mb-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-bold" style={{ color: "#0f172a" }}>
                {typeLabel}
              </h3>
              <p className="text-[10px]" style={{ color: "#64748b" }}>
                {rows.length} bill{rows.length === 1 ? "" : "s"}
              </p>
            </div>

            <div className="border-2" style={{ borderColor: "#0f172a" }}>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr
                    className="text-white text-[10px] font-bold uppercase"
                    style={{ background: headerGradient }}
                  >
                    <th className="py-2 px-2 border-r" style={{ borderColor: "rgba(255,255,255,0.2)", width: "22%" }}>
                      Bill #
                    </th>
                    <th className="py-2 px-2 border-r" style={{ borderColor: "rgba(255,255,255,0.2)", width: "28%" }}>
                      Period
                    </th>
                    <th className="py-2 px-2 border-r text-center" style={{ borderColor: "rgba(255,255,255,0.2)", width: "14%" }}>
                      Usage
                    </th>
                    <th className="py-2 px-2 border-r text-center" style={{ borderColor: "rgba(255,255,255,0.2)", width: "16%" }}>
                      Due
                    </th>
                    <th className="py-2 px-2 text-right" style={{ width: "20%" }}>
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((bill) => {
                    const meta = billRowMeta(bill);
                    const badge = statusBadgeStyle(bill.displayStatus);
                    return (
                      <tr
                        key={bill.id}
                        className="text-[11px]"
                        style={{ borderBottom: "1px solid #e5e7eb" }}
                      >
                        <td className="py-2.5 px-2 align-top">
                          <p className="font-bold" style={{ color: "#0f172a" }}>
                            {bill.billNumber}
                          </p>
                          <p className="text-[9px]" style={{ color: "#64748b" }}>
                            {bill.utilityCompany.name}
                          </p>
                          <span
                            className="inline-flex mt-1 rounded-full"
                            style={{
                              backgroundColor: badge.background,
                              color: badge.color,
                              border: `1px solid ${badge.border}`,
                              padding: "1px 7px",
                              fontSize: "8px",
                              fontWeight: 700,
                              letterSpacing: "0.06em",
                            }}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 align-top" style={{ color: "#475569" }}>
                          {meta.period}
                        </td>
                        <td className="py-2.5 px-2 text-center align-top" style={{ color: "#475569" }}>
                          {meta.usage}
                        </td>
                        <td className="py-2.5 px-2 text-center align-top" style={{ color: "#475569" }}>
                          {formatPdfDate(bill.dueDate)}
                        </td>
                        <td
                          className="py-2.5 px-2 text-right align-top font-bold tabular-nums"
                          style={{ color: "#0f172a" }}
                        >
                          {formatPdfMoney(bill.totalAmount, context.currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}

      {totals.billCount === 0 && (
        <p
          className="mb-4 rounded border px-4 py-6 text-center text-sm"
          style={{ color: "#64748b", borderColor: "#e2e8f0" }}
        >
          This unit has no pending utility bills.
        </p>
      )}

      <div className="mt-auto">
        <PdfFooter
          context={context}
          referenceLabel="Statement"
          referenceValue={reference}
          thankYouText="Please settle all pending utility bills by their due dates."
          noticeText="This statement lists unpaid utility bills only (waste, water, and electricity)."
        />
      </div>
    </div>
  );
});
