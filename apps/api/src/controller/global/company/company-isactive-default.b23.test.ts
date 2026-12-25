import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * AN EDIT THAT DOES NOT MENTION `isActive` DOES NOT DEACTIVATE THE COMPANY.
 *
 * The owner, 17 November 2026, 20:40:
 *
 *   "The platform company edit computing `isActive` as false whenever the body omits it — an edit that
 *    does not mention a field appears to deactivate the company. **A default that destroys data when a
 *    field is absent is the worst kind of default.** Take it tonight."
 *
 * The line was `isActive: req.body.isActive === "true" || req.body.isActive === true`, which is `false`
 * for an absent field, and `isActive` is one of `COMPANY_UPDATE_PRISMA_KEYS`, so it was written. Changing
 * a company's name — or its colours, or its tax number — switched the company off, which cuts its tenant
 * off from every record while the records themselves stay.
 *
 * Found in passing while applying the un-record policy, not by looking for it.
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

const ID = "665f0000000000000000c001";
const ADMINISTRATOR = "665f0000000000000000a001";

/** The time-zone port: whether the Company has postings, which fix its time zone. */
const books = { posted: false };
const ports = { hasPostings: async () => books.posted };

function seed() {
  books.posted = false;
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
  });
  h.db.seed("user", { id: ADMINISTRATOR, companyId: ID, role: "ADMIN", name: "Ahmed", email: "ahmed@hamarhomes.test", isActive: true, isDeleted: false, lastLogin: null });
}

function put(body: Record<string, unknown>) {
  let status = 200;
  let payload: unknown;
  const res = {
    status(c: number) { status = c; return res; },
    json(b: unknown) { payload = b; return res; },
  };
  const req = { params: { id: ID }, body, user: { id: "u1", name: "Staff", email: "s@x.test", role: "GLOBAL_ADMIN" }, ip: "127.0.0.1", get: () => undefined };
  return Promise.resolve(makeUpdateCompany(ports as never)(req as unknown as Request, res as unknown as Response)).then(() => ({
    status,
    body: payload as Record<string, unknown>,
  }));
}

const company = () => (h.db.all("company") as Array<Record<string, unknown>>)[0];

beforeEach(() => seed());

describe("the platform company edit and isActive", () => {
  it("PLANTED: renaming a company does not switch it off", async () => {
    expect(company().isActive).toBe(true);
    const out = await put({ name: "Hamar Homes Ltd" });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(company().name).toBe("Hamar Homes Ltd");
    expect(company().isActive, "an edit that never mentioned isActive must not change it").toBe(true);
  });

  it("PLANTED: changing only the colours does not switch it off either", async () => {
    await put({ primaryColor: "#00467a", secondaryColor: "#ea9e18" });
    expect(company().isActive).toBe(true);
  });

  it("an edit of the name alone leaves a switched-off Company off, and a Company its own time zone, with postings and without", async () => {
    const row = company();
    for (const posted of [false, true]) {
      books.posted = posted;
      Object.assign(row, { name: "Hamar Homes", isActive: false, timezone: "Africa/Nairobi" });
      const out = await put({ name: "Hamar Homes Ltd" });
      expect(out.status, JSON.stringify(out.body)).toBe(200);
      expect(company()).toMatchObject({ name: "Hamar Homes Ltd", isActive: false, timezone: "Africa/Nairobi" });
    }
  });

  it("switching it off still works when that is what was asked", async () => {
    await put({ isActive: false });
    expect(company().isActive, "an explicit false is still honoured").toBe(false);
  });

  it("and the string form the form sends is still honoured, both ways", async () => {
    await put({ isActive: "false" });
    expect(company().isActive).toBe(false);
    await put({ isActive: "true" });
    expect(company().isActive, "and back on again").toBe(true);
  });

  it("a Company with no active administrator is not switched on, and nothing of that edit is written", async () => {
    await put({ isActive: false });
    await h.db.asGlobalClient.user.update({ where: { id: ADMINISTRATOR }, data: { isActive: false } });
    const out = await put({ isActive: true, name: "Hamar Homes Ltd" });
    expect(out).toEqual({ status: 409, body: { success: false, error: "This Company has no active administrator, so it cannot be switched on.", code: "COMPANY_HAS_NO_ADMINISTRATOR" } });
    expect(company()).toMatchObject({ isActive: false, name: "Hamar Homes" });
  });
});
