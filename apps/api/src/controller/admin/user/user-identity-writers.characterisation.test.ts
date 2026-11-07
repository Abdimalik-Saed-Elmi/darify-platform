import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { FakePrisma } from "@/test-support/fake-prisma";

/**
 * CHARACTERISATION of the platform-area writers of user identity (Q4-14, brief 6; ADR-018).
 *
 * The golden master does not call these endpoints (scripts/golden-master/scenario.ts never touches
 * the company user, global user or branch user screens), so this test is their frozen-response
 * proof. The snapshots were captured on the unchanged rehearsal tip (8e1eee3), before the Q4-14
 * port was wired in. After the port, every response, every User and Tenant row and every audit
 * call must be the same; only Person rows (core_persons) may change, and those are asserted in
 * the "Person follows" tests below, not in the snapshots.
 *
 * Limits, read restrictively (see R5-B-4): FakePrisma returns whole rows for scalar `select`, so a
 * snapshot may hold fields real Prisma would not return. Both sides of the comparison run on the
 * same fake, so such fields are equal on both; they prove nothing about real Prisma projection.
 */

const holder = vi.hoisted(() => ({
  db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> },
  audit: [] as unknown[],
}));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] }),
}));
vi.mock("@/controller/global/audit/AuditLogController", () => ({
  createAuditLog: vi.fn(async (entry: unknown) => {
    holder.audit.push(entry);
  }),
}));
vi.mock("@/lib/token-blacklist", () => ({ blacklistAllUserTokens: vi.fn(async () => undefined) }));
vi.mock("@/utils/plan-limits", () => ({
  checkPlanLimit: vi.fn(async () => undefined),
  PlanLimitError: class PlanLimitError extends Error {},
}));
vi.mock("bcryptjs", () => ({
  default: { hash: vi.fn(async (pw: string) => `hashed:${pw}`), compare: vi.fn(async () => true) },
}));

import * as companyUsers from "./CompanyUsers.Controller";
import * as globalUsers from "@/controller/global/user/UserController";
import * as branchUsers from "@/controller/admin/branch/BranchUsers.Controller";

const C = "c00000000000000000000001";
const ADMIN = { id: "u-admin", email: "admin@x.test", role: "ADMIN", companyId: C, name: "Admin" };
const GLOBAL = { id: "u-global", email: "global@x.test", role: "GLOBAL_ADMIN", name: "Global" };

type Handler = (req: Request, res: Response) => unknown;

async function call(
  handler: Handler,
  input: { params?: object; body?: object; user?: object },
): Promise<{ status: number; body: unknown }> {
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
    query: {},
    body: input.body ?? {},
    user: input.user ?? ADMIN,
    ip: "127.0.0.1",
    get: () => "vitest",
  };
  await handler(req as unknown as Request, res as unknown as Response);
  return { status, body: JSON.parse(JSON.stringify(body ?? null)) };
}

/** The demo world every scenario starts from: one Company, one Building, two tenant profiles. */
function world() {
  const db = new FakePrisma({ schema: true });
  holder.db = db as never;
  holder.audit = [];
  db.seed("company", { id: C, name: "Port Co" });
  const building = db.seed("building", { companyId: C, name: "Hodan Towers", isDeleted: false });
  const p1 = db.seed("person", { companyId: C, origin: "BACKFILL_TENANT", name: "Asha Tenant", phone: "0611", isDeleted: false });
  const p2 = db.seed("person", { companyId: C, origin: "BACKFILL_TENANT", name: "Bile Tenant", phone: "0612", isDeleted: false });
  const t1 = db.seed("tenant", { companyId: C, displayName: "Asha Tenant", contactPhone: "0611", personId: p1.id, isDeleted: false });
  const t2 = db.seed("tenant", { companyId: C, displayName: "Bile Tenant", contactPhone: "0612", personId: p2.id, isDeleted: false });
  const manager = db.seed("user", {
    companyId: C, name: "Mona Manager", email: "mona@x.test", password: "x", role: "MANAGER", phone: "0620", isActive: true, isDeleted: false,
  });
  db.seed("staffAssignment", { companyId: C, userId: manager.id, buildingId: building.id, role: "MANAGER", isActive: true, isDeleted: false });
  return { db, building, p1, p2, t1, t2, manager };
}

