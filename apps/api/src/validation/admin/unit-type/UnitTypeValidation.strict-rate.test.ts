import { describe, expect, it } from "vitest";
import {
  STRICT_RATE_MESSAGE,
  optionalNonNegRate,
  strictServiceChargeRate,
  unitTypeBulkCreateSchema,
  unitTypeCreateSchema,
  unitTypeUpdateSchema,
} from "./UnitTypeValidation";
import { unitCreateSchema } from "@/validation/admin/building/BuildingValidation";
import { ownerUnitServiceChargeSchema } from "@/validation/admin/owner/OwnerFinanceValidation";

/**
 * #146 item 2 (ruled 7 Dec; RUN.md backlog row 15): a unit type's Management Charge rate is null, or a finite number
 * from 0 with at most two decimals; anything else is 400 - on create, on each item of a batch, and on update.
 *
 * And the rule is a NEW schema: `optionalNonNegRate` is shared with the unit schemas (BuildingValidation.ts) and the
 * owner service-charge route still on Express (OwnerFinanceValidation.ts). The unit schemas took the strict rule in
 * their own slice (#155, BuildingValidation.strict-money.test.ts); the owner route keeps its loose coercion until it
 * is ported. Its recordings replay unchanged; this pins the schemas themselves.
 */
const RULED_REFUSED: Array<[string, unknown]> = [
  ["true", true],
  ["false", false],
  ["[5]", [5]],
  ["[]", []],
  ['"0x10"', "0x10"],
  ['"12.345"', "12.345"],
  ["12.345", 12.345],
  ["0.1 + 0.2", 0.1 + 0.2],
  ['"1e2"', "1e2"],
  ['"   "', "   "],
  ["123456789.125", 123456789.125],
];
const ACCEPTED: Array<[unknown, number | null]> = [
  [null, null],
  ["", null],
  [0, 0],
  ["0", 0],
  [12.5, 12.5],
  ["7.5", 7.5],
  [" 12.34 ", 12.34],
  [0.29, 0.29],
  [123456789.12, 123456789.12],
];

const fieldErrors = (r: { success: boolean; error?: { flatten: () => { fieldErrors: Record<string, string[] | undefined> } } }) =>
  r.success ? null : r.error!.flatten().fieldErrors;

describe("#146 item 2: the strict Management Charge rate of a unit type", () => {
  it.each(RULED_REFUSED)("%s is refused with 400's words on create, on a batch item, and on update", (_label, v) => {
    expect(fieldErrors(unitTypeCreateSchema.safeParse({ name: "T", serviceChargeRate: v }))).toEqual({ serviceChargeRate: [STRICT_RATE_MESSAGE] });
    expect(fieldErrors(unitTypeBulkCreateSchema.safeParse({ items: [{ name: "Fine" }, { name: "T", serviceChargeRate: v }] }))).toEqual({ items: [STRICT_RATE_MESSAGE] });
    expect(fieldErrors(unitTypeUpdateSchema.safeParse({ serviceChargeRate: v }))).toEqual({ serviceChargeRate: [STRICT_RATE_MESSAGE] });
  });

  it.each(ACCEPTED)("%j is accepted as %j: 0 and null keep their two meanings, \"\" still clears, a form body's string still parses", (v, want) => {
    const c = unitTypeCreateSchema.safeParse({ name: "T", serviceChargeRate: v });
    expect(c.success && c.data.serviceChargeRate).toBe(want);
    const u = unitTypeUpdateSchema.safeParse({ serviceChargeRate: v });
    expect(u.success && u.data.serviceChargeRate).toBe(want);
  });

  it("what the loose schema refused, the strict one refuses in the SAME words (those answers do not move)", () => {
    for (const v of [-1, -0.01, "-1", { n: 1 }, "1e400", Infinity, Number.NaN, "abc"]) {
      const loose = optionalNonNegRate.safeParse(v);
      const strict = strictServiceChargeRate.safeParse(v);
      expect(loose.success, String(v)).toBe(false);
      expect(strict.success, String(v)).toBe(false);
      expect(strict.error!.issues.map((i) => i.message), String(v)).toEqual(loose.error!.issues.map((i) => i.message));
    }
  });

  it("an absent rate stays absent (an update of the name alone writes no rate)", () => {
    expect(unitTypeUpdateSchema.parse({ name: "x" })).toEqual({ name: "x" });
    expect(Object.keys(unitTypeCreateSchema.parse({ name: "x" }))).toEqual(["name"]);
  });

  it("the SHARED loose schema is unchanged; the owner route still on Express keeps it, and the Unit's own routes (#155) now use the strict one", () => {
    expect(optionalNonNegRate.parse(true)).toBe(1);
    expect(optionalNonNegRate.parse("12.345")).toBe(12.345);
    expect(unitCreateSchema.shape.serviceChargeOverride).toBe(strictServiceChargeRate);
    expect(ownerUnitServiceChargeSchema.shape.serviceChargeOverride).toBe(optionalNonNegRate);
    expect(unitTypeCreateSchema.shape.serviceChargeRate).toBe(strictServiceChargeRate);
    expect(unitTypeUpdateSchema.shape.serviceChargeRate).toBe(strictServiceChargeRate);
  });
});
