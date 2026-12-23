import { describe, expect, it } from "vitest";
import {
  STRICT_MONEY_MAX,
  STRICT_MONEY_TOO_LARGE,
  STRICT_RATE_MESSAGE,
  unitTypeBulkCreateSchema,
  unitTypeCreateSchema,
  unitTypeUpdateSchema,
} from "./UnitTypeValidation";
import { buildingCreateSchema, bulkUnitCreateSchema, unitCreateSchema, unitUpdateSchema } from "@/validation/admin/building/BuildingValidation";
import { UNIT_TYPE_RATE_MAX, UNIT_TYPE_RATE_TOO_LARGE, serviceChargeRate } from "@/business/core/unit-type/domain/unit-type";
import { UNIT_MONEY_MAX, UNIT_MONEY_TOO_LARGE, unitMoneyNotInCents } from "@/business/core/unit/domain/unit";
import { AUTO_GENERATE_RENT_MAX, AUTO_GENERATE_RENT_TOO_LARGE, autoGenerationCheck } from "@/business/core/building/domain/building";

/**
 * #168 item 2 (the #167 review's strict-rate edge cases; taken on the recommendation, 15 Dec): every amount the
 * strict money rule (strictMoneyAround) guards - a unit type's Management Charge rate, a Unit's five Rents and its
 * override, POST /buildings' default rent - is refused above 999,999,999.99 (400, the same fieldErrors shape as every
 * other refusal), and a JSON -0 is written as 0. Before it, "12345678901234567.89" was accepted and stored rounded
 * (12345678901234568), 1e306 was accepted, and -0 was stored as -0.
 *
 * The bound is checked again by each domain's own rule, for a caller that passes no route (a job, an import), with
 * the SAME number and words (the domain layer imports nothing, so each states it once more).
 */
const TOO_LARGE: Array<[string, unknown]> = [
  ["1000000000", 1000000000],
  ['"1000000000"', "1000000000"],
  ["999999999.99 + 0.01", 1000000000.0],
  ["1e306", 1e306],
  ['"12345678901234567.89"', "12345678901234567.89"],
  ["12345678901234567", 12345678901234567],
];
const AT_THE_BOUND: Array<[unknown, number]> = [
  [999999999.99, 999999999.99],
  ["999999999.99", 999999999.99],
  [999999999, 999999999],
];
const RENTS = ["monthlyRent", "dailyRent", "weeklyRent", "biAnnualRent", "annualRent"] as const;
const UNIT_MONEY = [...RENTS, "serviceChargeOverride"] as const;

const errorsOf = (r: { success: boolean; error?: { flatten: () => { fieldErrors: Record<string, string[] | undefined> } } }) =>
  r.success ? null : r.error!.flatten().fieldErrors;
const issuesOf = (r: { success: boolean; error?: { issues: Array<{ path: PropertyKey[]; message: string }> } }) =>
  r.success ? null : r.error!.issues.map((i) => [i.path.join("."), i.message]);
const building = (defaultMonthlyRent: unknown) => ({ name: "Hodan Towers", floors: 2, autoGenerate: { enabled: true, unitsPerFloor: [1, 1], defaultMonthlyRent } });

