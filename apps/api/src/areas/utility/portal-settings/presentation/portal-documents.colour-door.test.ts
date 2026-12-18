import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Response } from "express";

/**
 * A SERVICE PROVIDER'S DOCUMENT COLOURS ENTER THROUGH THE SAME DOOR TOO.
 *
 * The owner, 19 November 2026, 06:30, section 4 (item X): "One validator; a colour that enters
 * anywhere passes the same door." `PUT /utility/settings/pdf` is the fifth place a colour enters the
 * API and the one nobody had listed: it writes `pdfBrandColor` / `pdfAccentColor` on
 * UtilityCompanyPdfSettings, which paint a service provider's bills. It carried a word-for-word copy
 * of the admin handler's loose shape check and measured nothing.
 *
 * The cases mirror src/areas/platform/company-settings/presentation/document-settings.colour-door.test.ts, and EVERY "PLANTED" CASE
 * WAS RUN AGAINST THE HANDLER AS IT STOOD BEFORE THAT CHANGE AND WAS RED.
 */
const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  utilityCompanyId: "",
}));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import type { PortalProvidersPort } from "../application/portal-settings";
import { PrismaPortalDocuments } from "../infrastructure/prisma-portal-settings";
import { PortalDocumentsController } from "./portal-documents.controller";

// Who is asking is not what this file is about: the context is the service provider seeded below.
const providers = { context: async () => ({ ok: true, ctx: { utilityCompanyId: h.utilityCompanyId } }) } as unknown as PortalProvidersPort;

const HEX_COLOUR_SENTENCE = "A color must be written as # and six characters, for example #1A2B3C.";

function put(body: Record<string, unknown>) {
  let status = 200;
  let payload: unknown;
  const res = {
    status(c: number) { status = c; return res; },
    json(b: unknown) { payload = b; return res; },
  };
  const req = { user: { id: "u1" }, body, headers: {}, params: {}, query: {} };
  return new PortalDocumentsController(providers, new PrismaPortalDocuments()).update(req as never, res as unknown as Response).then(() => ({
    status,
    body: payload as { success: boolean; error?: string; data?: { settings: Record<string, unknown>; effective: { brandColor: string; accentColor: string } } },
  }));
}

const stored = () => (h.db.all("utilityCompanyPdfSettings") as Array<Record<string, unknown>>)[0];

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  const parentCompanyId = h.db.seed("company", {
    name: "Hamar Homes",
    email: "info@hamarhomes.test",
    phone: "+252616666886",
    currency: "USD",
    isDeleted: false,
    updatedAt: new Date("2026-11-19T00:00:00.000Z"),
  }).id as string;
  h.utilityCompanyId = h.db.seed("utilityCompany", {
    name: "Hamar Water",
    type: "WATER",
    parentCompanyId,
    isOwnCompanyUtility: false,
    isDeleted: false,
    updatedAt: new Date("2026-11-19T00:00:00.000Z"),
  }).id as string;
});

describe("PUT /utility/settings/pdf - a service provider's document colours", () => {
  it("PLANTED: refuses a three-digit hex in the one sentence, naming the field, and stores nothing", async () => {
    for (const field of ["pdfBrandColor", "pdfAccentColor"]) {
      const out = await put({ [field]: "#fff" });
      expect(out.status, field).toBe(400);
      expect(out.body.error, field).toBe(`${field}: ${HEX_COLOUR_SENTENCE}`);
    }
    expect(stored()).toBeUndefined();
  });

  it("PLANTED: accepts an upper-case hex and STORES it lower-cased", async () => {
    const out = await put({ pdfBrandColor: "#0E7490", pdfAccentColor: "#FBBF24" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(stored()).toMatchObject({ pdfBrandColor: "#0e7490", pdfAccentColor: "#fbbf24" });
  });

  it("PLANTED: refuses a brand colour that cannot be read, with the reason named", async () => {
    const out = await put({ pdfBrandColor: "#facc15" });
    expect(out.status).toBe(400);
    expect(out.body.error).toBe(
      "pdfBrandColor: " +
        "White text on your primary color (buttons and the active menu item) measures 1.53:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved. " +
        "Menu text on the sidebar measures 2.48:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved. " +
        "Your primary color as text on its own tint (links and chips) measures 1.48:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved.",
    );
    expect(stored()).toBeUndefined();
  });

  it("accepts the baseline pair", async () => {
    const out = await put({ pdfBrandColor: "#2563eb", pdfAccentColor: "#7c3aed" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(stored()).toMatchObject({ pdfBrandColor: "#2563eb", pdfAccentColor: "#7c3aed" });
  });
});