const usersOf = (db: FakePrisma) => db.all("user").map((u) => ({ ...u }));
const tenantsOf = (db: FakePrisma) => db.all("tenant").map((t) => ({ ...t }));
const auditCalls = () => JSON.parse(JSON.stringify(holder.audit));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-01T09:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

/**
 * Timestamps are compared by rank, not by value. FakePrisma stamps every write from ONE clock that
 * ticks a second per write in any collection, so a write to a collection outside the comparison
 * (core_persons) shifts the stamp values of later User writes, which a real database (wall-clock
 * stamps) would not. Ranking keeps the order of every stamp in the output and drops the gaps; the
 * same reasoning as the golden master's mask register R2. Captured on the parent code with it.
 */
function rankTimestamps<T>(value: T): T {
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  const stamps = new Set<string>();
  const collect = (v: unknown): void => {
    if (typeof v === "string" && iso.test(v)) stamps.add(v);
    else if (v && typeof v === "object") Object.values(v).forEach(collect);
  };
  collect(value);
  const rank = new Map([...stamps].sort().map((s, i) => [s, `t${i + 1}`]));
  const swap = (v: unknown): unknown =>
    typeof v === "string" && rank.has(v)
      ? rank.get(v)
      : Array.isArray(v)
        ? v.map(swap)
        : v && typeof v === "object"
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]))
          : v;
  return swap(value) as T;
}

/** Runs one scenario and returns everything that must stay frozen (responses, User/Tenant rows, audit calls). */
async function frozen(steps: (w: ReturnType<typeof world>) => Promise<unknown[]>) {
  const w = world();
  const responses = await steps(w);
  return rankTimestamps(JSON.parse(JSON.stringify({ responses, users: usersOf(w.db), tenants: tenantsOf(w.db), audit: auditCalls() })));
}

describe("CHARACTERISATION: company user screens (src/controller/admin/user/CompanyUsers.Controller.ts)", () => {
  it("create, edit and delete an owner login", async () => {
    const out = await frozen(async () => {
      const created = await call(companyUsers.createCompanyUser as Handler, {
        body: { name: "Omar Owner", email: "Omar@x.test", password: "secret123", role: "PROPERTY_OWNER", phone: "0630" },
      });
      const id = (created.body as { data: { id: string } }).data.id;
      const edited = await call(companyUsers.updateCompanyUser as Handler, { params: { userId: id }, body: { name: "Omar O. Owner", phone: "0631" } });
      const deleted = await call(companyUsers.deleteCompanyUser as Handler, { params: { userId: id } });
      return [created, edited, deleted];
    });
    expect(out).toMatchSnapshot();
  });

  it("create a tenant login linked to a profile, relink it, then make it an owner (unlinks)", async () => {
    const out = await frozen(async (w) => {
      const created = await call(companyUsers.createCompanyUser as Handler, {
        body: { name: "Asha Login", email: "asha@x.test", password: "secret123", role: "TENANT", tenantId: w.t1.id },
      });
      // Pinned as observed on the fake: the create answers 500, because validateUserForTenantProfile
      // reads the new login through the global client, outside the transaction that created it.
      // Checked on a real MongoDB replica set (R5-P-6, brief 8 A): it reproduces, so this pins a live
      // defect, not a fake artefact (EXISTING-DEFECTS.md O7; create-tenant-login.r5p6.mongo.test.ts).
      // The relink below starts from a seeded tenant login instead.
      const login = w.db.seed("user", { companyId: C, name: "Asha Login", email: "asha2@x.test", password: "x", role: "TENANT", isActive: true, isDeleted: false });
      w.db.all("tenant").find((t) => t.id === w.t1.id)!.userId = login.id;
      w.db.all("person").find((p) => p.id === w.p1.id)!.userId = login.id;
      const id = login.id as string;
      const relinked = await call(companyUsers.updateCompanyUser as Handler, { params: { userId: id }, body: { tenantId: w.t2.id } });
      const toOwner = await call(companyUsers.updateCompanyUser as Handler, { params: { userId: id }, body: { role: "PROPERTY_OWNER", phone: "0640" } });
      return [created, relinked, toOwner];
    });
    expect(out).toMatchSnapshot();
  });
});

