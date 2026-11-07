import { describe, expect, it } from "vitest";
import { foldEvents, mismatches, neededTypes, rolesFromEvents, viewFromFold, viewFromRows, type FoldableEvent } from "./unit-history-rules";

/** As unit-history.service's toFoldable does for every stored event, role events included. */
const toFoldableForTest = (rows: ReturnType<typeof ev>[]): FoldableEvent[] =>
  rows.map((r) => ({ sourceKind: r.sourceKind, sourceRef: r.sourceRef, sourceDeleted: false, facts: r.summary.facts }) as unknown as FoldableEvent);

/**
 * Brief 8 section I: the Unit's Module role periods, read back from the role Unit Events that section
 * F's writer (recordUnitRoleChange) appends on every attach and detach.
 */
const ev = (type: "ROLE_ATTACHED" | "ROLE_DETACHED", kind: string, ref: string, from: string, to: string | null = null) => ({
  type,
  sourceKind: kind,
  sourceRef: ref,
  summary: { text: "", names: [], facts: { type, role: kind, effectiveFrom: `${from}T00:00:00.000Z`, effectiveTo: to ? `${to}T00:00:00.000Z` : null } },
});

describe("rolesFromEvents", () => {
  it("folds attach then detach into one closed period, and an attach alone into an open one", () => {
    const out = rolesFromEvents([
      ev("ROLE_ATTACHED", "PM_RENTAL_UNIT", "r1", "2024-06-01"),
      ev("ROLE_ATTACHED", "SALES_INVENTORY_ITEM", "i1", "2025-02-01"),
      ev("ROLE_DETACHED", "SALES_INVENTORY_ITEM", "i1", "2025-02-01", "2025-04-01"),
    ]);
    expect(out).toEqual([
      { roleKind: "PM_RENTAL_UNIT", module: "pm", ref: "r1", effectiveFrom: "2024-06-01T00:00:00.000Z", effectiveTo: null },
      { roleKind: "SALES_INVENTORY_ITEM", module: "sales", ref: "i1", effectiveFrom: "2025-02-01T00:00:00.000Z", effectiveTo: "2025-04-01T00:00:00.000Z" },
    ]);
  });
  it("keeps each row apart (a second listing is a new row), labels the Module from the kind, sorts by start", () => {
    const out = rolesFromEvents([
      ev("ROLE_ATTACHED", "ASSOC_UNIT", "a1", "2025-06-01"),
      ev("ROLE_ATTACHED", "SALES_INVENTORY_ITEM", "i2", "2025-05-01"),
      ev("ROLE_DETACHED", "SALES_INVENTORY_ITEM", "i2", "2025-05-01", "2025-06-01"),
      ev("ROLE_ATTACHED", "SALES_INVENTORY_ITEM", "i1", "2025-02-01"),
      ev("ROLE_DETACHED", "SALES_INVENTORY_ITEM", "i1", "2025-02-01", "2025-04-01"),
    ]);
    expect(out.map((r) => [r.module, r.ref, r.effectiveTo?.slice(0, 10) ?? null])).toEqual([
      ["sales", "i1", "2025-04-01"],
      ["sales", "i2", "2025-06-01"],
      ["assoc", "a1", null],
    ]);
  });
  it("ignores every other event type", () => {
    expect(rolesFromEvents([{ type: "OWNERSHIP_BEGAN", sourceKind: "OWNERSHIP", sourceRef: "o1", summary: { facts: { type: "OWNERSHIP_BEGAN" } } }])).toEqual([]);
  });
  it("role events leave the step 7 Ownership/Lease view, its rebuild check and its needed-type proof unchanged", () => {
    const own: FoldableEvent = {
      sourceKind: "OWNERSHIP",
      sourceRef: "o1",
      sourceDeleted: false,
      facts: { type: "OWNERSHIP_BEGAN", state: { ownerUserId: "u1", startDate: "2024-01-01T00:00:00.000Z", endDate: null, isActive: true } },
    };
    const roles = toFoldableForTest([ev("ROLE_ATTACHED", "SALES_INVENTORY_ITEM", "i1", "2025-02-01"), ev("ROLE_DETACHED", "SALES_INVENTORY_ITEM", "i1", "2025-02-01", "2025-04-01")]);
    const rows = viewFromRows([{ id: "o1", ownerId: "u1", startDate: new Date("2024-01-01T00:00:00.000Z"), endDate: null, isActive: true, isDeleted: false }], []);
    expect(viewFromFold(foldEvents([own, ...roles]))).toEqual(viewFromFold(foldEvents([own])));
    const units = [{ unitId: "U", rows, events: [own, ...roles] }];
    expect(mismatches(units)).toEqual([]);
    expect(Object.keys(neededTypes(units))).toEqual(["OWNERSHIP_BEGAN"]);
  });
});
