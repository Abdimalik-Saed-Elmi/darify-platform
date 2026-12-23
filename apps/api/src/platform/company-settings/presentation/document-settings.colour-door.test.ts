import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * A DOCUMENT'S TWO COLOURS ENTER THROUGH THE SAME DOOR AS THE DASHBOARD'S.
 *
 * The owner, 19 November 2026, 06:30, section 4 (item X): "Six-digit, lower-cased hex only, on both
 * API routes and on pdfBrandColor / pdfAccentColor. The pdf pair also passes the same contrast
 * boundary as the dashboard pair. One validator; a colour that enters anywhere passes the same door."
 *
 * WHY IT MATTERS MORE HERE THAN ANYWHERE. `brandColor` is painted into the invoice, the bill, the
 * owner invoice and the association owner statement, including the line that carries the AMOUNT DUE
 * (src/utils/pdf-settings-colour-boundary.test.ts). That file closed the path from the DASHBOARD
 * pair to a document. This one closes the document's own field: `PUT /admin/settings/pdf` had a
 * loose shape check with a sentence of its own and measured nothing, so `#fffde0` typed straight
 * into the brand field was stored and printed what a tenant owes in near-white on white paper.
 *
 * The brand colour is measured in the PRIMARY role and the accent in the SECONDARY role, by the
 * same function and against the same surfaces as the dashboard pair. That is the ruling as written,
 * and it is why a refusal here speaks of "your primary color": there is one recipe, and a second one
 * for paper would be a ratio nobody measured on the other side.
 *
 * EVERY "PLANTED" CASE BELOW WAS RUN AGAINST THE HANDLER AS IT STOOD BEFORE THAT CHANGE AND WAS RED:
 * the old handler stored `#2563EB` in upper case, stored `#fffde0`, and refused `#fff` in a different
 * sentence.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { PrismaDocumentSettings } from "../infrastructure/prisma-company-settings-b";
import { DocumentSettingsController } from "./document-settings.controller";

const HEX_COLOUR_SENTENCE = "A color must be written as # and six characters, for example #1A2B3C.";
let companyId: string;

function put(body: Record<string, unknown>) {
  let status = 200;
  let payload: unknown;
  const res = {
    status(c: number) { status = c; return res; },
    json(b: unknown) { payload = b; return res; },
  };
  const req = { user: { id: "u1", companyId }, body, params: {}, query: {} };
  return new DocumentSettingsController(new PrismaDocumentSettings()).update(req as unknown as Request, res as unknown as Response).then(() => ({
    status,
    body: payload as { success: boolean; error?: string; data?: { settings: Record<string, unknown>; effective: { brandColor: string; accentColor: string } } },
  }));
}

const stored = () => (h.db.all("companyPdfSettings") as Array<Record<string, unknown>>)[0];

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  companyId = h.db.seed("company", {
    name: "Hamar Homes",
    email: "info@hamarhomes.test",
    phone: "+252616666886",
    currency: "USD",
    isDeleted: false,
    updatedAt: new Date("2026-11-19T00:00:00.000Z"),
  }).id as string;
});

describe("PUT /admin/settings/pdf - a document's colours", () => {
  it("PLANTED: refuses a three-digit hex in the one sentence, naming the field, and stores nothing", async () => {
    for (const field of ["pdfBrandColor", "pdfAccentColor"]) {
      const out = await put({ [field]: "#fff" });
      expect(out.status, field).toBe(400);
      expect(out.body.error, field).toBe(`${field}: ${HEX_COLOUR_SENTENCE}`);
    }
    expect(stored(), "a refused save must not even create the settings row").toBeUndefined();
  });

  it("PLANTED: accepts an upper-case hex and STORES it lower-cased", async () => {
    const out = await put({ pdfBrandColor: "#0E7490", pdfAccentColor: "#FBBF24" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(stored()).toMatchObject({ pdfBrandColor: "#0e7490", pdfAccentColor: "#fbbf24" });
    // And lower case is what a document is then painted with.
    expect(out.body.data?.effective).toMatchObject({ brandColor: "#0e7490", accentColor: "#fbbf24" });
  });

  it("PLANTED: refuses a brand colour that cannot be read - the one that prints the amount due", async () => {
    const out = await put({ pdfBrandColor: "#fffde0", pdfAccentColor: "#7c3aed" });
    expect(out.status).toBe(400);
    // WHICH PAIR AND WHICH COLOUR: the field. WHICH SURFACE, THE RATIO, WHAT IT NEEDED: each sentence.
    expect(out.body.error).toBe(
      "pdfBrandColor: " +
        "White text on your primary color (buttons and the active menu item) measures 1.03:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved. " +
        "Menu text on the sidebar measures 1.80:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved. " +
        "Your primary color as text on its own tint (links and chips) measures 1.02:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved.",
    );
    expect(stored()).toBeUndefined();
  });

  it("PLANTED: an unreadable colour does not replace a readable one already stored", async () => {
    await put({ pdfBrandColor: "#0e7490" });
    const out = await put({ pdfBrandColor: "#facc15" });
    expect(out.status).toBe(400);
    expect(stored().pdfBrandColor).toBe("#0e7490");
  });

  it("accepts the baseline pair, so a form opened and saved unchanged is never refused", async () => {
    // src/utils/pdf-settings.ts: what the form is pre-filled with when nothing has been chosen.
    const out = await put({ pdfBrandColor: "#2563eb", pdfAccentColor: "#7c3aed" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(stored()).toMatchObject({ pdfBrandColor: "#2563eb", pdfAccentColor: "#7c3aed" });
  });

  it("still clears a colour with an empty value: nothing entered, so nothing to measure", async () => {
    await put({ pdfBrandColor: "#0e7490" });
    const out = await put({ pdfBrandColor: "", pdfAccentColor: null });
    expect(out.status).toBe(200);
    expect(stored()).toMatchObject({ pdfBrandColor: null, pdfAccentColor: null });
  });

  it("does not measure a save that names no colour", async () => {
    const out = await put({ pdfFooterText: "Thank you" });
    expect(out.status).toBe(200);
    expect(stored().pdfFooterText).toBe("Thank you");
  });
});
