import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import path from "path";

/**
 * #153 (review of PR #162): THE TWO POSTGRESQL-ONLY BRANCHES OF company-override.service.ts, EXECUTED IN THE SUITE.
 *
 * The suite runs with SUKAAN_DB unset, so `kindForClient`'s PostgreSQL arm (the WRITE's spelling) and
 * companyBillingPicture's PostgreSQL `orderBy` never ran in any test: a plant on either left every suite test green.
 * Here the module is loaded with SUKAAN_DB=postgres (as utils/mongo-filters.test.ts does) and the arguments the
 * service hands the client are read off the call.
 *
 * The expected enum names are READ FROM prisma/schema.postgres.prisma, not repeated here.
 */
const h = vi.hoisted(() => ({ creates: [] as Array<Record<string, any>>, finds: [] as Array<Record<string, any>> }));
vi.mock("@/lib/prisma", () => ({
  default: {
    company: { findFirst: async () => ({ id: "c1", name: "Hamar Homes", currentPlanId: null, currentMembershipId: null }) },
    companyMembership: { findFirst: async () => null },
    subscriptionPlan: { findFirst: async () => null },
    subscriptionPlanVersion: { findFirst: async () => null },
    companyOverride: {
      create: async (a: Record<string, any>) => (h.creates.push(a), { id: "o1", ...a.data }),
      findMany: async (a: Record<string, any>) => (h.finds.push(a), []),
    },
  },
}));
vi.mock("@/areas/platform/ports/building-count", () => ({ countBuildingsFor: async () => 0 }));

const SCHEMA = fs.readFileSync(path.resolve(__dirname, "..", "..", "prisma", "schema.postgres.prisma"), "utf8");
const ENUM = /enum CompanyOverrideKind \{([^}]*)\}/.exec(SCHEMA)![1];
/** stored value -> the name the PostgreSQL client accepts, from the schema itself. */
const NAME_OF = Object.fromEntries([...ENUM.matchAll(/^\s*([A-Z_]+)\s+@map\("([a-z_]+)"\)/gm)].map((m) => [m[2], m[1]]));

async function serviceOn(db: "postgres" | "") {
  vi.resetModules();
  vi.stubEnv("SUKAAN_DB", db);
  h.creates.length = 0;
  h.finds.length = 0;
  return import("@/services/company-override.service");
}
afterEach(() => vi.unstubAllEnvs());

describe("#153: the PostgreSQL arm of the override service", () => {
  it("the schema names three kinds", () => {
    expect(Object.keys(NAME_OF).sort()).toEqual(["discount_amount", "discount_percent", "extra_buildings"]);
  });

  it.each([
    ["discount_amount", { amount: 5 }],
    ["discount_percent", { percent: 5 }],
    ["extra_buildings", { buildings: 1 }],
  ] as const)("a grant of %s is WRITTEN in the enum's name on PostgreSQL and answered in the lower-case spelling", async (kind, value) => {
    const s = await serviceOn("postgres");
    const row = await s.grantOverride({ companyId: "c1", kind, ...value, reason: "r" });
    expect(h.creates).toHaveLength(1);
    expect(h.creates[0].data.kind).toBe(NAME_OF[kind]);
    expect(s.overrideKindOf(h.creates[0].data.kind)).toBe(kind);
    expect(row.kind).toBe(kind);
  });

  it("the same grant is written in the stored spelling on MongoDB", async () => {
    const s = await serviceOn("");
    await s.grantOverride({ companyId: "c1", kind: "discount_amount", amount: 5, reason: "r" });
    expect(h.creates[0].data.kind).toBe("discount_amount");
  });

  it("the bill reads its overrides in MongoDB's order on PostgreSQL: legacy_id (nulls last), createdAt, id", async () => {
    const s = await serviceOn("postgres");
    await s.companyBillingPicture("c1");
    expect(h.finds).toHaveLength(1);
    expect(h.finds[0]).toEqual({ where: { companyId: "c1" }, orderBy: [{ legacyId: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }, { id: "asc" }] });
  });

  it("and MongoDB's read is left with no order at all", async () => {
    const s = await serviceOn("");
    await s.companyBillingPicture("c1");
    expect(h.finds[0]).toEqual({ where: { companyId: "c1" } });
  });
});
