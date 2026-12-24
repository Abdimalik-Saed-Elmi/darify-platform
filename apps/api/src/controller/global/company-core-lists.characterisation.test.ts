import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * CHARACTERISATION TESTS for the platform -> core reads that the layering flip
 * rewrites (Q4-14; docs/findings/Q4-14-company-relation-count.md, sites 1-8).
 *
 * Each handler below reads core rows (Buildings, Units, Documents) through a
 * Company back-relation list, or writes a Document with `company: { connect }`.
 * The golden master does not exercise these endpoints, so these tests are the
 * proof that their responses stay frozen (ADR-018). The expected output was
 * captured on the parent commit, before any rewrite, and is compared
 * deep-equal afterwards, including `_count` values and nested `buildings[].units`.
 *
 * SITE 2's FROZEN COMPANY GAINED `maxBuildings: 5` ON 18 NOVEMBER 2026, and the reason matters
 * because a frozen file that moves is the one place a regression hides.
 *
 * `createCompany` used to pass `maxBuildings: body.maxBuildings` into the create, and this form does
 * not send it, so the value was `undefined`. The fake builds a row as
 * `{ ...schemaDefaults, ...doc }`, so an explicitly-undefined key OVERWRITES the schema default -
 * and the frozen answer recorded a Company with no `maxBuildings` at all. Real Mongo could never
 * store that row: the column is `Int @default(5)` and not nullable, and real Prisma drops an
 * undefined key, so production stored 5 both before and after.
 *
 * The owner's ruling of 14:00 item 2 took the write away, so the key is no longer passed at all and
 * the default survives. **The figure in production did not change; the fiction in the fake did.** The
 * other seven frozen files already showed `maxBuildings: 5`, and site 2 was the only one that did
 * not.
 *
 * The data runs on the in-memory database in schema mode, with a fixed clock
 * and a fresh database per test. Two limits of the fake, handled here:
 * - It ignores `select` for scalar fields (it returns whole rows). Each test
 *   therefore applies the endpoint's own selection to the response (`pick`),
 *   which is what real Prisma returns, so only selected fields are compared.
 * - Its key order is not Prisma's. Responses are written with sorted keys, so
 *   a snapshot match means deep equality.
 * Key order and real-MongoDB row order were checked separately against the
 * harness mongod (Revision 3 of docs/findings/ARCHITECTURE-TEST-report.md).
 *
 * ONE DELIBERATE RE-RECORD, 16 November 2026: `businessType` is gone from six of these snapshots
 * (nine keys). ADR-018 freezes these shapes so that a change to them is a decision somebody makes
 * rather than something that happens, and this is the decision, in the owner's own words:
 *
 *   "Cut 'Business type'. Property management / Real estate / Developer, and nothing in the system
 *    behaves differently because of it. A field that changes nothing teaches the person filling it
 *    in that fields do not matter... It comes out with item 5, every one of the 61."
 *
 * Counted first: 61 places, 19 in the API and 42 in the web, and **0** of them branched on its
 * value. Every web use went in the same stretch, so no screen reads the key these responses used to
 * carry. The re-record was surgical - only that key was deleted from each file, and each file was
 * re-parsed as JSON afterwards - so nothing else could slip into a baseline under cover of it.
 *
 * A SECOND ONE, 24 December 2026, approved by the owner: a login's `password` field is no longer part of the answers of
 * GET /company/get and GET /company/get-by-id/:id (sites 3 and 4). Only that key was deleted from the three files.
 */

