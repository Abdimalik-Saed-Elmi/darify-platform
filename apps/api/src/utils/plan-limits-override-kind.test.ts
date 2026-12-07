import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * #155 F-D (the Fable review of #152), done in #109: THE COMPANY'S EXTRA-BUILDING GRANT COUNTS ON THE POSTGRESQL ARM.
 *
 * `CompanyOverride.kind` is a String on MongoDB ("extra_buildings") and the enum CompanyOverrideKind on PostgreSQL,
 * whose client hands the row back as the enum VALUE ("EXTRA_BUILDINGS"; stored @map("extra_buildings")). Before
 * b8c4f820 getCompanyPlanLimits filtered `where: { kind: "extra_buildings" }`, which the PostgreSQL client refused -
 * every building and unit create answered 500 there. b8c4f820 reads the Company's overrides unfiltered and compares
 * the kind in JS by its MongoDB spelling, lower-cased. This proves the half the fix exists for, which nothing
 * proved: a grant in the PostgreSQL client's spelling MOVES THE LIMIT (and a revoked or future one does not).
 *
 * The rows are what each client returns (FakePrisma, seeded in each spelling); the query is read off the call, so a
 * return of the `where: { kind }` filter - the 500 on PostgreSQL - fails here by name. The real PostgreSQL client is
 * exercised end to end by the write comparator (POST /buildings on PostgreSQL, refuse-plan-limit and every 201) and
 * by the #109 as-run's plan-limit probe on a real PostgreSQL database (docs/docs/findings/P2-11-buildings-post).
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma, overrideQueries: [] as unknown[] }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy(
    {},
    {
      get: (_t, p) => {
        const client = h.db.asGlobalClient as unknown as Record<string | symbol, unknown>;
        if (p !== "companyOverride") return client[p];
        const delegate = client.companyOverride as { findMany: (a: unknown) => Promise<unknown> };
        return { ...delegate, findMany: (a: unknown) => (h.overrideQueries.push(a), delegate.findMany(a)) };
      },
    },
  ),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { checkPlanLimit, getCompanyPlanLimits, PlanLimitError } from "@/utils/plan-limits";

const C = "665f0000000000000000c001";
const PLAN = "665f0000000000000000pl01";
const NOW = new Date();
const day = (d: number) => new Date(NOW.getTime() + d * 86_400_000);

function seed(grants: Array<{ kind: string; buildings: number; startsOn?: Date; endsOn?: Date | null; revokedAt?: Date | null }>, liveBuildings = 3) {
  h.db = new FakePrisma({ schema: true });
  h.overrideQueries = [];
  h.db.seed("subscriptionPlan", { id: PLAN, name: "Growth", monthlyPrice: 99, setupPrice: 0, maxBuildings: 3, maxUnits: 20, maxStaffUsers: 2, currentVersion: 1, isActive: true, isDeleted: false, sortOrder: 1 });
  h.db.seed("company", { id: C, name: "Hamar Homes", currentPlanId: PLAN, maxBuildings: 3, isDeleted: false, isActive: true });
  for (let i = 0; i < liveBuildings; i += 1) h.db.seed("building", { companyId: C, name: `B${i}`, isDeleted: false, isActive: true });
  grants.forEach((g, i) =>
    h.db.seed("companyOverride", { id: `665f000000000000000of${i}00`, companyId: C, reason: "season", startsOn: day(-10), endsOn: null, revokedAt: null, ...g }),
  );
}

beforeEach(() => seed([]));

describe("#155 F-D: an extra-building grant counts in the PostgreSQL client's spelling", () => {
  it("THE CONTROL: a full plan with no grant refuses the next Building", async () => {
    await expect(checkPlanLimit(C, "buildings", 1)).rejects.toBeInstanceOf(PlanLimitError);
  });

  it("an EXTRA_BUILDINGS grant (the PostgreSQL enum value) raises the limit by its buildings, and the next Building is allowed", async () => {
    seed([{ kind: "EXTRA_BUILDINGS", buildings: 2 }]);
    expect((await getCompanyPlanLimits(C)).maxBuildings).toBe(5);
    await expect(checkPlanLimit(C, "buildings", 1)).resolves.toBeUndefined();
    await expect(checkPlanLimit(C, "buildings", 2)).resolves.toBeUndefined();
    await expect(checkPlanLimit(C, "buildings", 3)).rejects.toMatchObject({ limit: 5, current: 3, requested: 3 });
  });

  it("the same grant in the MongoDB spelling answers the same", async () => {
    seed([{ kind: "extra_buildings", buildings: 2 }]);
    expect((await getCompanyPlanLimits(C)).maxBuildings).toBe(5);
  });

  it("the discounts are not grants, in either spelling", async () => {
    seed([{ kind: "DISCOUNT_AMOUNT", buildings: 9 }, { kind: "discount_percent", buildings: 9 }]);
    expect((await getCompanyPlanLimits(C)).maxBuildings).toBe(3);
  });

  it("a revoked, a future and an ended grant count for nothing", async () => {
    seed([
      { kind: "EXTRA_BUILDINGS", buildings: 2, revokedAt: day(-1) },
      { kind: "EXTRA_BUILDINGS", buildings: 2, startsOn: day(5) },
      { kind: "EXTRA_BUILDINGS", buildings: 2, endsOn: day(-1) },
    ]);
    expect((await getCompanyPlanLimits(C)).maxBuildings).toBe(3);
    await expect(checkPlanLimit(C, "buildings", 1)).rejects.toBeInstanceOf(PlanLimitError);
  });

  it("the overrides are read by Company only: no `kind` in the query, which the PostgreSQL client refused (500 before b8c4f820)", async () => {
    seed([{ kind: "EXTRA_BUILDINGS", buildings: 1 }]);
    await getCompanyPlanLimits(C);
    expect(h.overrideQueries).toHaveLength(1);
    expect((h.overrideQueries[0] as { where: Record<string, unknown> }).where).toEqual({ companyId: C });
  });
});
