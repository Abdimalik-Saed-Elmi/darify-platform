import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE PLATFORM'S TWO ROUTES ARE THE SAME DOOR AS THE COMPANY'S OWN SETTING.
 *
 * The owner, 19 November 2026, 06:30, section 4 (item X): "Six-digit, lower-cased hex only, on both
 * API routes ... One validator; a colour that enters anywhere passes the same door." And section 2
 * (item V): "The API refuses an unreadable pair at the boundary."
 *
 * `POST /global/company/setup` and `PUT /global/company/update/:id` parse with companyCreateSchema
 * and companySchema.partial(). Both carried a regex of their own that took THREE digits, never
 * lower-cased, and measured nothing - so platform staff could register a client with `#fff` or with
 * a colour nobody can read, and the client's own settings screen was the first to say anything.
 *
 * EVERY "PLANTED" CASE BELOW WAS RUN AGAINST THE SCHEMA AND THE HANDLER AS THEY STOOD BEFORE THAT
 * CHANGE AND WAS RED: the old schema accepted `#fff`, kept `#0E7490` in upper case, and answered 200
 * to `#facc15`.
 *
 * The update is proved on the real handler. Registration is proved on the schema it parses with:
 * createCompany stores `body.primaryColor` exactly as that schema returns it, and standing the whole
 * registration up (the invitation, the e-mails, the seeded units) to watch one field pass through
 * would prove no more.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));
vi.mock("@/services/audit-log.service", () => ({ createAuditLog: async () => undefined }));

import type { Request, Response } from "express";
import { FakePrisma } from "@/test-support/fake-prisma";
import { makeUpdateCompany } from "@/controller/global/company/CompanyController";
import { companyCreateSchema, companySchema } from "@/validation/global/CompanyValidation";

const ID = "665f0000000000000000c001";
const HEX_COLOUR_SENTENCE = "A color must be written as # and six characters, for example #1A2B3C.";

/** The time-zone port: this test is not about the zone, so it never refuses. */
const ports = { hasAnyPosting: async () => false } as never;

function put(body: Record<string, unknown>) {
  let status = 200;
  let payload: unknown;
  const res = {
    status(c: number) { status = c; return res; },
    json(b: unknown) { payload = b; return res; },
  };
  const req = { params: { id: ID }, body, user: { id: "u1", name: "Staff", email: "s@x.test", role: "GLOBAL_ADMIN" }, ip: "127.0.0.1", get: () => undefined };
  return Promise.resolve(makeUpdateCompany(ports)(req as unknown as Request, res as unknown as Response)).then(() => ({
    status,
    body: payload as { success: boolean; data?: Record<string, unknown>; issues?: Array<{ path: string[]; message: string }>; colourWarnings?: string[] },
  }));
}

const company = () => (h.db.all("company") as Array<Record<string, unknown>>)[0];

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", {
    id: ID,
    name: "Hamar Homes",
    email: "info@hamarhomes.test",
    phone: "+252616666886",
    city: "Muqdisho",
    country: "SO",
    currency: "USD",
    timezone: "Africa/Mogadishu",
    isActive: true,
    isDeleted: false,
    primaryColor: "#000000",
    secondaryColor: "#FFFFFF",
  });
});

