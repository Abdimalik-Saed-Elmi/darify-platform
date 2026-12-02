/*
 * REVIEW OF PR #30: a `sort-array` rule with `byValue` but WITHOUT `reportOrder` must refuse to load,
 * because it would sort an explicit enum order (the ticket-57 class) away in silence. The type makes
 * the combination unrepresentable; this proves the load-time refusal for a rule that arrives through a
 * cast, and that the lane that introduced `byValue` still loads.
 */
import { describe, expect, it } from "vitest";
import { assertNormalisationRules, tiedOrder, type NormalisationRule } from "./normalisation";
import { CORE_MANAGER_RULES } from "./rules-core-manager";
import { OWNER_TENANT_FINANCIALS_RULES } from "./rules-m2-owner-tenant-financials";
import { ADMIN_REPORTS_RULES } from "./rules-admin-reports";
import { REPORTS_MANAGER_RULES } from "./rules-reports-manager";

const base = { kind: "sort-array", route: "/r", pointer: "/data/items", by: "type", reason: "test" } as const;

describe("assertNormalisationRules", () => {
  it("REFUSES a byValue sort-array rule without reportOrder (the plant)", () => {
    const planted = { ...base, byValue: true } as unknown as NormalisationRule;
    expect(() => assertNormalisationRules([planted])).toThrow(/byValue must also set reportOrder: true/);
  });

  it("names the offending rule", () => {
    const planted = { ...base, byValue: true, reportOrder: false } as unknown as NormalisationRule;
    expect(() => assertNormalisationRules([planted])).toThrow(/\/r \/data\/items/);
  });

  it("accepts byValue together with reportOrder, and an id-keyed rule with neither", () => {
    expect(() =>
      assertNormalisationRules([
        { ...base, byValue: true, reportOrder: true },
        { kind: "sort-array", route: "/r", pointer: "/data/units", by: "id", reason: "test" },
      ]),
    ).not.toThrow();
  });

  it("accepts the m2-owner-tenant-financials rule set that introduced byValue", () => {
    expect(() => assertNormalisationRules(OWNER_TENANT_FINANCIALS_RULES)).not.toThrow();
  });

  // Reports-tie rerun (PR #51): the two report lanes' rule sets load - admin-reports' from its
  // generated JSON (rules-admin-reports.json via rules-admin-reports.ts), reports-manager's
  // hand-written - so a malformed rule (a tiesBy without reportOrder, say) fails here before any run.
  it("accepts the m2-admin-reports rule set (loaded from scripts/m2/rules-admin-reports.json)", () => {
    expect(ADMIN_REPORTS_RULES.length).toBeGreaterThan(0);
    expect(() => assertNormalisationRules(ADMIN_REPORTS_RULES)).not.toThrow();
  });

  it("accepts the m2-reports-manager rule set", () => {
    expect(REPORTS_MANAGER_RULES.length).toBeGreaterThan(0);
    expect(() => assertNormalisationRules(REPORTS_MANAGER_RULES)).not.toThrow();
  });
});

/*
 * TICKET 58: tied rows compared as sets. The plant is the measured shape - two ownerships sharing a
 * startDate, returned in opposite orders - and every arm that must STILL differ is proved beside it.
 */
describe("tiedOrder (ticket 58)", () => {
  const own = (id: string, startDate: string | null) => ({ id, startDate });
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
  const canon = (xs: { id: string; startDate: string | null }[]) => tiedOrder(xs, ids(xs), ["startDate"]);

  it("a tied pair in opposite orders compares EQUAL (the measured flake)", () => {
    const mongo = [own("A", "2025-01-01"), own("B", "2025-01-01"), own("C", "2024-01-01")];
    const pg = [own("B", "2025-01-01"), own("A", "2025-01-01"), own("C", "2024-01-01")];
    expect(canon(mongo).order).toEqual(canon(pg).order);
    expect(canon(mongo)).toMatchObject({ order: ["{A|B}", "C"], tiedGroups: 1, missing: [] });
  });

  it("an order of DIFFERENT keys still differs (not a tie)", () => {
    const mongo = [own("A", "2025-01-01"), own("C", "2024-01-01")];
    const pg = [own("C", "2024-01-01"), own("A", "2025-01-01")];
    expect(canon(mongo).order).not.toEqual(canon(pg).order);
    expect(canon(mongo).tiedGroups).toBe(0);
  });

  it("a ONE-SIDED tie (PostgreSQL ties, MongoDB distinct) is REPORTED, never set-compared", () => {
    const mongo = [own("A", "2025-02-01"), own("B", "2025-01-01")];
    const pg = [own("A", "2025-01-01"), own("B", "2025-01-01")];
    expect(canon(mongo)).toMatchObject({ order: ["A", "B"], tiedGroups: 0 });
    expect(canon(pg)).toMatchObject({ order: ["{A|B}"], tiedGroups: 1 });
    expect(canon(mongo).order).not.toEqual(canon(pg).order);
    // the mirror: MongoDB ties, PostgreSQL distinct, in the order that would match if ties were ignored
    const mongoTied = [own("A", "2025-01-01"), own("B", "2025-01-01")];
    const pgDistinct = [own("A", "2025-02-01"), own("B", "2025-01-01")];
    expect(canon(mongoTied).order).not.toEqual(canon(pgDistinct).order);
  });

  it("keys SORTED differently (a NULL first on one side - ticket 63) still differ", () => {
    const mongo = [own("N", null), own("A", "2025-01-01"), own("B", "2025-01-01")];
    const pg = [own("A", "2025-01-01"), own("B", "2025-01-01"), own("N", null)];
    expect(canon(mongo).order).not.toEqual(canon(pg).order);
  });

  it("only CONSECUTIVE equal keys group, so a tie split by another row is not one set", () => {
    const xs = [own("A", "2025-01-01"), own("C", "2024-01-01"), own("B", "2025-01-01")];
    expect(canon(xs)).toMatchObject({ order: ["A", "C", "B"], tiedGroups: 0 });
  });

  it("a missing tiesBy field is reported, never silently grouped", () => {
    const xs = [{ id: "A" }, { id: "B" }] as unknown as { id: string; startDate: string | null }[];
    expect(canon(xs).missing).toEqual([0, 1]);
  });

  it("compound and dotted keys: equal on all keys ties, unequal on the second does not", () => {
    const xs = [{ id: "A", f: 1, u: { n: "x" } }, { id: "B", f: 1, u: { n: "x" } }, { id: "C", f: 1, u: { n: "y" } }];
    expect(tiedOrder(xs, ids(xs), ["f", "u.n"])).toMatchObject({ order: ["{A|B}", "C"], tiedGroups: 1, missing: [] });
  });
});

describe("assertNormalisationRules: tiesBy (ticket 58)", () => {
  const sa = { kind: "sort-array", route: "/r", pointer: "/data", by: "id", reason: "test" } as const;
  it("REFUSES tiesBy without reportOrder", () => {
    expect(() => assertNormalisationRules([{ ...sa, tiesBy: ["startDate"] } as unknown as NormalisationRule])).toThrow(/tiesBy must set reportOrder/);
  });
  it("REFUSES an empty tiesBy", () => {
    expect(() => assertNormalisationRules([{ ...sa, reportOrder: true, tiesBy: [] } as unknown as NormalisationRule])).toThrow(/tiesBy must set reportOrder/);
  });
  it("accepts the core-manager rule set that introduced tiesBy", () => {
    expect(() => assertNormalisationRules(CORE_MANAGER_RULES)).not.toThrow();
  });
});