describe("#168 item 2: the strict money rule's upper bound and -0", () => {
  it("the bound is named once, with the domains stating the same number and words", () => {
    expect(STRICT_MONEY_MAX).toBe(999999999.99);
    expect([UNIT_TYPE_RATE_MAX, UNIT_MONEY_MAX, AUTO_GENERATE_RENT_MAX]).toEqual([STRICT_MONEY_MAX, STRICT_MONEY_MAX, STRICT_MONEY_MAX]);
    expect([UNIT_TYPE_RATE_TOO_LARGE, UNIT_MONEY_TOO_LARGE, AUTO_GENERATE_RENT_TOO_LARGE]).toEqual([STRICT_MONEY_TOO_LARGE, STRICT_MONEY_TOO_LARGE, STRICT_MONEY_TOO_LARGE]);
  });

  it.each(TOO_LARGE)("unit type rate %s is refused 400 on create, on a batch item, and on update", (_l, v) => {
    expect(errorsOf(unitTypeCreateSchema.safeParse({ name: "T", serviceChargeRate: v }))).toEqual({ serviceChargeRate: [STRICT_MONEY_TOO_LARGE] });
    expect(errorsOf(unitTypeBulkCreateSchema.safeParse({ items: [{ name: "Fine" }, { name: "T", serviceChargeRate: v }] }))).toEqual({ items: [STRICT_MONEY_TOO_LARGE] });
    expect(errorsOf(unitTypeUpdateSchema.safeParse({ serviceChargeRate: v }))).toEqual({ serviceChargeRate: [STRICT_MONEY_TOO_LARGE] });
  });

  it.each(TOO_LARGE)("a Unit's money key %s is refused 400 on create, a batch's defaults and a row, and update", (_l, v) => {
    for (const key of UNIT_MONEY) {
      expect(errorsOf(unitCreateSchema.safeParse({ unitNumber: "1", floorNumber: 1, [key]: v })), key).toEqual({ [key]: [STRICT_MONEY_TOO_LARGE] });
      expect(issuesOf(bulkUnitCreateSchema.safeParse({ defaults: { floorNumber: 1, [key]: v }, units: [{ unitNumber: "1" }] })), key).toEqual([[`defaults.${key}`, STRICT_MONEY_TOO_LARGE]]);
      expect(issuesOf(bulkUnitCreateSchema.safeParse({ defaults: { floorNumber: 1 }, units: [{ unitNumber: "1", [key]: v }] })), key).toEqual([[`units.0.${key}`, STRICT_MONEY_TOO_LARGE]]);
      expect(errorsOf(unitUpdateSchema.safeParse({ [key]: v })), key).toEqual({ [key]: [STRICT_MONEY_TOO_LARGE] });
    }
  });

  it.each(TOO_LARGE)("POST /buildings' default rent %s is refused 400", (_l, v) => {
    expect(issuesOf(buildingCreateSchema.safeParse(building(v)))).toEqual([["autoGenerate.defaultMonthlyRent", STRICT_MONEY_TOO_LARGE]]);
  });

  it.each(AT_THE_BOUND)("%j (at or under the bound) is still accepted as %j everywhere", (v, want) => {
    const t = unitTypeCreateSchema.safeParse({ name: "T", serviceChargeRate: v });
    expect(t.success && t.data.serviceChargeRate).toBe(want);
    for (const key of UNIT_MONEY) {
      const u = unitUpdateSchema.safeParse({ [key]: v });
      expect(u.success && (u.data as Record<string, unknown>)[key], key).toBe(want);
    }
    const b = buildingCreateSchema.safeParse(building(v));
    expect(b.success && b.data.autoGenerate?.defaultMonthlyRent).toBe(want);
  });

  it("1e21 and a numeral string that is not plain decimal keep their earlier refusal (two decimals), not the bound's", () => {
    expect(errorsOf(unitTypeCreateSchema.safeParse({ name: "T", serviceChargeRate: "1e2" }))).toEqual({ serviceChargeRate: [STRICT_RATE_MESSAGE] });
    expect(errorsOf(unitTypeCreateSchema.safeParse({ name: "T", serviceChargeRate: 12.345 }))).toEqual({ serviceChargeRate: [STRICT_RATE_MESSAGE] });
  });

  it("a JSON -0 is written as 0 on every field of the rule; a string \"-0\" is still refused (not a plain decimal)", () => {
    const pos0 = (v: unknown) => Object.is(v, 0);
    const t = unitTypeCreateSchema.parse({ name: "T", serviceChargeRate: -0 });
    expect(pos0(t.serviceChargeRate)).toBe(true);
    expect(pos0(unitTypeUpdateSchema.parse({ serviceChargeRate: -0 }).serviceChargeRate)).toBe(true);
    expect(pos0(unitTypeBulkCreateSchema.parse({ items: [{ name: "T", serviceChargeRate: -0 }] }).items[0].serviceChargeRate)).toBe(true);
    for (const key of UNIT_MONEY) {
      expect(pos0((unitCreateSchema.parse({ unitNumber: "1", floorNumber: 1, [key]: -0 }) as Record<string, unknown>)[key]), key).toBe(true);
      expect(pos0((unitUpdateSchema.parse({ [key]: -0 }) as Record<string, unknown>)[key]), key).toBe(true);
      const bulk = bulkUnitCreateSchema.parse({ defaults: { floorNumber: 1, [key]: -0 }, units: [{ unitNumber: "1", [key]: -0 }] });
      expect(pos0((bulk.defaults as Record<string, unknown>)[key]), key).toBe(true);
      expect(pos0((bulk.units![0] as Record<string, unknown>)[key]), key).toBe(true);
    }
    expect(pos0(buildingCreateSchema.parse(building(-0)).autoGenerate?.defaultMonthlyRent)).toBe(true);
    expect(errorsOf(unitTypeCreateSchema.safeParse({ name: "T", serviceChargeRate: "-0" }))).toEqual({ serviceChargeRate: [STRICT_RATE_MESSAGE] });
  });
});

describe("#168 item 2: the domains refuse above the bound too (a caller with no route), and the unit type's rate writes -0 as 0", () => {
  it("the unit type's rate", () => {
    expect(() => serviceChargeRate(1e306)).toThrow(UNIT_TYPE_RATE_TOO_LARGE);
    expect(() => serviceChargeRate(1000000000)).toThrow(UNIT_TYPE_RATE_TOO_LARGE);
    expect(serviceChargeRate(999999999.99)).toBe(999999999.99);
    expect(Object.is(serviceChargeRate(-0), 0)).toBe(true);
  });
  it("a Unit's money keys", () => {
    for (const key of UNIT_MONEY) {
      expect(unitMoneyNotInCents({ [key]: 1e306 }), key).toEqual({ [key]: [UNIT_MONEY_TOO_LARGE] });
      expect(unitMoneyNotInCents({ [key]: 1000000000 }, "units.0."), key).toEqual({ [`units.0.${key}`]: [UNIT_MONEY_TOO_LARGE] });
      expect(unitMoneyNotInCents({ [key]: 999999999.99 }), key).toEqual({});
    }
  });
  it("POST /buildings' default rent", () => {
    const body = (defaultMonthlyRent: number) => ({ name: "H", floors: 2, autoGenerate: { enabled: true, unitsPerFloor: [1, 1], defaultMonthlyRent } });
    expect(autoGenerationCheck(body(1e306) as never)).toEqual({ refusal: AUTO_GENERATE_RENT_TOO_LARGE });
    expect(autoGenerationCheck(body(999999999.99) as never)).toEqual({ unitCount: 2 });
  });
});