describe("PUT /global/company/update/:id - the platform's edit", () => {
  it("PLANTED: refuses a three-digit hex in the one sentence, and stores nothing", async () => {
    const out = await put({ primaryColor: "#fff" });
    expect(out.status).toBe(400);
    expect(out.body.issues?.map((i) => [i.path.join("."), i.message])).toEqual([["primaryColor", HEX_COLOUR_SENTENCE]]);
    expect(company().primaryColor).toBe("#000000");
  });

  it("PLANTED: accepts an upper-case hex and STORES it lower-cased", async () => {
    const out = await put({ primaryColor: "#0E7490", secondaryColor: "#FBBF24" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(company()).toMatchObject({ primaryColor: "#0e7490", secondaryColor: "#fbbf24" });
    expect(out.body.data).toMatchObject({ primaryColor: "#0e7490", secondaryColor: "#fbbf24" });
  });

  it("PLANTED: refuses a colour that cannot be read, naming the colour, the surface, the ratio and what it needed", async () => {
    const out = await put({ primaryColor: "#facc15", secondaryColor: "#1e293b" });
    expect(out.status).toBe(400);
    expect(out.body.issues?.map((i) => [i.path.join("."), i.message])).toEqual([
      ["primaryColor", "White text on your primary color (buttons and the active menu item) measures 1.53:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved."],
      ["primaryColor", "Menu text on the sidebar measures 2.48:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved."],
      ["primaryColor", "Your primary color as text on its own tint (links and chips) measures 1.48:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved."],
    ]);
    expect(company()).toMatchObject({ primaryColor: "#000000", secondaryColor: "#FFFFFF" });
  });

  it("accepts a readable pair, and answers in the shape it always did", async () => {
    const out = await put({ primaryColor: "#00467a", secondaryColor: "#ea9e18" });
    expect(out.status).toBe(200);
    expect(company()).toMatchObject({ primaryColor: "#00467a", secondaryColor: "#ea9e18" });
    expect(Object.keys(out.body).sort()).toEqual(["data", "success"]);
  });

  it("PLANTED: reports a failed GRAPHIC check and saves all the same", async () => {
    const out = await put({ primaryColor: "#00467a", secondaryColor: "#06304f" });
    expect(out.status).toBe(200);
    expect(company()).toMatchObject({ primaryColor: "#00467a", secondaryColor: "#06304f" });
    expect(out.body.colourWarnings).toEqual([
      "Your secondary color against the sidebar (the avatar chip and the accent rule) measures 1.16:1. It is easy to pick out from 3.00:1. It can still be saved.",
    ]);
  });

  it("leaves the colours alone when an edit does not mention them", async () => {
    const out = await put({ name: "Hamar Homes Ltd" });
    expect(out.status).toBe(200);
    expect(company()).toMatchObject({ name: "Hamar Homes Ltd", primaryColor: "#000000", secondaryColor: "#FFFFFF" });
  });
});

describe("POST /global/company/setup - registration, on the schema it parses with", () => {
  const base = {
    name: "Dayax Property",
    email: "info@dayax.test",
    phone: "+252610000000",
    country: "SO",
    city: "Muqdisho",
    currency: "USD",
    superAdminName: "Amina Yusuf",
    superAdminEmail: "amina@dayax.test",
    password: "a-long-password",
  };
  const messages = (r: { success: boolean; error?: { issues: Array<{ path: PropertyKey[]; message: string }> } }) =>
    r.error?.issues.map((i) => [i.path.join("."), i.message]);

  it("PLANTED: refuses a three-digit hex on either colour, in the one sentence", () => {
    expect(messages(companyCreateSchema.safeParse({ ...base, primaryColor: "#fff" }))).toEqual([["primaryColor", HEX_COLOUR_SENTENCE]]);
    expect(messages(companyCreateSchema.safeParse({ ...base, secondaryColor: "#ABC" }))).toEqual([["secondaryColor", HEX_COLOUR_SENTENCE]]);
  });

  it("PLANTED: lower-cases what it accepts, so that is what registration stores", () => {
    const parsed = companyCreateSchema.parse({ ...base, primaryColor: "#0E7490", secondaryColor: "#FBBF24" });
    expect(parsed).toMatchObject({ primaryColor: "#0e7490", secondaryColor: "#fbbf24" });
  });

  it("PLANTED: refuses a colour that cannot be read, with the reason named", () => {
    expect(messages(companyCreateSchema.safeParse({ ...base, primaryColor: "#fffde0", secondaryColor: "#fffff0" }))).toEqual([
      ["primaryColor", "White text on your primary color (buttons and the active menu item) measures 1.03:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved."],
      ["primaryColor", "Menu text on the sidebar measures 1.80:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved."],
      ["primaryColor", "Your primary color as text on its own tint (links and chips) measures 1.02:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved."],
    ]);
  });

  it("accepts a readable pair, and a registration that names no colour at all", () => {
    expect(companyCreateSchema.safeParse({ ...base, primaryColor: "#00467a", secondaryColor: "#ea9e18" }).success).toBe(true);
    const none = companyCreateSchema.parse(base);
    expect("primaryColor" in none).toBe(false);
    expect("secondaryColor" in none).toBe(false);
  });

  it("is the same field on the update's schema: partial() does not loosen it", () => {
    expect(companySchema.partial().safeParse({ primaryColor: "#fff" }).success).toBe(false);
    expect(companySchema.partial().parse({ secondaryColor: "#FBBF24" })).toMatchObject({ secondaryColor: "#fbbf24" });
  });
});
