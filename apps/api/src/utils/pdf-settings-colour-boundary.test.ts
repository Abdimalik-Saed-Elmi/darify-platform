import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { buildPdfSettingsFromCompany, resolveEffectivePdfContext } from "./pdf-settings";

/**
 * A DOCUMENT'S COLOUR NEVER COMES FROM THE COMPANY'S DASHBOARD PAIR.
 *
 * The owner ruled (18 November 2026, 21:10 section 3) that a dashboard colour failing contrast is
 * refused with the reason named. That refusal lives on the settings SCREEN; the API does not measure
 * contrast (queue item V), so a direct PUT can store an unreadable pair. That was judged acceptable
 * because such a pair paints nothing: the dashboard theme ignores it and the screen names it.
 *
 * **THAT BOUND WAS FALSE, AND THIS FILE IS WHY IT CANNOT COME BACK.** `pdf-settings.ts` fell through to
 * `company.primaryColor` for a document's `brandColor`, which is painted into the invoice, the bill, the
 * owner invoice and the association owner statement - including the line carrying the AMOUNT DUE. A
 * stored `#fffde0` would have printed what a tenant owes in near-white on white paper, and no screen in
 * that path measures anything. Worse, it needed no malice: the PDF settings form opened with the
 * dashboard pair already in its fields, so an administrator pressing Save persisted it.
 *
 * The orchestrator took the "it is bounded" recommendation and recorded it. A reviewer found the
 * surface. The bound was wrong, and the fix is this boundary rather than a second contrast recipe in the
 * API - because a ratio measured on one mix and painted with another is a number nobody measured.
 */
const company = {
  id: "665f0000000000000000c001",
  name: "Hamar Homes",
  // The pair a direct PUT can store today: white text on this measures about 1.1:1.
  primaryColor: "#fffde0",
  secondaryColor: "#fffff0",
  logo: null,
  phone: null,
  email: null,
  address: null,
  domain: null,
  taxNumber: null,
  updatedAt: new Date("2026-11-19T00:00:00.000Z"),
} as unknown as Parameters<typeof buildPdfSettingsFromCompany>[0];

describe("the document colour boundary", () => {
  it("PLANTED: the PDF settings form is not pre-filled with the dashboard pair", () => {
    const s = buildPdfSettingsFromCompany(company);
    expect(s.pdfBrandColor, "an unreadable primary must not arrive pre-filled in a document's field").not.toBe("#fffde0");
    expect(s.pdfAccentColor, "nor the secondary").not.toBe("#fffff0");
  });

  it("PLANTED: neither colour the form offers is any value from the company record", () => {
    /*
     * Asserted as "not either of the company's values" rather than "equals the baseline", so that
     * changing the baseline does not quietly make this test vacuous. What matters is the ABSENCE of a
     * path from the dashboard pair to a document, not which particular default fills the gap.
     */
    const s = buildPdfSettingsFromCompany(company);
    const fromCompany = [company.primaryColor, company.secondaryColor];
    expect(fromCompany).not.toContain(s.pdfBrandColor);
    expect(fromCompany).not.toContain(s.pdfAccentColor);
  });

  it("PLANTED: a company whose pair is a readable brand still does not reach a document", () => {
    /*
     * The boundary is not "unreadable colours are blocked" - it is "a document's colour comes from the
     * PDF settings screen". A readable pair must not leak either, or the next person will read the rule
     * as a contrast check and reinstate the fallback with a measurement bolted on.
     */
    const readable = { ...company, primaryColor: "#00467a", secondaryColor: "#ea9e18" } as typeof company;
    const s = buildPdfSettingsFromCompany(readable);
    expect(s.pdfBrandColor).not.toBe("#00467a");
    expect(s.pdfAccentColor).not.toBe("#ea9e18");
  });

  it("PLANTED: THE RESOLVED DOCUMENT COLOUR - the line that actually paints the amount due", async () => {
    /*
     * THE FIRST VERSION OF THIS FILE TESTED THE WRONG HALF, AND A REVIEWER SAID SO.
     *
     * The three cases above call `buildPdfSettingsFromCompany`, which is the FORM PRE-FILL. That was the
     * LIKELY route to the fault - the form opened with the dashboard pair in its fields and one Save
     * persisted it - but it is not the line that decides the colour a document is painted with. That is
     * `resolveEffectivePdfContext`, and reverting its `null` to `company.primaryColor` left all three
     * cases above GREEN while reprinting the amount-due line in the company's dashboard colour.
     *
     * So the fix's own proof was narrower than the sentence written about it - the same shape of fault
     * as the thing it was fixing. This case covers the dangerous half.
     *
     * The state it uses is REACHABLE, not contrived: `PUT /api/v1/admin/settings/pdf` with an empty
     * brand colour writes NULL to the column, so a persisted row with a cleared colour is exactly the
     * case where the old fallback fired. With no row at all the baseline won anyway.
     */
    const db = new FakePrisma();
    h.db = db;
    const c = await db.asGlobalClient.company.create({
      data: {
        name: "Hamar Homes",
        primaryColor: "#fffde0",
        secondaryColor: "#fffff0",
      } as never,
    });
    await db.asGlobalClient.companyPdfSettings.create({
      data: { companyId: c.id, pdfBrandColor: null, pdfAccentColor: null } as never,
    });

    const ctx = await resolveEffectivePdfContext(c.id);
    expect(ctx.brandColor, "a cleared brand colour must not fall through to the dashboard pair").not.toBe("#fffde0");
    expect(ctx.accentColor, "nor the accent").not.toBe("#fffff0");
    // And the company's own values are nowhere in the resolved context's colours.
    expect([ctx.brandColor, ctx.accentColor]).not.toContain("#fffde0");
    expect([ctx.brandColor, ctx.accentColor]).not.toContain("#fffff0");
  });
});
