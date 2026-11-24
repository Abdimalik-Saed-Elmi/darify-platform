import { describe, expect, it } from "vitest";
import {
  buildOwnerRows,
  isGroupedByBuilding,
  NO_BUILDING,
  ownerBuildings,
  registerBuildingIds,
} from "@/lib/association-owner-rows";
import type { AssociationDetail } from "@/app/dashboard/admin/associations/_components/types";

/**
 * THE ASSOCIATION'S OWNER REGISTER, GROUPED BY BUILDING (item §10.5).
 *
 * The owner, 23 November 2026: "the association list grouped by building - one change to a list
 * component. No new route, no new screen - the structure is already in the data."
 *
 * The register used to list "Unit 5, Unit 12" with no building on the row. In a two-building
 * association two units can carry the SAME number - the case ADR-050 had to add an id tie-break for -
 * so "Unit 5" named no particular unit. That is the case pinned first below, because it is the one
 * that made this worth doing rather than a re-sort.
 *
 * The register's order is DISPLAY ONLY and computes no money: ADR-050's largest-remainder tie-break
 * is the API's, is unchanged, and is deliberately not this order.
 */

const NAMES: Record<string, string> = { b1: "Dayax Tower", b2: "Waberi Court" };
const nameOf = (id: string) => NAMES[id] ?? "Building";

function assoc(
  units: Array<{
    unitId: string;
    unitNumber: string | null;
    buildingId: string | null;
    owners: Array<{ personId?: string; ownershipId: string; name?: string | null; since?: string }>;
  }>,
): AssociationDetail {
  return {
    units: units.map((u) => ({
      unitId: u.unitId,
      unitNumber: u.unitNumber,
      buildingId: u.buildingId,
      quotaBasisPoints: 1000,
      owners: u.owners.map((o) => ({
        personId: o.personId,
        ownershipId: o.ownershipId,
        name: o.name ?? null,
        since: o.since ?? "2026-01-01T00:00:00.000Z",
        ownerShare: 10_000,
      })),
    })),
  } as unknown as AssociationDetail;
}

describe("the register names the building, because a unit number does not", () => {
  it("TWO UNITS SHARE THE NUMBER 5 IN DIFFERENT BUILDINGS: each keeps its own building", () => {
    const rows = buildOwnerRows(
      assoc([
        { unitId: "u1", unitNumber: "5", buildingId: "b1", owners: [{ personId: "p1", ownershipId: "o1", name: "Asha" }] },
        { unitId: "u2", unitNumber: "5", buildingId: "b2", owners: [{ personId: "p1", ownershipId: "o2", name: "Asha" }] },
      ]),
      nameOf,
    );
    expect(rows).toHaveLength(1);
    // Before this change the row carried only [{unitNumber: "5"}, {unitNumber: "5"}] - two identical
    // labels for two different units, and nothing on the row to tell them apart.
    expect(rows[0].units.map((u) => [u.unitId, u.buildingId])).toEqual([
      ["u1", "b1"],
      ["u2", "b2"],
    ]);
    expect(ownerBuildings(rows[0], nameOf)).toEqual(["Dayax Tower", "Waberi Court"]);
  });
});

