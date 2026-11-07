import { describe, expect, it } from "vitest";
import { activePeriod, assertMayAttach, assertMayDetach, isActiveAt, UNIT_ROLE_KINDS, UnitRoleRuleError } from "./unit-roles";
import { foldEvents, viewFromFold } from "./unit-history-rules";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const p = (id: string, from: string, to: string | null) => ({ id, effectiveFrom: d(from), effectiveTo: to ? d(to) : null });
const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as UnitRoleRuleError).code;
  }
  return "OK";
};

describe("unit role periods (brief 8 F)", () => {
  it("are half-open: a role detached on D is not active on D", () => {
    expect(isActiveAt(p("a", "2026-01-01", "2026-03-01"), d("2026-02-28"))).toBe(true);
    expect(isActiveAt(p("a", "2026-01-01", "2026-03-01"), d("2026-03-01"))).toBe(false);
    expect(isActiveAt(p("a", "2026-01-01", null), d("2030-01-01"))).toBe(true);
    expect(isActiveAt(p("a", "2026-01-01", null), d("2025-12-31"))).toBe(false);
    expect(activePeriod([p("a", "2025-01-01", "2026-01-01"), p("b", "2026-01-01", null)], d("2026-01-01"))?.id).toBe("b");
  });

  it("attach: refused while open, refused inside or before a closed period, allowed on or after its end", () => {
    expect(code(() => assertMayAttach("SALES_INVENTORY_ITEM", [], d("2026-01-01")))).toBe("OK");
    expect(code(() => assertMayAttach("SALES_INVENTORY_ITEM", [p("a", "2026-01-01", null)], d("2027-01-01")))).toBe("ALREADY_ATTACHED");
    const closed = [p("a", "2026-01-01", "2026-06-01")];
    expect(code(() => assertMayAttach("PM_RENTAL_UNIT", closed, d("2026-03-01")))).toBe("ATTACH_INSIDE_PAST_PERIOD");
    expect(code(() => assertMayAttach("PM_RENTAL_UNIT", closed, d("2025-03-01")))).toBe("ATTACH_INSIDE_PAST_PERIOD");
    expect(code(() => assertMayAttach("PM_RENTAL_UNIT", closed, d("2026-06-01")))).toBe("OK");
  });

  it("detach: closes the open period; refused with none, when already closed, or before it began", () => {
    expect(assertMayDetach("SALES_INVENTORY_ITEM", [p("x", "2025-01-01", "2025-02-01"), p("a", "2026-01-01", null)], d("2026-05-01")).id).toBe("a");
    expect(code(() => assertMayDetach("SALES_INVENTORY_ITEM", [], d("2026-01-01")))).toBe("NOT_ATTACHED");
    expect(code(() => assertMayDetach("SALES_INVENTORY_ITEM", [p("a", "2026-01-01", "2026-02-01")], d("2026-03-01")))).toBe("ALREADY_DETACHED");
    expect(code(() => assertMayDetach("SALES_INVENTORY_ITEM", [p("a", "2026-01-01", null)], d("2025-12-31")))).toBe("DETACH_BEFORE_ATTACH");
  });

  it("names one Module per role kind, and none is core", () => {
    expect(Object.fromEntries(Object.entries(UNIT_ROLE_KINDS).map(([k, v]) => [k, v.module]))).toEqual({ PM_RENTAL_UNIT: "pm", SALES_INVENTORY_ITEM: "sales", ASSOC_UNIT: "assoc" });
  });

  it("role events never enter the Ownership/Lease fold (the step 7 rebuild is unchanged by them)", () => {
    const lease = { sourceKind: "LEASE" as const, sourceRef: "L1", sourceDeleted: false, facts: { type: "LEASED" as const, state: { tenantIds: ["t"], startDate: "2026-01-01T00:00:00.000Z", endDate: null, terminatedAt: null } } };
    const role = { sourceKind: "SALES_INVENTORY_ITEM", sourceRef: "R1", sourceDeleted: false, facts: { type: "ROLE_ATTACHED", role: "SALES_INVENTORY_ITEM" } } as unknown as typeof lease;
    expect(viewFromFold(foldEvents([lease, role]))).toEqual(viewFromFold(foldEvents([lease])));
  });
});
