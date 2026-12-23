import { describe, expect, it } from "vitest";
import { activePeriod, assertMayAttach, assertMayDetach, BUILDING_ROLE_KINDS, BuildingRoleRuleError, isActiveAt, toUtcDayKey } from "./building-roles";
import * as unitRoles from "./unit-roles";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const p = (id: string, from: string, to: string | null) => ({ id, effectiveFrom: d(from), effectiveTo: to ? d(to) : null });
const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return e instanceof BuildingRoleRuleError ? e.code : (e as Error).name;
  }
  return "OK";
};

describe("building attachment periods (Brief 16 item 4)", () => {
  it("are the Unit role periods: the same half-open functions, not a second copy", () => {
    expect(isActiveAt).toBe(unitRoles.isActiveAt);
    expect(activePeriod).toBe(unitRoles.activePeriod);
    expect(isActiveAt(p("a", "2026-01-01", "2026-03-01"), d("2026-02-28"))).toBe(true);
    expect(isActiveAt(p("a", "2026-01-01", "2026-03-01"), d("2026-03-01"))).toBe(false);
    expect(activePeriod([p("a", "2025-01-01", "2026-01-01"), p("b", "2026-01-01", null)], d("2026-01-01"))?.id).toBe("b");
  });

  it("attach: refused while open, refused inside or before a closed period, allowed on or after its end", () => {
    expect(code(() => assertMayAttach("SALES_BUILDING_ATTACHMENT", [], d("2026-01-01")))).toBe("OK");
    expect(code(() => assertMayAttach("SALES_BUILDING_ATTACHMENT", [p("a", "2026-01-01", null)], d("2027-01-01")))).toBe("ALREADY_ATTACHED");
    const closed = [p("a", "2026-01-01", "2026-06-01")];
    expect(code(() => assertMayAttach("PM_BUILDING_ATTACHMENT", closed, d("2026-03-01")))).toBe("ATTACH_INSIDE_PAST_PERIOD");
    expect(code(() => assertMayAttach("PM_BUILDING_ATTACHMENT", closed, d("2025-03-01")))).toBe("ATTACH_INSIDE_PAST_PERIOD");
    expect(code(() => assertMayAttach("PM_BUILDING_ATTACHMENT", closed, d("2026-06-01")))).toBe("OK");
  });

  it("detach: closes the open period; refused with none, when already closed, or before it began", () => {
    expect(assertMayDetach("ASSOC_BUILDING_ATTACHMENT", [p("x", "2025-01-01", "2025-02-01"), p("a", "2026-01-01", null)], d("2026-05-01")).id).toBe("a");
    expect(code(() => assertMayDetach("ASSOC_BUILDING_ATTACHMENT", [], d("2026-01-01")))).toBe("NOT_ATTACHED");
    expect(code(() => assertMayDetach("ASSOC_BUILDING_ATTACHMENT", [p("a", "2026-01-01", "2026-02-01")], d("2026-03-01")))).toBe("ALREADY_DETACHED");
    expect(code(() => assertMayDetach("ASSOC_BUILDING_ATTACHMENT", [p("a", "2026-01-01", null)], d("2025-12-31")))).toBe("DETACH_BEFORE_ATTACH");
    // The same day is allowed: a period may begin and end on one date (it then covers no day).
    expect(assertMayDetach("ASSOC_BUILDING_ATTACHMENT", [p("a", "2026-01-01", null)], d("2026-01-01")).id).toBe("a");
  });

  it("refuses with the Unit role rules' own codes, in the business's name", () => {
    const unitCodes = ["ALREADY_ATTACHED", "NOT_ATTACHED", "ALREADY_DETACHED", "DETACH_BEFORE_ATTACH", "ATTACH_INSIDE_PAST_PERIOD"];
    const seen = [
      code(() => assertMayAttach("PM_BUILDING_ATTACHMENT", [p("a", "2026-01-01", null)], d("2026-02-01"))),
      code(() => assertMayDetach("PM_BUILDING_ATTACHMENT", [], d("2026-02-01"))),
      code(() => assertMayDetach("PM_BUILDING_ATTACHMENT", [p("a", "2026-01-01", "2026-02-01")], d("2026-02-01"))),
      code(() => assertMayDetach("PM_BUILDING_ATTACHMENT", [p("a", "2026-01-01", null)], d("2025-01-01"))),
      code(() => assertMayAttach("PM_BUILDING_ATTACHMENT", [p("a", "2026-01-01", "2026-02-01")], d("2026-01-15"))),
    ];
    expect(seen).toEqual(unitCodes);
    try {
      assertMayAttach("ASSOC_BUILDING_ATTACHMENT", [p("a", "2026-01-01", null)], d("2026-02-01"));
    } catch (e) {
      expect((e as Error).message).toBe("This building is already in Association Management. End that period first.");
    }
  });

  it("names one Module per kind, and none is core", () => {
    expect(Object.fromEntries(Object.entries(BUILDING_ROLE_KINDS).map(([k, v]) => [k, v.module]))).toEqual({
      PM_BUILDING_ATTACHMENT: "pm",
      SALES_BUILDING_ATTACHMENT: "sales",
      ASSOC_BUILDING_ATTACHMENT: "assoc",
    });
  });

  it("keeps the Unit role kinds as they were: a building attachment is not a Unit Event source", () => {
    expect(Object.keys(unitRoles.UNIT_ROLE_KINDS)).toEqual(["PM_RENTAL_UNIT", "SALES_INVENTORY_ITEM", "ASSOC_UNIT"]);
  });

  it("takes the UTC day of a date", () => {
    expect(toUtcDayKey(new Date("2026-03-04T17:45:12.345Z")).toISOString()).toBe("2026-03-04T00:00:00.000Z");
    expect(toUtcDayKey(d("2026-03-04")).toISOString()).toBe("2026-03-04T00:00:00.000Z");
  });
});