const holder = vi.hoisted(() => ({ db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> } }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] }),
}));
vi.mock("@/lib/digitalocean-spaces", () => ({
  uploadFile: vi.fn(async (file: { fieldname: string; originalname: string }) => ({
    success: true,
    document: { fileUrl: `https://files.test/${file.fieldname}/${file.originalname}` },
  })),
}));
// Phase 6: the create now also asks this module where an invitation link lives. A mock that is
// missing an export vitest ACTUALLY FAILS THE RUN on - the run that caught this had every test
// passing and still exited 1.
vi.mock("@/services/integration/platform-email-template.service", () => ({
  sendCompanyOnboardingEmails: vi.fn(async () => ({ welcomeSent: false, credentialsSent: false })),
  getInvitationUrl: (token: string) => `https://web.test/auth/invitation/${token}`,
}));
vi.mock("bcryptjs", () => ({ default: { hash: vi.fn(async () => "hashed-password") } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { sendCompanyOnboardingEmails } from "@/services/integration/platform-email-template.service";
import { getCompaniesBilling } from "./billing/MembershipController";
import { createCompany, getAllCompanies, getCompanyBranches, getCompanyById, getCompanyReport } from "./company/CompanyController";
import { getCompaniesReport, getPerformanceReport } from "./reports/ReportsController";

type Handler = (req: Request, res: Response) => unknown;

function call(handler: Handler, input: { params?: object; query?: object; body?: object; files?: unknown[] } = {}) {
  let status = 200;
  let body: unknown;
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: unknown) {
      body = b;
      return res;
    },
  };
  const req = {
    params: input.params ?? {},
    query: input.query ?? {},
    body: input.body ?? {},
    files: input.files,
    ip: "127.0.0.1",
    get: () => "characterisation-test",
    user: { id: ids?.staff ?? "", email: "staff@platform.test", role: "SUPER_ADMIN", name: "Platform Staff" },
  };
  return Promise.resolve(handler(req as unknown as Request, res as unknown as Response)).then(() => ({
    status,
    body: JSON.parse(JSON.stringify(body ?? null)) as unknown,
  }));
}

/** Two Companies with live and deleted core rows, so every where-filter in the traversals matters. */
function seed(db: FakePrisma) {
  const staff = db.seed("user", { name: "Platform Staff", email: "staff@platform.test", password: "x", role: "SUPER_ADMIN", isActive: true, isDeleted: false });
  const plan = db.seed("subscriptionPlan", { name: "Standard", monthlyPrice: 50, maxBuildings: 5, maxUnits: 100, maxStaffUsers: 10 });
  const out: Record<string, string> = { staff: staff.id as string };
  for (const [tag, n] of [["A", 3], ["B", 2]] as const) {
    const company = db.seed("company", {
      name: `Company ${tag}`, email: `${tag.toLowerCase()}@company.test`, phone: "0611111111",
      currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false, logo: null,
    });
    const cid = company.id as string;
    out[tag] = cid;
    if (tag === "A") {
      const membership = db.seed("companyMembership", { companyId: cid, planId: plan.id, startDate: new Date("2026-10-01T00:00:00Z"), endDate: new Date("2026-12-31T00:00:00Z"), status: "ACTIVE" });
      Object.assign(company, { currentPlanId: plan.id, currentMembershipId: membership.id });
      db.seed("platformPayment", { companyId: cid, type: "SUBSCRIPTION", status: "PAID", amount: 50 });
    }
    const admin = db.seed("user", { name: `Admin ${tag}`, email: `admin@${tag}.test`, password: "x", role: "ADMIN", companyId: cid, isActive: true, isDeleted: false });
    const manager = db.seed("user", { name: `Manager ${tag}`, email: `manager@${tag}.test`, password: "x", role: "MANAGER", companyId: cid, isActive: tag === "A", isDeleted: false });
    const owner = db.seed("user", { name: `Owner ${tag}`, email: `owner@${tag}.test`, password: "x", role: "PROPERTY_OWNER", companyId: cid, isActive: true, isDeleted: false });
    db.seed("user", { name: `Gone ${tag}`, email: `gone@${tag}.test`, password: "x", role: "MANAGER", companyId: cid, isActive: false, isDeleted: true });
    for (let b = 0; b < n; b++) {
      const deleted = b === n - 1;
      const building = db.seed("building", { name: `${tag} Block ${b + 1}`, address: `${b + 1} Road`, city: "Mogadishu", companyId: cid, isActive: b !== 1, isDeleted: deleted });
      for (let u = 0; u < 3; u++) {
        db.seed("unit", { unitNumber: `${b + 1}0${u + 1}`, floorNumber: u, companyId: cid, buildingId: building.id, isDeleted: u === 2 });
      }
      db.seed("staffAssignment", { userId: manager.id, buildingId: building.id, companyId: cid, role: "MANAGER", isActive: true, isDeleted: false });
      db.seed("staffAssignment", { userId: owner.id, buildingId: building.id, companyId: cid, role: "MANAGER", isActive: b === 0, isDeleted: false });
      db.seed("document", {
        name: `${tag} deed ${b + 1}`, fileName: `deed-${b + 1}.pdf`, type: "OTHER", url: `https://files.test/${tag}/${b + 1}`, fileSize: 10, fileType: "application/pdf",
        uploadedById: admin.id, companyId: cid, buildingId: building.id, isDeleted: deleted,
      });
    }
  }
  return out;
}

let db: FakePrisma;
let ids: Record<string, string>;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-01T12:00:00Z"));
});
beforeEach(() => {
  db = new FakePrisma({ schema: true });
  holder.db = db as unknown as typeof holder.db;
  ids = seed(db);
});
afterAll(() => {
  vi.useRealTimers();
});

