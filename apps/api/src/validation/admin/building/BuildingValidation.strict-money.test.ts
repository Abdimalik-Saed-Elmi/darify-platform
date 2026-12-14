import { describe, expect, it } from "vitest";
import { bulkUnitCreateSchema, buildingCreateSchema, unitCreateSchema, unitUpdateSchema } from "./BuildingValidation";
import { STRICT_RATE_MESSAGE, optionalNonNegRate, strictServiceChargeRate } from "@/validation/admin/unit-type/UnitTypeValidation";
import { ownerUnitServiceChargeSchema } from "@/validation/admin/owner/OwnerFinanceValidation";

/**
 * #155 (the owner's unit-type rulings of 7 Dec extended to the Unit, on the recommendation in #155; RUN.md backlog
 * row 15): a Unit's five rents and its Management Charge override are null, or a finite number from 0 with at most
 * two decimals; anything else is 400 - on create, on a batch's defaults and each of its rows, and on update. So is
 * POST /buildings' autoGenerate.defaultMonthlyRent, the rent every generated Unit starts with (#156 stored it
 * unrounded).
 *
 * Built AROUND the loose schemas (strictMoneyAround), never by editing them: what the loose schema refused it still
 * refuses in its own words, and "" keeps the meaning it had ("" clears the override to null; on a rent the loose
 * z.coerce.number() read "" as 0, and still does). The owner service-charge route still on Express keeps the loose
 * override (its own port moves it).
 */
const RENTS = ["monthlyRent", "dailyRent", "weeklyRent", "biAnnualRent", "annualRent"] as const;
const MONEY = [...RENTS, "serviceChargeOverride"] as const;
const RULED_REFUSED: Array<[string, unknown]> = [
  ["true", true],
  ["false", false],
  ["[5]", [5]],
  ["[]", []],
  ['"0x10"', "0x10"],
  ['"450.555"', "450.555"],
  ["12.345", 12.345],
  ["0.1 + 0.2", 0.1 + 0.2],
  ['"1e2"', "1e2"],
  ["123456789.125", 123456789.125],
];
const ACCEPTED: Array<[unknown, number]> = [
  [0, 0],
  ["0", 0],
  [12.5, 12.5],
  ["7.5", 7.5],
  [" 12.34 ", 12.34],
  [0.29, 0.29],
  [123456789.12, 123456789.12],
];

const errorsOf = (r: { success: boolean; error?: { flatten: () => { fieldErrors: Record<string, string[] | undefined> } } }) =>
  r.success ? null : r.error!.flatten().fieldErrors;
const issuesOf = (r: { success: boolean; error?: { issues: Array<{ path: PropertyKey[]; message: string }> } }) =>
  r.success ? null : r.error!.issues.map((i) => [i.path.join("."), i.message]);

describe("#155: a Unit's rents and override are amounts in cents", () => {
  it.each(RULED_REFUSED)("%s is refused with 400's words for every money key: create, a batch's defaults and a row, update", (_label, v) => {
    for (const key of MONEY) {
      expect(errorsOf(unitCreateSchema.safeParse({ unitNumber: "N1", floorNumber: 1, [key]: v })), key).toEqual({ [key]: [STRICT_RATE_MESSAGE] });
      expect(errorsOf(unitUpdateSchema.safeParse({ [key]: v })), key).toEqual({ [key]: [STRICT_RATE_MESSAGE] });
      expect(issuesOf(bulkUnitCreateSchema.safeParse({ defaults: { floorNumber: 1, [key]: v }, units: [{ unitNumber: "K1" }] })), key).toEqual([[`defaults.${key}`, STRICT_RATE_MESSAGE]]);
      expect(issuesOf(bulkUnitCreateSchema.safeParse({ units: [{ unitNumber: "K1", floorNumber: 1 }, { unitNumber: "K2", floorNumber: 1, [key]: v }] })), key).toEqual([[`units.1.${key}`, STRICT_RATE_MESSAGE]]);
    }
  });

  it.each(ACCEPTED)("%j is accepted as %j for every money key, as given", (v, want) => {
    for (const key of MONEY) {
      const c = unitCreateSchema.safeParse({ unitNumber: "N1", floorNumber: 1, [key]: v });
      expect(c.success && (c.data as Record<string, unknown>)[key], key).toBe(want);
      const u = unitUpdateSchema.safeParse({ [key]: v });
      expect(u.success && (u.data as Record<string, unknown>)[key], key).toBe(want);
    }
  });

  it("null and absent keep the meanings they had; the override's \"\" still clears it (a rent's \"\" is #170's, below)", () => {
    for (const key of RENTS) {
      expect(unitUpdateSchema.parse({ [key]: null })).toEqual({ [key]: null });
    }
    expect(unitUpdateSchema.parse({ serviceChargeOverride: "" })).toEqual({ serviceChargeOverride: null });
    expect(unitUpdateSchema.parse({ serviceChargeOverride: null })).toEqual({ serviceChargeOverride: null });
    expect(Object.keys(unitCreateSchema.parse({ unitNumber: "N1", floorNumber: 1 }))).not.toContain("monthlyRent");
  });

  it("what the loose schemas refused is refused in the SAME words (those answers do not move)", () => {
    for (const v of [-1, -0.01, "-1", { n: 1 }, "abc", Number.NaN]) {
      for (const key of MONEY) {
        const strict = issuesOf(unitUpdateSchema.safeParse({ [key]: v }));
        expect(strict, `${key} ${String(v)}`).not.toBeNull();
        expect(strict!.map(([, m]) => m), `${key} ${String(v)}`).not.toContain(STRICT_RATE_MESSAGE);
      }
    }
    expect(errorsOf(unitUpdateSchema.safeParse({ monthlyRent: -1 }))).toEqual({ monthlyRent: ["Too small: expected number to be >=0"] });
    expect(errorsOf(unitUpdateSchema.safeParse({ serviceChargeOverride: -1 }))).toEqual({ serviceChargeOverride: ["Must be 0 or more"] });
  });

  it("the override IS the unit type's strict rate; the owner route still on Express keeps the loose one", () => {
    expect(unitCreateSchema.shape.serviceChargeOverride).toBe(strictServiceChargeRate);
    expect(ownerUnitServiceChargeSchema.shape.serviceChargeOverride).toBe(optionalNonNegRate);
  });
});

