import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Request } from "express";
import { Prisma, PrismaClient } from "@prisma/client";
import { managerVisibleUsersWhere } from "@/utils/manager-scope";

/**
 * SECURITY #150 item 2 (7 December 2026): managerVisibleUsersWhere had the same MongoDB $lookup-alias
 * bug as managerTenantVisibleWhere (#26): in the tenant arm (`tenantProfiles.some.OR` over
 * `leaseTenants`) and in the owner arm (`OR` over `ownerships`) the `some` arm came before the `none`
 * arm. Prisma's MongoDB connector emits one $lookup per arm into the SAME alias and the later stage
 * overwrites the earlier, so the `some` arm read a field the `none` lookup does not carry: GET
 * /manager/users and /manager/users/:userId answered 500 for any tenant user with a lease and any owner
 * with an ownership. None-first in both inner ORs.
 *
 * Pinned against a REAL local mongod (synthetic data only), because FakePrisma cannot show it. Runs only
 * when TIER2_INDEX_TEST_URL is set, and only against 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27651/?replicaSet=rs0&directConnection=true npx vitest run src/utils/manager-visible-users-arms.mongo.test.ts
 * It uses its own database (i150_manager_visible_users_test), dropped at the start and the end.
 * Every name is invented.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "i150_manager_visible_users_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = () => {
  const u = new globalThis.URL(URL!);
  u.pathname = "/" + DB;
  return u.toString();
};

const C = "000000000000000000000c50";
const DAYAX = "0000000000000000000000b1";
const WABERI = "0000000000000000000000b2";
const scoped = (...buildingIds: string[]) => ({ managerScope: { companyId: C, buildingIds } }) as unknown as Request;

describe.skipIf(!local)("managerVisibleUsersWhere on a real mongod: none-first in both inner ORs", { timeout: 120_000 }, () => {
  let prisma: PrismaClient;
  const u: Record<string, string> = {};

  beforeAll(async () => {
    prisma = new PrismaClient({ datasourceUrl: dbUrl() });
    await prisma.$connect();
    await prisma.$runCommandRaw({ dropDatabase: 1 });
    let n = 0;
    const user = async (role: "MANAGER" | "TENANT" | "PROPERTY_OWNER", name: string) =>
      (await prisma.user.create({ data: { companyId: C, role, name, email: `u${++n}@example.test`, password: "x" }, select: { id: true } })).id;
    const unit = async (buildingId: string, no: string) =>
      (await prisma.unit.create({ data: { companyId: C, buildingId, unitNumber: no, floorNumber: 1 }, select: { id: true } })).id;
    const profile = async (userId: string, name: string) =>
      (await prisma.tenant.create({ data: { companyId: C, userId, displayName: name }, select: { id: true } })).id;
    const lease = async (unitId: string, tenantId: string) => {
      const l = await prisma.lease.create({ data: { companyId: C, unitId, startDate: new Date("2026-09-01T00:00:00Z"), rentAmount: 400 }, select: { id: true } });
      await prisma.leaseTenant.create({ data: { leaseId: l.id, tenantId } });
    };
    const owns = (ownerId: string, unitId: string) =>
      prisma.ownership.create({ data: { companyId: C, unitId, ownerId, startDate: new Date("2026-01-01T00:00:00Z") } });

    const d1 = await unit(DAYAX, "D1");
    const w1 = await unit(WABERI, "W1");
    const d2 = await unit(DAYAX, "D2");
    const w2 = await unit(WABERI, "W2");

    u.mgrDayax = await user("MANAGER", "Hassan Invented");
    u.mgrWaberi = await user("MANAGER", "Warsame Invented");
    await prisma.staffAssignment.create({ data: { companyId: C, userId: u.mgrDayax, buildingId: DAYAX } });
    await prisma.staffAssignment.create({ data: { companyId: C, userId: u.mgrWaberi, buildingId: WABERI } });

    u.tenantDayax = await user("TENANT", "Zahra Invented"); // a live lease in Dayax
    u.tenantWaberi = await user("TENANT", "Faarax Invented"); // a live lease in Waberi Heights
    u.tenantNoLease = await user("TENANT", "Newcomer Invented"); // a profile, no lease
    await lease(d1, await profile(u.tenantDayax, "Zahra Invented"));
    await lease(w1, await profile(u.tenantWaberi, "Faarax Invented"));
    await profile(u.tenantNoLease, "Newcomer Invented");

    u.ownerDayax = await user("PROPERTY_OWNER", "Cali Invented");
    u.ownerWaberi = await user("PROPERTY_OWNER", "Muuse Invented");
    u.ownerNone = await user("PROPERTY_OWNER", "Hodan Invented");
    await owns(u.ownerDayax, d2);
    await owns(u.ownerWaberi, w2);
  }, 60_000);
  afterAll(async () => {
    await prisma?.$runCommandRaw({ dropDatabase: 1 });
    await prisma?.$disconnect();
  }, 60_000);

  const list = async (req: Request, where = managerVisibleUsersWhere(req)) =>
    (await prisma.user.findMany({ where: { companyId: C, isDeleted: false, ...where }, select: { id: true } })).map((r) => r.id).sort();
  const one = (id: string, req: Request, where = managerVisibleUsersWhere(req)) =>
    prisma.user.findFirst({ where: { id, companyId: C, isDeleted: false, ...where }, select: { id: true } });

  it("GET /manager/users (findMany): exactly his managers, his tenants, lease-less tenants, his owners and owners with no ownership", async () => {
    expect(await list(scoped(DAYAX))).toEqual([u.mgrDayax, u.tenantDayax, u.tenantNoLease, u.ownerDayax, u.ownerNone].sort());
  });
  it("GET /manager/users/:userId (findFirst): a tenant user with a lease in his building answers (on the old order this threw)", async () => {
    expect(await one(u.tenantDayax, scoped(DAYAX))).toEqual({ id: u.tenantDayax });
  });
  it("an owner with an ownership in his building answers (on the old order this threw)", async () => {
    expect(await one(u.ownerDayax, scoped(DAYAX))).toEqual({ id: u.ownerDayax });
  });
  it("a tenant user and an owner in a building he does not manage are not visible", async () => {
    expect(await one(u.tenantWaberi, scoped(DAYAX))).toBeNull();
    expect(await one(u.ownerWaberi, scoped(DAYAX))).toBeNull();
    expect(await one(u.mgrWaberi, scoped(DAYAX))).toBeNull();
  });
  it("two buildings ({ in: [...] }): everybody visible", async () => {
    expect(await list(scoped(DAYAX, WABERI))).toEqual(Object.values(u).sort());
  });

  // ---- probes: the old (some-first) shapes, built inline, do not answer on MongoDB ----
  const outcome = (p: Promise<unknown>) =>
    p.then(
      (v) => ({ ok: true as const, v }),
      (e: unknown) => ({ ok: false as const, e: String((e as Error)?.message ?? e).slice(0, 200) }),
    );
  const TENANT_SOME_FIRST: Prisma.UserWhereInput = {
    role: "TENANT",
    tenantProfiles: {
      some: {
        isDeleted: false,
        OR: [
          { leaseTenants: { some: { isDeleted: false, lease: { isDeleted: false, unit: { buildingId: DAYAX, isDeleted: false } } } } },
          { leaseTenants: { none: { isDeleted: false, lease: { isDeleted: false } } } },
        ],
      },
    },
  };
  const OWNER_SOME_FIRST: Prisma.UserWhereInput = {
    role: "PROPERTY_OWNER",
    OR: [
      { ownerships: { some: { isDeleted: false, unit: { buildingId: DAYAX, isDeleted: false } } } },
      { ownerships: { none: { isDeleted: false } } },
    ],
  };
  it("PROBE the old tenant arm order (some, none): it does not answer for a tenant user with a lease", async () => {
    expect((await outcome(one(u.tenantDayax, scoped(DAYAX), TENANT_SOME_FIRST))).ok).toBe(false);
  });
  it("PROBE the old owner arm order (some, none): it does not answer for an owner with an ownership", async () => {
    expect((await outcome(one(u.ownerDayax, scoped(DAYAX), OWNER_SOME_FIRST))).ok).toBe(false);
  });
  it("PROBE each swap is needed: tenant arm fixed but owner arm old, and the reverse, both still fail", async () => {
    const fixed = managerVisibleUsersWhere(scoped(DAYAX))!;
    const [mgrArm, tenantArm, ownerArm] = fixed.OR as Prisma.UserWhereInput[];
    const onlyTenantFixed: Prisma.UserWhereInput = { ...fixed, OR: [mgrArm, tenantArm, OWNER_SOME_FIRST] };
    const onlyOwnerFixed: Prisma.UserWhereInput = { ...fixed, OR: [mgrArm, TENANT_SOME_FIRST, ownerArm] };
    expect((await outcome(one(u.ownerDayax, scoped(DAYAX), onlyTenantFixed))).ok).toBe(false);
    expect((await outcome(one(u.tenantDayax, scoped(DAYAX), onlyOwnerFixed))).ok).toBe(false);
  });
});