const snap = (name: string) => `./__characterisation__/company-core-lists.${name}.json`;
/** JSON with sorted keys: a snapshot match is deep equality, whatever the key order. */
const sortKeys = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sortKeys)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]))
      : v;
const asFile = (v: unknown) => JSON.stringify(sortKeys(v), null, 2) + "\n";

type Json = Record<string, unknown>;
/** The endpoint's own `select`, applied to a row (the fake returns whole rows). */
const pick = (row: unknown, keys: string[]): Json =>
  Object.fromEntries(keys.filter((k) => k in (row as Json)).map((k) => [k, (row as Json)[k]]));
const idsOnly = (rows: unknown) => (rows as unknown[]).map((r) => pick(r, ["id"]));
const body = (r: { body: unknown }) => r.body as { data: unknown };
/** `buildings[].units` and `units` select `{ id }` on /company/get and /company/get-by-id. */
const projectCompanyPage = (c: Json): Json => ({
  ...c,
  buildings: (c.buildings as Json[]).map((b) => ({ ...b, units: idsOnly(b.units) })),
  units: idsOnly(c.units),
});

describe("platform reads of core rows through Company (frozen responses, ADR-018)", () => {
  it("site 1: GET /companies/billing keeps _count.buildings/units and buildingCount/unitCount", async () => {
    const r = await call(getCompaniesBilling as Handler);
    expect(r.status).toBe(200);
    body(r).data = (body(r).data as Json[]).map((c) => ({
      ...pick(c, ["id", "name", "email", "isActive", "currentPlanId", "currentMembershipId", "_count", "staffCount", "buildingCount", "unitCount", "paymentStatus", "membershipStatus"]),
      currentPlan: c.currentPlan && pick(c.currentPlan, ["id", "name", "monthlyPrice", "maxBuildings", "maxUnits", "maxStaffUsers"]),
      currentMembership: c.currentMembership && pick(c.currentMembership, ["id", "startDate", "endDate", "status"]),
    }));
    await expect(asFile(r)).toMatchFileSnapshot(snap("site1-billing"));
  });

  it("site 3: GET /company/get keeps buildings[].units[], documents[] and units[]", async () => {
    const r = await call(getAllCompanies as Handler);
    expect(r.status).toBe(200);
    body(r).data = (body(r).data as Json[]).map(projectCompanyPage);
    await expect(asFile(r)).toMatchFileSnapshot(snap("site3-get"));
  });

  it("site 4: GET /company/get-by-id/:id keeps buildings[].units[], documents[] and units[]", async () => {
    for (const tag of ["A", "B"]) {
      const r = await call(getCompanyById as Handler, { params: { id: ids[tag] } });
      expect(r.status).toBe(200);
      body(r).data = projectCompanyPage(body(r).data as Json);
      await expect(asFile(r)).toMatchFileSnapshot(snap(`site4-get-by-id-${tag}`));
    }
    expect((await call(getCompanyById as Handler, { params: { id: "000000000000000000000000" } })).status).toBe(404);
  });

  it("site 5: GET /company/report/:id keeps its derived counts", async () => {
    const r = await call(getCompanyReport as Handler, { params: { id: ids.A } });
    expect(r.status).toBe(200);
    await expect(asFile(r)).toMatchFileSnapshot(snap("site5-report"));
  });

  it("site 6: GET /company/branches/:id keeps buildings, staff and unit metrics", async () => {
    const r = await call(getCompanyBranches as Handler, { params: { id: ids.A } });
    expect(r.status).toBe(200);
    const data = body(r).data as Json;
    const project = (b: Json) => ({
      ...b,
      staffAssignments: (b.staffAssignments as Json[]).map((a) => ({ user: pick(a.user, ["id", "name", "email", "role", "isActive"]) })),
      units: idsOnly(b.units),
    });
    data.buildings = (data.buildings as Json[]).map(project);
    data.branches = (data.branches as Json[]).map(project);
    await expect(asFile(r)).toMatchFileSnapshot(snap("site6-branches"));
  });

  it("sites 7 and 8: the unrouted ReportsController reports keep their shape", async () => {
    const companies = await call(getCompaniesReport as Handler, { query: {} });
    const perf = await call(getPerformanceReport as Handler, { query: { companyId: ids.A } });
    expect(companies.status).toBe(200);
    expect(perf.status).toBe(200);
    const report = body(companies).data as { companies: Json[] };
    report.companies = report.companies.map((c) => ({
      ...c,
      users: (c.users as Json[]).map((u) => pick(u, ["id", "name", "email", "role", "isActive"])),
      buildings: (c.buildings as Json[]).map((b) => pick(b, ["id", "name", "address", "isActive"])),
      units: idsOnly(c.units),
    }));
    await expect(asFile({ companies, perf })).toMatchFileSnapshot(snap("site7-8-reports"));
  });

  it("site 2: POST /company/setup stores each uploaded document on the new Company", async () => {
    const files = [
      { fieldname: "logo", originalname: "logo.png", size: 5, mimetype: "image/png" },
      { fieldname: "document_1", originalname: "licence.pdf", size: 7, mimetype: "application/pdf" },
      { fieldname: "document_2", originalname: "tax.pdf", size: 9, mimetype: "application/pdf" },
    ];
    const r = await call(createCompany as Handler, {
      body: { name: "Company C", code: "CC", email: "c@company.test", phone: "0612345678",
        country: "Somalia", city: "Mogadishu", currency: "USD", timezone: "Africa/Mogadishu",
        superAdminName: "Admin C", superAdminEmail: "admin@c.test", password: "password123",
        document_1_name: "Licence", document_2_name: "Tax certificate",
      },
      files,
    });
    // The user of the request is the platform staff User seeded above.
    expect(r.status).toBe(201);
    const company = db.all("company").find((c) => c.name === "Company C");
    const stored = db.all("document").filter((d) => d.companyId === company?.id);
    expect(stored).toHaveLength(2);
    await expect(asFile({ response: r, stored: JSON.parse(JSON.stringify(stored)) })).toMatchFileSnapshot(snap("site2-setup"));
  });

  it("phase 6: creating a Company issues ONE invitation for its administrator, and the e-mail carries the link, not a password", async () => {
    const r = await call(createCompany as Handler, {
      body: { name: "Company D", code: "CD", email: "d@company.test", phone: "0612345679",
        country: "Somalia", city: "Mogadishu", currency: "USD", timezone: "Africa/Mogadishu",
        superAdminName: "Admin D", superAdminEmail: "admin@d.test", password: "password123",
      },
    });
    expect(r.status).toBe(201);

    const admin = db.all("user").find((u) => u.email === "admin@d.test");
    const invitations = db.all("userInvitation").filter((i) => i.userId === admin?.id);
    expect(invitations).toHaveLength(1);
    // The token is never stored, and never in the response either.
    expect(String(invitations[0]!.tokenHash)).toHaveLength(64);
    expect(JSON.stringify(r.body)).not.toContain(String(invitations[0]!.tokenHash));

    const emailed = (sendCompanyOnboardingEmails as unknown as { mock: { calls: Array<[Record<string, unknown>]> } }).mock.calls.at(-1)![0];
    expect(String(emailed.invitationLink)).toContain("/auth/invitation/");
    // The password typed on the form is NOT in the e-mail. This is the whole of phase 6's first item.
    expect(JSON.stringify(emailed)).not.toContain("password123");
  });
});