describe("CHARACTERISATION: global user screens (src/controller/global/user/UserController.ts)", () => {
  it("edit an owner's name and phone, change a manager to owner, hard-delete a tenant login", async () => {
    const out = await frozen(async (w) => {
      const owner = w.db.seed("user", { companyId: C, name: "Hawa Owner", email: "hawa@x.test", password: "x", role: "PROPERTY_OWNER", phone: "0650", isActive: true, isDeleted: false });
      const tenantLogin = w.db.seed("user", { companyId: C, name: "Bile Login", email: "bile@x.test", password: "x", role: "TENANT", isActive: true, isDeleted: false });
      w.db.all("tenant").find((t) => t.id === w.t2.id)!.userId = tenantLogin.id;
      w.db.all("person").find((p) => p.id === w.p2.id)!.userId = tenantLogin.id;
      const edited = await call(globalUsers.updateUser as Handler, { params: { id: owner.id }, body: { name: "Hawa H. Owner", phone: "0651" }, user: GLOBAL });
      const role = await call(globalUsers.changeUserRole as Handler, { params: { id: w.manager.id }, body: { role: "PROPERTY_OWNER" }, user: GLOBAL });
      const removed = await call(globalUsers.deleteUser as Handler, { params: { id: tenantLogin.id }, user: GLOBAL });
      return [edited, role, removed];
    });
    expect(out).toMatchSnapshot();
  });
});

describe("CHARACTERISATION: branch user screens (src/controller/admin/branch/BranchUsers.Controller.ts)", () => {
  it("create an owner login for a branch; edit and delete a branch manager", async () => {
    const out = await frozen(async (w) => {
      const created = await call(branchUsers.createBranchUser as Handler, {
        params: { branchId: w.building.id },
        body: { name: "Idil Owner", email: "idil@x.test", password: "secret123", role: "PROPERTY_OWNER", phone: "0660" },
      });
      const edited = await call(branchUsers.updateBranchUser as Handler, {
        params: { branchId: w.building.id, userId: w.manager.id },
        body: { name: "Mona M. Manager", phone: "0621" },
      });
      const deleted = await call(branchUsers.deleteBranchUser as Handler, { params: { branchId: w.building.id, userId: w.manager.id } });
      return [created, edited, deleted];
    });
    expect(out).toMatchSnapshot();
  });
});

/**
 * Q4-14: the platform writers keep Person in step through the one named port
 * (src/areas/core/person-identity.port.ts). Name and phone follow an owner login (ADR-026); email is
 * never synced in either direction (ADR-026, round 4 Q4-15); a tenant login's Person is the one of
 * the profile it is linked to (ADR-024).
 */
