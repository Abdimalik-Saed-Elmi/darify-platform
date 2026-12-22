import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";

/**
 * Brief 11 S5, after ARCH-REVIEW-S5 (the D1 mechanism applied to b082dbd): deleting a Company that
 * still has core rows.
 *
 * b082dbd (J's replay of 454dada) dropped the six core -> Company relations: Building, UnitType, Unit,
 * Ownership, Facility and Document. On MongoDB Prisma emulates referential actions, and each required
 * relation's default Restrict refused `prisma.company.delete` while such a row existed (P2014 -> the
 * handler's catch -> 500 "Failed to delete company"; proven live with a client built from 9043585's
 * schema). From 345758a on, the delete went through, left the rows naming a Company that no longer
 * exists, and answered 200: a frozen-response change (ADR-018). The handler now refuses explicitly with
 * the same response. This file fails at f864c0d (200 for every one of the six) and passes after.
 *
 * Runs against a REAL local mongod (synthetic data only), only when TIER2_INDEX_TEST_URL is set and
 * names 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27185/?replicaSet=rs0&directConnection=true npx vitest run src/controller/global/company/company-delete.mongo.test.ts
 * It uses its own database (b11s5_company_delete_test), dropped before each case. The handler's Prisma
 * client (`@/lib/prisma`) is this file's client, as the other *.mongo.test.ts files do it.
 */
// Phase 4 (the owner, 15 November 2026): the same change as the login's delete - the refusal is now
// 409 COMPANY_NOT_EMPTY, naming each kind of record in the way and how many, instead of a 500.
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b11s5_company_delete_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);

const shared = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown> }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, {
    get: (_t, prop) => {
      const v = shared.db[prop];
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(shared.db) : v;
    },
  }),
}));
// Not on the delete path; keeps the test's import graph off the object store and the mailer.
vi.mock("@/lib/digitalocean-spaces", () => ({ uploadFile: async () => { throw new Error("not on the delete path"); }, DocumentType: {} }));
vi.mock("@/services/integration/platform-email-template.service", () => ({ sendCompanyOnboardingEmails: async () => undefined, getInvitationUrl: (token: string) => `https://web.test/auth/invitation/${token}` }));

type Res = { status: number; body: unknown };
const call = async (handler: (req: any, res: any) => Promise<unknown>, params: Record<string, string>): Promise<Res> => {
  const out: Res = { status: 200, body: undefined };
  const res = {
    status(code: number) { out.status = code; return res; },
    json(body: unknown) { out.body = body; return res; },
  };
  const req = { params, body: {}, query: {}, ip: "127.0.0.1", get: () => "vitest", user: { id: "000000000000000000000a01", email: "admin@example.test", role: "GLOBAL_ADMIN", name: "Admin" } };
  await handler(req, res);
  return out;
};

const oid = (n: number) => n.toString(16).padStart(24, "0");

