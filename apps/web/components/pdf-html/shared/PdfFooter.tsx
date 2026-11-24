import React from "react";
import type { CompanyPdfContext } from "../types";
import { footerStrokeGradient } from "./helpers";

type Props = {
  context: CompanyPdfContext;
  /** Reference number printed bottom-right (e.g. invoice/receipt #). */
  referenceLabel: string;
  referenceValue: string;
  /** Headline shown to the recipient (e.g. "Thank you for your payment."). */
  thankYouText?: string;
  /** Override notice paragraph in the leftmost column. */
  noticeText?: string;
};

/**
 * Footer matching the EBB Air style (template/pdf.tsx) but adapted for
 * financial documents: contact strip, 3-column legal/notice/reference grid
 * and a brand-gradient stroke at the bottom.
 */
export function PdfFooter({
  context,
  referenceLabel,
  referenceValue,
  thankYouText = "Thank you for your business.",
  noticeText,
}: Props) {
  const { contact, brandColor, accentColor, footerText } = context;
  const showContactStrip =
    context.show.footerContact &&
    [contact.phone, contact.phoneAlt, contact.email].some((v) => v);

  const websiteText = context.show.website ? contact.website : null;
  const taxText = context.show.taxId ? context.taxId : null;

  return (
    <footer
      className="mt-4 pt-5 border-t-2"
      style={{ borderColor: "#e5e7eb" }}
    >
      {showContactStrip && (
        <div
          className="rounded-lg px-4 py-3 mb-4 text-center"
          style={{ backgroundColor: "#f8fafc", border: "1px solid #e2e8f0" }}
        >
          <p
            className="text-[9px] uppercase tracking-widest font-bold mb-2"
            style={{ color: "#64748b" }}
          >
            Customer support &amp; billing
          </p>
          <div className="flex flex-wrap justify-center items-center gap-x-6 gap-y-1">
            {contact.phone && (
              <span
                className="text-sm font-bold tracking-wide"
                style={{ color: brandColor, letterSpacing: "0.02em" }}
              >
                {contact.phone}
              </span>
            )}
            {contact.phone && (contact.phoneAlt || contact.email) && (
              <span
                className="font-light"
                style={{ color: "#cbd5e1" }}
                aria-hidden
              >
                |
              </span>
            )}
            {contact.phoneAlt && (
              <>
                <span
                  className="text-sm font-bold tracking-wide"
                  style={{ color: brandColor, letterSpacing: "0.02em" }}
                >
                  {contact.phoneAlt}
                </span>
                {contact.email && (
                  <span
                    className="font-light"
                    style={{ color: "#cbd5e1" }}
                    aria-hidden
                  >
                    |
                  </span>
                )}
              </>
            )}
            {contact.email && (
              <span
                className="text-sm font-bold tracking-wide"
                style={{ color: brandColor, letterSpacing: "0.02em" }}
              >
                {contact.email}
              </span>
            )}
          </div>
          {(contact.address || websiteText) && (
            <p
              className="text-[10px] mt-1.5"
              style={{ color: "#64748b" }}
            >
              {[contact.address, websiteText].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
      )}

      <div
        className="grid grid-cols-3 gap-4 text-[10px] leading-relaxed"
        style={{ color: "#475569" }}
      >
        <div>
          <h6
            className="font-bold uppercase tracking-wide mb-1.5 text-[9px]"
            style={{ color: "#0f172a" }}
          >
            Important notice
          </h6>
          <p>
            {noticeText ??
              "This document is generated electronically and is valid without a signature. Please retain a copy for your records."}
          </p>
        </div>
        <div>
          <h6
            className="font-bold uppercase tracking-wide mb-1.5 text-[9px]"
            style={{ color: "#0f172a" }}
          >
            {referenceLabel}
          </h6>
          <p>
            <span
              className="font-bold uppercase"
              style={{ color: brandColor }}
            >
              {referenceValue}
            </span>
          </p>
          <p className="mt-1">{thankYouText}</p>
        </div>
        <div>
          <h6
            className="font-bold uppercase tracking-wide mb-1.5 text-[9px]"
            style={{ color: "#0f172a" }}
          >
            Legal
          </h6>
          <p>
            © {new Date().getFullYear()} {context.companyName}. All rights
            reserved.
          </p>
          {taxText && (
            <p className="mt-1">
              <span style={{ color: "#0f172a", fontWeight: 600 }}>Tax ID:</span>{" "}
              {taxText}
            </p>
          )}
          {context.registrationNumber && (
            <p className="mt-1">Reg. {context.registrationNumber}</p>
          )}
        </div>
      </div>

      {footerText && (
        <div
          className="mt-4 pt-3 border-t text-[9px] text-center whitespace-pre-line"
          style={{ borderColor: "#e2e8f0", color: "#94a3b8" }}
        >
          {footerText}
        </div>
      )}

      <div
        className="w-full mt-4"
        style={{
          height: "10px",
          background: footerStrokeGradient(brandColor, accentColor),
          borderRadius: "0 0 2px 2px",
        }}
        aria-hidden
      />
    </footer>
  );
}