describe("Person follows the platform user screens (Q4-14 port)", () => {
  const persons = (db: FakePrisma) => db.all("person");
  const personOf = (db: FakePrisma, userId: unknown) => persons(db).filter((p) => p.userId === userId);

  it("company screens: an owner login gets a Person; name and phone follow; email does not; delete marks it deleted", async () => {
    const w = world();
    const created = await call(companyUsers.createCompanyUser as Handler, {
      body: { name: "Omar Owner", email: "Omar@x.test", password: "secret123", role: "PROPERTY_OWNER", phone: "0630" },
    });
    const id = (created.body as { data: { id: string } }).data.id;
    expect(personOf(w.db, id)).toEqual([
      expect.objectContaining({ companyId: C, origin: "RECORDED", name: "Omar Owner", phone: "0630", email: "omar@x.test", emailNeedsReview: true, isDeleted: false }),
    ]);
    await call(companyUsers.updateCompanyUser as Handler, { params: { userId: id }, body: { name: "Omar O. Owner", phone: "0631", email: "new-login@x.test" } });
    expect(personOf(w.db, id)).toEqual([expect.objectContaining({ name: "Omar O. Owner", phone: "0631", email: "omar@x.test" })]);
    await call(companyUsers.deleteCompanyUser as Handler, { params: { userId: id } });
    expect(personOf(w.db, id)).toEqual([expect.objectContaining({ isDeleted: true })]);
    expect(persons(w.db)).toHaveLength(3); // the two tenant Persons and the owner's: nothing else created
  });

  it("company screens: relinking a tenant login moves it between Persons; making it an owner releases it and gives a new Person", async () => {
    const w = world();
    const login = w.db.seed("user", { companyId: C, name: "Asha Login", email: "asha2@x.test", password: "x", role: "TENANT", isActive: true, isDeleted: false });
    w.db.all("tenant").find((t) => t.id === w.t1.id)!.userId = login.id;
    w.db.all("person").find((p) => p.id === w.p1.id)!.userId = login.id;

    await call(companyUsers.updateCompanyUser as Handler, { params: { userId: login.id }, body: { tenantId: w.t2.id } });
    expect(personOf(w.db, login.id).map((p) => p.id)).toEqual([w.p2.id]);
    // The tenant Person's identity is the profile's, not the login's (ADR-026).
    expect(persons(w.db).find((p) => p.id === w.p2.id)).toEqual(expect.objectContaining({ name: "Bile Tenant", phone: "0612" }));

    await call(companyUsers.updateCompanyUser as Handler, { params: { userId: login.id }, body: { role: "PROPERTY_OWNER", phone: "0640" } });
    const mine = personOf(w.db, login.id);
    expect(mine).toHaveLength(1);
    expect(mine[0].id).not.toBe(w.p1.id);
    expect(mine[0].id).not.toBe(w.p2.id);
    expect(mine[0]).toEqual(expect.objectContaining({ name: "Asha Login", phone: "0640", origin: "RECORDED" }));
    // The tenant Persons are untouched apart from losing the login.
    expect(persons(w.db).find((p) => p.id === w.p2.id)).toEqual(expect.objectContaining({ name: "Bile Tenant", phone: "0612", userId: null }));
  });

  it("global screens: an owner's name and phone follow; a manager made owner gets a Person; a hard-deleted login is released", async () => {
    const w = world();
    const owner = w.db.seed("user", { companyId: C, name: "Hawa Owner", email: "hawa@x.test", password: "x", role: "PROPERTY_OWNER", phone: "0650", isActive: true, isDeleted: false });
    const ownerPerson = w.db.seed("person", { companyId: C, origin: "BACKFILL_OWNER_USER", name: "Hawa Owner", phone: "0650", email: "hawa@x.test", userId: owner.id, isDeleted: false });
    const tenantLogin = w.db.seed("user", { companyId: C, name: "Bile Login", email: "bile@x.test", password: "x", role: "TENANT", isActive: true, isDeleted: false });
    w.db.all("tenant").find((t) => t.id === w.t2.id)!.userId = tenantLogin.id;
    w.db.all("person").find((p) => p.id === w.p2.id)!.userId = tenantLogin.id;

    await call(globalUsers.updateUser as Handler, { params: { id: owner.id }, body: { name: "Hawa H. Owner", phone: "0651", email: "hawa-login@x.test" }, user: GLOBAL });
    expect(persons(w.db).find((p) => p.id === ownerPerson.id)).toEqual(expect.objectContaining({ name: "Hawa H. Owner", phone: "0651", email: "hawa@x.test" }));

    await call(globalUsers.changeUserRole as Handler, { params: { id: w.manager.id }, body: { role: "PROPERTY_OWNER" }, user: GLOBAL });
    expect(personOf(w.db, w.manager.id)).toEqual([expect.objectContaining({ name: "Mona Manager", phone: "0620", email: "mona@x.test", emailNeedsReview: true })]);

    await call(globalUsers.deleteUser as Handler, { params: { id: tenantLogin.id }, user: GLOBAL });
    expect(personOf(w.db, tenantLogin.id)).toEqual([]);
    expect(persons(w.db).find((p) => p.id === w.p2.id)).toEqual(expect.objectContaining({ name: "Bile Tenant", isDeleted: false }));
  });

  it("branch screens: an owner login created for a branch gets its Person", async () => {
    const w = world();
    const created = await call(branchUsers.createBranchUser as Handler, {
      params: { branchId: w.building.id },
      body: { name: "Idil Owner", email: "idil@x.test", password: "secret123", role: "PROPERTY_OWNER", phone: "0660" },
    });
    const id = (created.body as { data: { id: string } }).data.id;
    expect(personOf(w.db, id)).toEqual([expect.objectContaining({ name: "Idil Owner", phone: "0660", email: "idil@x.test" })]);
    // A manager edited on the branch screen has no Person (staff get none in Phase 0, Q4-13).
    await call(branchUsers.updateBranchUser as Handler, { params: { branchId: w.building.id, userId: w.manager.id }, body: { name: "Mona M. Manager" } });
    expect(personOf(w.db, w.manager.id)).toEqual([]);
  });
});
