/*
 * REVIEW OF PR #30: a `sort-array` rule with `byValue` but WITHOUT `reportOrder` must refuse to load,
 * because it would sort an explicit enum order (the ticket-57 class) away in silence. The type makes
 * the combination unrepresentable; this proves the load-time refusal for a rule that arrives through a
 * cast, and that the lane that introduced `byValue` still loads.
 */
import { describe, expect, it } from "vitest";
import { assertNormalisationRules, type NormalisationRule } from "./normalisation";
import { OWNER_TENANT_FINANCIALS_RULES } from "./rules-m2-owner-tenant-financials";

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
});
