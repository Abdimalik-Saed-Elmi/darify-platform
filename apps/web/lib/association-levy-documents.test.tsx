import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_PDF_CONTEXT } from "@/components/pdf-html/types";
import { AssocLevyNoticePdfTemplate } from "@/components/pdf-html/AssocLevyNoticePdfTemplate";
import { AssocLevyReceiptPdfTemplate } from "@/components/pdf-html/AssocLevyReceiptPdfTemplate";
import { associationDocumentLabels, type LevyNoticePrintable, type LevyReceiptPrintable } from "./association-levy-documents";

/**
 * Brief 9 AS, round 6 R6-D-3, on the web template: every printed levy notice and receipt names its
 * association, as a TEST. The API's printable data has its own test (sukaan-api
 * src/business/assoc/levy-printables.test.ts). LVY-2026-00001 and LRC-2026-00001 exist once in each
 * association of a Company, so the rendered document must say whose it is.
 */

const notice = (name: string): LevyNoticePrintable => ({
  document: "LEVY_NOTICE",
  title: `${name}: Levy notice LVY-2026-00001`,
  issuer: `Issued by Hodan Property Ltd for ${name}`,
  association: { id: "a1", name },
  company: { name: "Hodan Property Ltd" },
  currency: "USD",
  owner: { personId: "p1", name: "Faadumo Ali" },
  unit: { unitId: "u1", unitNumber: "3A" },
  levy: {
    id: "l1",
    levyNumber: "LVY-2026-00001",
    periodStart: "2026-03-01T00:00:00.000Z",
    periodEnd: "2026-03-31T00:00:00.000Z",
    dueDate: "2026-03-05T00:00:00.000Z",
    amountMinor: 10_000,
    paidMinor: 0,
    outstandingMinor: 10_000,
    reopened: true,
    reopenedOn: "2026-03-09T08:00:00.000Z",
    reopenings: [{ reopenedAt: "2026-03-09T08:00:00.000Z", receiptNumber: "LRC-2026-00001", amountMinor: 4_000, reason: "Cheque bounced" }],
  },
  generatedAt: "2026-03-10T00:00:00.000Z",
});

const receipt = (name: string): LevyReceiptPrintable => ({
  document: "LEVY_RECEIPT",
  title: `${name}: Receipt LRC-2026-00001`,
  issuer: `Issued by Hodan Property Ltd for ${name}`,
  association: { id: "a1", name },
  company: { name: "Hodan Property Ltd" },
  currency: "USD",
  owner: { personId: "p1", name: "Faadumo Ali" },
  receipt: {
    id: "r1",
    receiptNumber: "LRC-2026-00001",
    paidAt: "2026-03-03T00:00:00.000Z",
    amountMinor: 4_000,
    status: "CANCELLED",
    cancelledAt: "2026-03-09T08:00:00.000Z",
    cancelReason: "Cheque bounced",
    allocations: [{ sequence: 1, levyNumber: "LVY-2026-00001", periodStart: "2026-03-01T00:00:00.000Z", amountMinor: 4_000 }],
    unappliedMinor: 0,
  },
  generatedAt: "2026-03-10T00:00:00.000Z",
});

const count = (html: string, s: string) => html.split(s).length - 1;

describe("R6-D-3: the web levy notice and receipt name their association", () => {
  it.each(["Waberi Heights Owners", "Hodan Towers Owners"])("the levy notice of %s names it in the header, its block and the footer", (name) => {
    const html = renderToStaticMarkup(<AssocLevyNoticePdfTemplate notice={notice(name)} context={DEFAULT_PDF_CONTEXT} />);
    expect(html).toContain(`${name} · LVY-2026-00001`); // header scope and footer reference
    expect(count(html, `${name} · LVY-2026-00001`)).toBeGreaterThanOrEqual(2);
    expect(html).toMatch(new RegExp(`data-testid="association-name"[^>]*>${name}<`));
    // R6-D-1: the reopened mark, with its date.
    expect(html).toMatch(/data-testid="reopened"/);
    expect(html).toContain("Reopened Mar 9, 2026");
  });

  it.each(["Waberi Heights Owners", "Hodan Towers Owners"])("the receipt of %s names it in the header, its block and the footer", (name) => {
    const html = renderToStaticMarkup(<AssocLevyReceiptPdfTemplate receipt={receipt(name)} context={DEFAULT_PDF_CONTEXT} />);
    expect(count(html, `${name} · LRC-2026-00001`)).toBeGreaterThanOrEqual(2);
    expect(html).toMatch(new RegExp(`data-testid="association-name"[^>]*>${name}<`));
    expect(html).toContain("CANCELLED Mar 9, 2026");
  });

  it("refuses to print either document without its association's name", () => {
    expect(() => associationDocumentLabels(notice("  "))).toThrow(/association's name/);
    expect(() => renderToStaticMarkup(<AssocLevyReceiptPdfTemplate receipt={receipt("")} context={DEFAULT_PDF_CONTEXT} />)).toThrow(/association's name/);
  });
});