describe("#155: POST /buildings' default rent for generated Units is an amount in cents", () => {
  const body = (defaultMonthlyRent: unknown) => ({ name: "Hodan Towers", floors: 2, autoGenerate: { enabled: true, unitsPerFloor: [1, 1], defaultMonthlyRent } });
  it.each(RULED_REFUSED)("%s is refused with 400's words", (_label, v) => {
    expect(issuesOf(buildingCreateSchema.safeParse(body(v)))).toEqual([["autoGenerate.defaultMonthlyRent", STRICT_RATE_MESSAGE]]);
  });
  it.each(ACCEPTED)("%j is accepted as %j", (v, want) => {
    const r = buildingCreateSchema.safeParse(body(v));
    expect(r.success && r.data.autoGenerate?.defaultMonthlyRent).toBe(want);
  });
  it("a negative is refused in the loose schema's own words, absent stays absent (null and \"\" are #170's, below)", () => {
    expect(issuesOf(buildingCreateSchema.safeParse(body(-1)))).toEqual([["autoGenerate.defaultMonthlyRent", "A default rent cannot be negative"]]);
    const absent = buildingCreateSchema.parse({ name: "x", autoGenerate: { enabled: true } });
    expect(absent.autoGenerate).not.toHaveProperty("defaultMonthlyRent");
  });
});

/**
 * #170 (owner ruling 13 Dec 2026, on the recommendation in the #155 grilling; CONTEXT.md **Rent**): a CLEARED Rent is
 * stored as null - that period is not offered. Only an explicit 0 means free. Before #170 the loose
 * z.coerce.number() read "" as 0, so clearing a Rent made the period free. Now "" is null on every door that writes a
 * Unit's Rent: create, a batch's defaults and each of its rows, and update; and POST /buildings' default rent for its
 * generated Units, where null and "" both mean "no rent" (that schema is not nullable: the loose schema read null as 0
 * too). An explicit 0, as a number or as "0", is still 0. Existing zeros are not touched (#170's cutover).
 */
describe("#170: a cleared Rent is null (not offered); only an explicit 0 is free", () => {
  it.each(RENTS)("%s: \"\" is null on update, and on create, a batch's defaults and a row it writes no rent", (key) => {
    expect(unitUpdateSchema.parse({ [key]: "" })).toEqual({ [key]: null });
    expect((unitCreateSchema.parse({ unitNumber: "N1", floorNumber: 1, [key]: "" }) as Record<string, unknown>)[key]).toBeNull();
    const bulk = bulkUnitCreateSchema.parse({ defaults: { floorNumber: 1, [key]: "" }, units: [{ unitNumber: "K1", [key]: "" }] }) as { defaults: Record<string, unknown>; units: Array<Record<string, unknown>> };
    expect(bulk.defaults[key], `defaults.${key}`).toBeNull();
    expect(bulk.units[0][key], `units.0.${key}`).toBeNull();
  });

  it.each(RENTS)("%s: an explicit 0, as a number or as \"0\", is still 0 (free) on every door", (key) => {
    for (const zero of [0, "0"]) {
      expect(unitUpdateSchema.parse({ [key]: zero })).toEqual({ [key]: 0 });
      expect((unitCreateSchema.parse({ unitNumber: "N1", floorNumber: 1, [key]: zero }) as Record<string, unknown>)[key]).toBe(0);
      const bulk = bulkUnitCreateSchema.parse({ defaults: { floorNumber: 1, [key]: zero }, units: [{ unitNumber: "K1", [key]: zero }] }) as { defaults: Record<string, unknown>; units: Array<Record<string, unknown>> };
      expect(bulk.defaults[key]).toBe(0);
      expect(bulk.units[0][key]).toBe(0);
    }
  });

  it("POST /buildings: a default rent of \"\" or null generates Units with no rent; 0 and \"0\" are still a free rent", () => {
    const body = (defaultMonthlyRent: unknown) => ({ name: "Hodan Towers", floors: 2, autoGenerate: { enabled: true, unitsPerFloor: [1, 1], defaultMonthlyRent } });
    expect(buildingCreateSchema.parse(body("")).autoGenerate?.defaultMonthlyRent).toBeUndefined();
    expect(buildingCreateSchema.parse(body(null)).autoGenerate?.defaultMonthlyRent).toBeUndefined();
    expect(buildingCreateSchema.parse(body(0)).autoGenerate?.defaultMonthlyRent).toBe(0);
    expect(buildingCreateSchema.parse(body("0")).autoGenerate?.defaultMonthlyRent).toBe(0);
  });
});