describe.skipIf(!local)("DELETE /global/company/delete/:id on a real mongod (b082dbd's six relations, ARCH-REVIEW-S5)", () => {
  let db: PrismaClient;
  let deleteCompany: (req: any, res: any) => Promise<unknown>;

  beforeAll(async () => {
    db = new PrismaClient({ ...sharedPrismaClientOptions, datasourceUrl: URL!.replace(/\/(\?|$)/, `/${DB}$1`) });
    shared.db = db as unknown as Record<string | symbol, unknown>;
    await db.$connect();
    ({ deleteCompany } = await import("./CompanyController"));
    // The delete asks the books, Association Management and Sales what still names the Company, as the app does.
    (await import("@/routes/books-module-ports")).registerBooksModulePorts();
  });
  afterAll(async () => {
    await db.$runCommandRaw({ dropDatabase: 1 }).catch(() => undefined);
    await db.$disconnect();
  });
  beforeEach(async () => {
    await db.$runCommandRaw({ dropDatabase: 1 });
  });

  const makeCompany = (name: string) =>
    db.company.create({ data: { name, email: `${name.toLowerCase().replace(/\W+/g, "-")}@example.test`, phone: "+252000000000", country: "SO", city: "Mogadishu", currency: "USD", timezone: "Africa/Mogadishu" } });

  /** One row of each kind whose Company relation b082dbd dropped; the Ownership one is soft-deleted, as the relation counted those too. */
  const children: Record<string, (companyId: string) => Promise<{ id: string }>> = {
    Building: (companyId) => db.building.create({ data: { name: "Probe", companyId } }),
    UnitType: (companyId) => db.unitType.create({ data: { name: "Probe", companyId } }),
    Unit: (companyId) => db.unit.create({ data: { unitNumber: "P1", floorNumber: 1, companyId } }),
    Ownership: (companyId) => db.ownership.create({ data: { startDate: new Date("2026-01-01T00:00:00Z"), companyId, unitId: oid(0xa1), ownerId: oid(0xb1), isDeleted: true } }),
    Facility: (companyId) => db.facility.create({ data: { name: "Probe", companyId } }),
    Document: (companyId) => db.document.create({ data: { name: "Probe", fileName: "p.pdf", type: "OTHER", url: "s3://probe/p.pdf", fileSize: 1, fileType: "application/pdf", uploadedById: oid(0xc1), companyId } }),
  };
  const countOf: Record<string, (companyId: string) => Promise<number>> = {
    Building: (companyId) => db.building.count({ where: { companyId } }),
    UnitType: (companyId) => db.unitType.count({ where: { companyId } }),
    Unit: (companyId) => db.unit.count({ where: { companyId } }),
    Ownership: (companyId) => db.ownership.count({ where: { companyId } }),
    Facility: (companyId) => db.facility.count({ where: { companyId } }),
    Document: (companyId) => db.document.count({ where: { companyId } }),
  };

  for (const model of Object.keys(children)) {
    it(`refuses to delete a Company that has a ${model}, as a refusal and not a crash (409, naming what is in the way; phase 4); nothing is deleted`, async () => {
      const company = await makeCompany(`Probe ${model}`);
      await children[model](company.id);

      const out = await call(deleteCompany, { id: company.id });

      expect(out.status).toBe(409);
      expect(out.body).toMatchObject({ success: false, code: "COMPANY_NOT_EMPTY" });
      expect(String((out.body as { error: string }).error)).toContain("cannot be deleted");
      expect(await db.company.findUnique({ where: { id: company.id } })).not.toBeNull();
      expect(await countOf[model](company.id)).toBe(1);
      expect(await db.auditLog.count({ where: { entityType: "COMPANY", action: "DELETE" } })).toBe(0);
    });
  }

  it("refuses while a login that is not deleted, or an Entitlement, would be left; a deleted login is left switched off with no Company", async () => {
    const company = await makeCompany("Probe logins");
    const login = await db.user.create({ data: { name: "Deeqa", email: "deeqa@probe.test", password: "x", role: "ADMIN", companyId: company.id, isActive: false } });
    const refused = await call(deleteCompany, { id: company.id });
    expect(refused.status).toBe(409);
    expect((refused.body as { error: string }).error).toBe("This company cannot be deleted: it still has 1 login(s). Switch the company off instead.");

    await db.user.update({ where: { id: login.id }, data: { isDeleted: true } });
    await db.entitlement.create({ data: { companyId: company.id, capability: "assoc", source: "manual_override", status: "suspended", startsOn: new Date("2026-01-01T00:00:00Z") } });
    const kept = await call(deleteCompany, { id: company.id });
    expect(kept.status).toBe(409);
    expect((kept.body as { error: string }).error).toBe("This company cannot be deleted: it still has 1 entitlement(s). Switch the company off instead.");
    expect(await db.company.findUnique({ where: { id: company.id } })).not.toBeNull();

    await db.entitlement.deleteMany({ where: { companyId: company.id } });
    expect((await call(deleteCompany, { id: company.id })).status).toBe(200);
    expect(await db.user.findUnique({ where: { id: login.id } })).toMatchObject({ companyId: null, isActive: false, isDeleted: true });
  });

  it("two deletes of one Company at once: one 200, the other 404, one audit row", async () => {
    const bare = await makeCompany("Probe twice");
    const answers = await Promise.all([call(deleteCompany, { id: bare.id }), call(deleteCompany, { id: bare.id })]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 404]);
    expect(await db.auditLog.count({ where: { entityType: "COMPANY", action: "DELETE", entityId: bare.id } })).toBe(1);
  });

  it("still deletes a Company with none of the six (200, audit row written), and answers 404 for an unknown id", async () => {
    const bare = await makeCompany("Probe bare");
    const other = await makeCompany("Probe other");
    await children.Building(other.id);

    const ok = await call(deleteCompany, { id: bare.id });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ success: true, message: "Company deleted successfully" });
    expect(await db.company.findUnique({ where: { id: bare.id } })).toBeNull();
    expect(await db.auditLog.count({ where: { entityType: "COMPANY", action: "DELETE", entityId: bare.id } })).toBe(1);

    const missing = await call(deleteCompany, { id: "000000000000000000000fff" });
    expect(missing.status).toBe(404);
  });
});
