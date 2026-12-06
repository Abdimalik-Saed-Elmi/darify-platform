import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Request } from "express";
import { Prisma, PrismaClient } from "@prisma/client";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";
import { managerTenantVisibleWhere } from "@/utils/manager-scope";

/**
 * SECURITY #26 review round (6 December 2026): THE ORDER OF THE TWO ARMS OF managerTenantVisibleWhere,
 * pinned against a REAL local mongod (synthetic data only), because the in-memory FakePrisma cannot
 * show it. Prisma's MongoDB connector turns each `leaseTenants` relation filter into a $lookup under
 * the SAME alias; the later stage overwrites the earlier. With OR[some(.. unit ..), none(..)] the
 * `none` lookup, which joins no Unit, wins and the `some` arm reads a field that is not there: the
 * query fails, and every manager tenant route through this filter answered 500 on MongoDB. With
 * OR[none, some] the lookup that joins Lease -> Unit survives and both arms read from it.
 *
 * Runs only when TIER2_INDEX_TEST_URL is set, and only against 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27651/?replicaSet=rs0&directConnection=true npx vitest run src/utils/manager-scope-arms.mongo.test.ts
 * It uses its own database (i26_manager_scope_arms_test), dropped at the start and the end.
 *
 * Proved both ways: with the two arms of managerTenantVisibleWhere swapped back, the first describe
 * fails (the in-scope and lease-less reads throw instead of answering).
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "i26_manager_scope_arms_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = () => {
  const u = new globalThis.URL(URL!);
  u.pathname = "/" + DB;
  return u.toString();
};

const C = "000000000000000000000c26";
const DAYAX = "0000000000000000000000b1";
const WABERI = "0000000000000000000000b2";
const scoped = (...buildingIds: string[]) => ({ managerScope: { companyId: C, buildingIds } }) as unknown as Request;

describe.skipIf(!local)("managerTenantVisibleWhere on a real mongod: the arm order", { timeout: 120_000 }, () => {
  let prisma: PrismaClient;
  const t: Record<string, string> = {};

  beforeAll(async () => {
    prisma = new PrismaClient({ ...sharedPrismaClientOptions, datasourceUrl: dbUrl() });
    await prisma.$connect();
    await prisma.$runCommandRaw({ dropDatabase: 1 });
    const unit = async (buildingId: string, n: string) =>
      (await prisma.unit.create({ data: { companyId: C, buildingId, unitNumber: n, floorNumber: 1 }, select: { id: true } })).id;
    const tenant = async (name: string) =>
      (await prisma.tenant.create({ data: { companyId: C, displayName: name }, select: { id: true } })).id;
    const lease = async (unitId: string, tenantId: string, leaseDeleted = false) => {
      const l = await prisma.lease.create({ data: { companyId: C, unitId, startDate: new Date("2026-09-01T00:00:00Z"), rentAmount: 400, isDeleted: leaseDeleted }, select: { id: true } });
      await prisma.leaseTenant.create({ data: { leaseId: l.id, tenantId } });
    };
    const d1 = await unit(DAYAX, "D1");
    const w1 = await unit(WABERI, "W1");
    t.zahra = await tenant("Zahra Invented"); // a live lease in Dayax
    t.faarax = await tenant("Faarax Invented"); // a live lease in Waberi Heights
    t.newcomer = await tenant("Newcomer Invented"); // no lease at all
    t.former = await tenant("Former Invented"); // only a deleted lease, in Waberi Heights
    await lease(d1, t.zahra);
    await lease(w1, t.faarax);
    await lease(w1, t.former, true);
  }, 60_000);
  afterAll(async () => {
    await prisma?.$runCommandRaw({ dropDatabase: 1 });
    await prisma?.$disconnect();
  }, 60_000);

  const visible = (id: string, req: Request, where = managerTenantVisibleWhere(req)) =>
    prisma.tenant.findFirst({ where: { id, companyId: C, isDeleted: false, ...where }, select: { id: true } });

  it("a tenant in the manager's building is visible (on the old order this threw)", async () => {
    expect(await visible(t.zahra, scoped(DAYAX))).toEqual({ id: t.zahra });
  });
  it("a tenant in a building he does not manage is not", async () => {
    expect(await visible(t.faarax, scoped(DAYAX))).toBeNull();
  });
  it("a tenant with no lease at all, and one whose only lease is deleted, are visible", async () => {
    expect(await visible(t.newcomer, scoped(DAYAX))).toEqual({ id: t.newcomer });
    expect(await visible(t.former, scoped(DAYAX))).toEqual({ id: t.former });
  });
  it("two buildings ({ in: [...] }): both tenants visible", async () => {
    expect(await visible(t.zahra, scoped(DAYAX, WABERI))).toEqual({ id: t.zahra });
    expect(await visible(t.faarax, scoped(DAYAX, WABERI))).toEqual({ id: t.faarax });
  });
  it("the list form (findMany, as GET /manager/tenants) answers exactly the visible set", async () => {
    const rows = await prisma.tenant.findMany({ where: { companyId: C, isDeleted: false, ...managerTenantVisibleWhere(scoped(DAYAX)) }, select: { id: true } });
    expect(rows.map((r) => r.id).sort()).toEqual([t.zahra, t.newcomer, t.former].sort());
  });

  // ---- probes: the shapes that would regress if someone reorders or reshapes the arms ----
  const SOME_IN = (buildingId: string): Prisma.TenantWhereInput => ({
    leaseTenants: { some: { isDeleted: false, lease: { isDeleted: false, unit: { buildingId, isDeleted: false } } } },
  });
  const NONE_LIVE: Prisma.TenantWhereInput = { leaseTenants: { none: { isDeleted: false, lease: { isDeleted: false } } } };
  const SOME_LIVE: Prisma.TenantWhereInput = { leaseTenants: { some: { isDeleted: false, lease: { isDeleted: false } } } };

  const outcome = (p: Promise<unknown>) =>
    p.then(
      (v) => ({ ok: true as const, v }),
      (e: unknown) => ({ ok: false as const, e: String((e as Error)?.message ?? e).slice(0, 200) }),
    );

  it("PROBE the reverted order OR[some(unit), none]: it does not answer on MongoDB (the bug #26's review found)", async () => {
    const r = await outcome(visible(t.zahra, scoped(DAYAX), { OR: [SOME_IN(DAYAX), NONE_LIVE] }));
    expect(r.ok).toBe(false);
  });
  it("PROBE OR[none, some(unit)] answers the same as the exported filter", async () => {
    expect(await visible(t.zahra, scoped(DAYAX), { OR: [NONE_LIVE, SOME_IN(DAYAX)] })).toEqual({ id: t.zahra });
    expect(await visible(t.faarax, scoped(DAYAX), { OR: [NONE_LIVE, SOME_IN(DAYAX)] })).toBeNull();
  });
  it("PROBE OR[some(unit), some(lease only)]: a deeper `some` followed by a shallower one on the same relation", async () => {
    const r = await outcome(visible(t.zahra, scoped(DAYAX), { OR: [SOME_IN(DAYAX), SOME_LIVE] }));
    expect(r.ok).toBe(false);
  });
  it("PROBE OR[some(lease only), some(unit)]: shallower first, deeper last, answers", async () => {
    expect(await visible(t.zahra, scoped(DAYAX), { OR: [SOME_LIVE, SOME_IN(DAYAX)] })).toEqual({ id: t.zahra });
  });
  it("PROBE OR[some(unit in Dayax), some(unit in Waberi)]: two arms of the same depth answer", async () => {
    expect(await visible(t.faarax, scoped(DAYAX), { OR: [SOME_IN(DAYAX), SOME_IN(WABERI)] })).toEqual({ id: t.faarax });
  });
});