describe("grouped by building, and only when there is a building", () => {
  it("owners sort by their building first, then by name", () => {
    // By name alone this is Asha, Cabdi, Zahra. Grouped, Waberi's Asha goes last.
    const rows = buildOwnerRows(
      assoc([
        { unitId: "u1", unitNumber: "1", buildingId: "b2", owners: [{ personId: "p1", ownershipId: "o1", name: "Asha" }] },
        { unitId: "u2", unitNumber: "2", buildingId: "b1", owners: [{ personId: "p2", ownershipId: "o2", name: "Zahra" }] },
        { unitId: "u3", unitNumber: "3", buildingId: "b1", owners: [{ personId: "p3", ownershipId: "o3", name: "Cabdi" }] },
      ]),
      nameOf,
    );
    expect(rows.map((r) => r.name)).toEqual(["Cabdi", "Zahra", "Asha"]);
  });

  it("an owner holding in two buildings appears ONCE, under the first, with both named", () => {
    const rows = buildOwnerRows(
      assoc([
        { unitId: "u1", unitNumber: "1", buildingId: "b2", owners: [{ personId: "p1", ownershipId: "o1", name: "Asha" }] },
        { unitId: "u2", unitNumber: "2", buildingId: "b1", owners: [{ personId: "p1", ownershipId: "o2", name: "Asha" }] },
      ]),
      nameOf,
    );
    // Splitting him per building would double his quota down the column and read as if he owned twice.
    expect(rows).toHaveLength(1);
    expect(ownerBuildings(rows[0], nameOf)).toEqual(["Dayax Tower", "Waberi Court"]);
  });

  it("a unit with no building sorts after every building, and says so", () => {
    const a = assoc([
      { unitId: "u1", unitNumber: "1", buildingId: null, owners: [{ personId: "p1", ownershipId: "o1", name: "Asha" }] },
      { unitId: "u2", unitNumber: "2", buildingId: "b1", owners: [{ personId: "p2", ownershipId: "o2", name: "Zahra" }] },
    ]);
    expect(isGroupedByBuilding(a)).toBe(true);
    const rows = buildOwnerRows(a, nameOf);
    expect(rows.map((r) => r.name)).toEqual(["Zahra", "Asha"]);
    expect(ownerBuildings(rows[1], nameOf)).toEqual([NO_BUILDING]);
  });

  it("AN ASSOCIATION OF PLOTS IS THE FLAT LIST IT ALWAYS WAS: name order, no scaffolding", () => {
    const a = assoc([
      { unitId: "u1", unitNumber: "1", buildingId: null, owners: [{ personId: "p1", ownershipId: "o1", name: "Zahra" }] },
      { unitId: "u2", unitNumber: "2", buildingId: null, owners: [{ personId: "p2", ownershipId: "o2", name: "Asha" }] },
    ]);
    expect(isGroupedByBuilding(a)).toBe(false);
    expect(registerBuildingIds(a)).toEqual([]);
    expect(buildOwnerRows(a, nameOf).map((r) => r.name)).toEqual(["Asha", "Zahra"]);
  });
});

describe("what the register already promised, still true", () => {
  it("an owner with no Person is keyed by ownership, so two of them never merge", () => {
    const rows = buildOwnerRows(
      assoc([
        { unitId: "u1", unitNumber: "1", buildingId: "b1", owners: [{ ownershipId: "o1", name: null }] },
        { unitId: "u2", unitNumber: "2", buildingId: "b1", owners: [{ ownershipId: "o2", name: null }] },
      ]),
      nameOf,
    );
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.name === "Unnamed owner")).toBe(true);
  });

  it("the owner's `since` is the EARLIEST of his ownerships, whatever order they arrive in", () => {
    const rows = buildOwnerRows(
      assoc([
        { unitId: "u1", unitNumber: "1", buildingId: "b1", owners: [{ personId: "p1", ownershipId: "o1", name: "Asha", since: "2026-06-01T00:00:00.000Z" }] },
        { unitId: "u2", unitNumber: "2", buildingId: "b1", owners: [{ personId: "p1", ownershipId: "o2", name: "Asha", since: "2024-02-01T00:00:00.000Z" }] },
      ]),
      nameOf,
    );
    expect(rows[0].since).toBe("2024-02-01T00:00:00.000Z");
  });

  it("registerBuildingIds de-duplicates, so the detail view's hook is not asked twice", () => {
    const a = assoc([
      { unitId: "u1", unitNumber: "1", buildingId: "b1", owners: [{ personId: "p1", ownershipId: "o1" }] },
      { unitId: "u2", unitNumber: "2", buildingId: "b1", owners: [{ personId: "p2", ownershipId: "o2" }] },
      { unitId: "u3", unitNumber: "3", buildingId: "b2", owners: [{ personId: "p3", ownershipId: "o3" }] },
    ]);
    expect(registerBuildingIds(a).sort()).toEqual(["b1", "b2"]);
  });

  it("a unit with no number sorts last within its building rather than throwing", () => {
    const rows = buildOwnerRows(
      assoc([
        { unitId: "u1", unitNumber: null, buildingId: "b1", owners: [{ personId: "p1", ownershipId: "o1", name: "Asha" }] },
        { unitId: "u2", unitNumber: "2", buildingId: "b1", owners: [{ personId: "p1", ownershipId: "o2", name: "Asha" }] },
      ]),
      nameOf,
    );
    expect(rows[0].units.map((u) => u.unitId)).toEqual(["u2", "u1"]);
  });
});
