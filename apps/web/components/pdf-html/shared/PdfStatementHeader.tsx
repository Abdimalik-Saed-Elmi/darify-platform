import React, { type ReactNode } from "react";
import type { CompanyPdfContext } from "../types";
import { PdfHeaderLogo } from "./PdfHeaderLogo";
import { formatPdfDate } from "./helpers";

/**
 * The header row of a statement PDF: the Company block (logo, name, subtitle,
 * website) on the left and the document title, generated date and a one-line
 * scope on the right.
 *
 * Extracted unchanged from UnitUtilityStatementPdfTemplate so the association
 * owner statement (brief 8 section E) reuses it instead of copying it. The
 * markup is exactly what that template rendered: same elements, classes and
 * styles, in the same order.
 */
export function PdfStatementHeader({
  context,
  title,
  generatedAt,
  scope,
}: {
  context: CompanyPdfContext;
  title: string;
  generatedAt: string | Date;
  /** The line under "Generated …" (e.g. "Pending unpaid bills only · Water"). */
  scope: ReactNode;
}) {
  return (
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
          {title}
        </h1>
        <p className="text-xs mt-1" style={{ color: "#64748b" }}>
          Generated {formatPdfDate(generatedAt)}
        </p>
        <p className="text-[10px] mt-0.5" style={{ color: "#64748b" }}>
          {scope}
        </p>
      </div>
    </div>
  );
}
