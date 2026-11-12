import { describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { readBuildingBusinesses, type BuildingBusinessActor, type BuildingBusinessesDeps, type BuildingBusinessPeriod, type BuildingBusinessUse } from "./building-businesses";

/**
 * The building page's "Businesses" read (Brief 16 item 6; contract 3.4), on the in-memory client.
 * Core composes; the three period readers and the module-use reader are plain callbacks, here
 * recorded so "never calls that reader" is measured, not assumed. Every name is invented.
 */

const C = "c0000000000000000000000a";
const OTHER = "c000000000000000000000bb";
const ADMIN: BuildingBusinessActor = { id: "a0000000000000000000000a", role: "ADMIN", companyId: C };

const period = (id: string, from: string, to: string | null, unitCount: number, extra: Record<string, unknown> = {}): BuildingBusinessPeriod => ({ id, effectiveFrom: `${from}T00:00:00.000Z`, effectiveTo: to ? `${to}T00:00:00.000Z` : null, unitCount, ...extra });

function setup(uses: { sales: BuildingBusinessUse; assoc: BuildingBusinessUse }) {
  const fake = new FakePrisma({ schema: true });
  const building = fake.seed("building", { companyId: C, name: "Hodan Tower", isDeleted: false });
  const calls: string[] = [];
  const asked: Array<[string | undefined, string]> = [];
  const reader = (business: string, periods: BuildingBusinessPeriod[]) => async (_db: unknown, companyId: string, buildingId: string) => {
    calls.push(`${business}:${companyId}:${buildingId}`);
    return periods;
  };
  const deps: BuildingBusinessesDeps = {
    sources: [
      { business: "sales", name: "Real Estate", switched: true, periods: reader("sales", [period("s1", "2026-01-01", "2026-03-01", 10, { currency: "USD", sellMode: "UNIT_BY_UNIT" })]) },
      { business: "assoc", name: "Association Management", switched: true, periods: reader("assoc", [period("a1", "2026-06-01", null, 10, { associationName: "Hodan Tower Owners" })]) },
      { business: "pm", name: "Property Management", switched: false, periods: reader("pm", [period("p1", "2026-01-01", null, 4, { unitIds: ["u1", "u2", "u3", "u4"] })]) },
    ],
    moduleUse: async (actor, capability) => {
      asked.push([actor.id, capability]);
      return uses[capability];
    },
  };
  return { fake, buildingId: building.id as string, deps, calls, asked };
}

describe("the building page read: GET /buildings/:buildingId/businesses (Brief 16 item 6)", () => {
  it("answers the Building and one entry per business, each with its name, use and its own periods", async () => {
    const { fake, buildingId, deps, calls, asked } = setup({ sales: "full", assoc: "read_only" });
    const out = await readBuildingBusinesses(fake.direct, deps, { companyId: C, buildingId, actor: ADMIN });
    expect(out.building).toEqual({ id: buildingId, name: "Hodan Tower" });
    expect(out.businesses.map((b) => [b.business, b.name, b.use, b.periods.length])).toEqual([
      ["sales", "Real Estate", "full", 1],
      ["assoc", "Association Management", "read_only", 1],
      ["pm", "Property Management", "full", 1],
    ]);
    // Each business's periods pass through untouched, with their own fields (sales carries currency).
    expect(out.businesses[0].periods[0]).toMatchObject({ id: "s1", unitCount: 10, currency: "USD", effectiveTo: "2026-03-01T00:00:00.000Z" });
    expect(out.businesses[2].periods[0]).toMatchObject({ id: "p1", unitCount: 4, unitIds: ["u1", "u2", "u3", "u4"], effectiveTo: null });
    expect(calls).toEqual([`sales:${C}:${buildingId}`, `assoc:${C}:${buildingId}`, `pm:${C}:${buildingId}`]);
    // Property Management is not a switched Module (ADR-027): nobody is asked about it.
    expect(asked).toEqual([[ADMIN.id, "sales"], [ADMIN.id, "assoc"]]);
  });

  it("a switched Module at use none is answered locked: use none, no periods, and its reader is NEVER called", async () => {
    const { fake, buildingId, deps, calls } = setup({ sales: "none", assoc: "full" });
    const out = await readBuildingBusinesses(fake.direct, deps, { companyId: C, buildingId, actor: ADMIN });
    expect(out.businesses[0]).toEqual({ business: "sales", name: "Real Estate", use: "none", periods: [] });
    expect(out.businesses.map((b) => [b.business, b.use, b.periods.length])).toEqual([["sales", "none", 0], ["assoc", "full", 1], ["pm", "full", 1]]);
    expect(calls).toEqual([`assoc:${C}:${buildingId}`, `pm:${C}:${buildingId}`]);
    expect(JSON.stringify(out)).not.toMatch(/UNIT_BY_UNIT|s1/);
  });

  it("with neither switched Module, only Property Management's reader runs, and PM is always full", async () => {
    const { fake, buildingId, deps, calls } = setup({ sales: "none", assoc: "none" });
    const out = await readBuildingBusinesses(fake.direct, deps, { companyId: C, buildingId, actor: ADMIN });
    expect(out.businesses).toMatchObject([
      { business: "sales", name: "Real Estate", use: "none", periods: [] },
      { business: "assoc", name: "Association Management", use: "none", periods: [] },
      { business: "pm", name: "Property Management", use: "full" },
    ]);
    expect(calls).toEqual([`pm:${C}:${buildingId}`]);
    expect(JSON.stringify(out)).not.toMatch(/Hodan Tower Owners/);
  });

  it("a Building of another Company, or a deleted one, is not found, and no reader and no module check runs", async () => {
    const { fake, buildingId, deps, calls, asked } = setup({ sales: "full", assoc: "full" });
    const notFound = async (companyId: string, id: string) => {
      try {
        await readBuildingBusinesses(fake.direct, deps, { companyId, buildingId: id, actor: ADMIN });
      } catch (e) {
        return (e as Error).name;
      }
      return "OK";
    };
    expect(await notFound(OTHER, buildingId)).toBe("BuildingNotFoundError");
    const gone = fake.seed("building", { companyId: C, name: "Old Block", isDeleted: true });
    expect(await notFound(C, gone.id as string)).toBe("BuildingNotFoundError");
    expect(calls).toEqual([]);
    expect(asked).toEqual([]);
  });
});
