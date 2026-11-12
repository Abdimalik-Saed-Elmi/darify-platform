import { describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { assertBuilding, attachBuildingRole, detachBuildingRole, unitsOfBuilding } from "./building-role.service";
import type { RolePeriod } from "./building-roles";

const C = "c0000000000000000000000a";
const OTHER = "c000000000000000000000bb";
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** A Module's table, in memory: core is handed callbacks and never names a table. */
function memoryTable() {
  const rows: RolePeriod[] = [];
  return {
    rows,
    periods: async (): Promise<RolePeriod[]> => rows.map((r) => ({ ...r })),
    create: async (effectiveFrom: Date): Promise<RolePeriod> => {
      const row: RolePeriod = { id: `row${rows.length + 1}`, effectiveFrom, effectiveTo: null };
      rows.push(row);
      return row;
    },
    close: async (id: string, effectiveTo: Date): Promise<RolePeriod> => {
      const row = rows.find((r) => r.id === id)!;
      row.effectiveTo = effectiveTo;
      return row;
    },
  };
}

function setup() {
  const fake = new FakePrisma({ schema: true });
  const building = fake.seed("building", { companyId: C, name: "Hodan Tower", propertyId: "p00000000000000000000001", isDeleted: false });
  const id = building.id as string;
  fake.seed("unit", { companyId: C, buildingId: id, unitNumber: "102", floorNumber: 1, isDeleted: false });
  fake.seed("unit", { companyId: C, buildingId: id, unitNumber: "101", floorNumber: 1, isDeleted: false });
  fake.seed("unit", { companyId: C, buildingId: id, unitNumber: "103", floorNumber: 1, isDeleted: true });
  fake.seed("unit", { companyId: C, buildingId: null, unitNumber: "Plot 9", floorNumber: 0, isDeleted: false });
  fake.seed("unit", { companyId: OTHER, buildingId: id, unitNumber: "999", floorNumber: 1, isDeleted: false });
  return { fake, buildingId: id, run: fake.runner.$transaction };
}

const rejects = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string; name: string }).code ?? (e as Error).name;
  }
  return "OK";
};

describe("core building attachment service (Brief 16 item 4)", () => {
  it("assertBuilding: the Building in the Company, not deleted; otherwise BuildingNotFoundError", async () => {
    const { fake, buildingId, run } = setup();
    expect(await run((tx) => assertBuilding(tx, C, buildingId))).toEqual({ id: buildingId, name: "Hodan Tower", propertyId: "p00000000000000000000001" });
    expect(await rejects(run((tx) => assertBuilding(tx, OTHER, buildingId)))).toBe("BuildingNotFoundError");
    const gone = fake.seed("building", { companyId: C, name: "Gone", isDeleted: true });
    expect(await rejects(run((tx) => assertBuilding(tx, C, gone.id as string)))).toBe("BuildingNotFoundError");
  });

  it("unitsOfBuilding: the live Units of the Building in the Company, by number; no Plot, no deleted Unit, no other Company's", async () => {
    const { buildingId, run } = setup();
    const units = await run((tx) => unitsOfBuilding(tx, C, buildingId));
    expect(units.map((u) => u.unitNumber)).toEqual(["101", "102"]);
    expect(Object.keys(units[0]).sort()).toEqual(["id", "unitNumber"]);
  });

  it("attaches, detaches and attaches again: every period is kept, dates are UTC day keys, and no Unit Event is written", async () => {
    const { fake, buildingId, run } = setup();
    const table = memoryTable();
    const before = JSON.stringify(fake.all("building"));
    const args = { companyId: C, buildingId, kind: "SALES_BUILDING_ATTACHMENT" as const };
    const a = await run((tx) => attachBuildingRole(tx, { ...args, effectiveFrom: new Date("2026-01-01T15:30:00.000Z") }, table));
    expect(a.effectiveFrom.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    const closed = await run((tx) => detachBuildingRole(tx, { ...args, effectiveTo: new Date("2026-03-01T09:00:00.000Z") }, table));
    expect(closed.id).toBe(a.id);
    expect(closed.effectiveTo?.toISOString()).toBe("2026-03-01T00:00:00.000Z");
    // Half-open: the next period may begin on the day the last one ended.
    const b = await run((tx) => attachBuildingRole(tx, { ...args, effectiveFrom: d("2026-03-01") }, table));
    expect(table.rows.map((r) => [r.id, r.effectiveTo?.toISOString().slice(0, 10) ?? null])).toEqual([[a.id, "2026-03-01"], [b.id, null]]);
    expect(JSON.stringify(fake.all("building"))).toBe(before);
    expect(fake.all("unitEvent")).toEqual([]);
  });

  it("refuses with the core codes and writes nothing", async () => {
    const { buildingId, run } = setup();
    const table = memoryTable();
    const args = { companyId: C, buildingId, kind: "PM_BUILDING_ATTACHMENT" as const };
    expect(await rejects(run((tx) => detachBuildingRole(tx, { ...args, effectiveTo: d("2026-01-01") }, table)))).toBe("NOT_ATTACHED");
    await run((tx) => attachBuildingRole(tx, { ...args, effectiveFrom: d("2026-01-01") }, table));
    expect(await rejects(run((tx) => attachBuildingRole(tx, { ...args, effectiveFrom: d("2026-02-01") }, table)))).toBe("ALREADY_ATTACHED");
    expect(await rejects(run((tx) => detachBuildingRole(tx, { ...args, effectiveTo: d("2025-12-31") }, table)))).toBe("DETACH_BEFORE_ATTACH");
    await run((tx) => detachBuildingRole(tx, { ...args, effectiveTo: d("2026-06-01") }, table));
    expect(await rejects(run((tx) => detachBuildingRole(tx, { ...args, effectiveTo: d("2026-07-01") }, table)))).toBe("ALREADY_DETACHED");
    expect(await rejects(run((tx) => attachBuildingRole(tx, { ...args, effectiveFrom: d("2026-03-01") }, table)))).toBe("ATTACH_INSIDE_PAST_PERIOD");
    expect(await rejects(run((tx) => attachBuildingRole(tx, { ...args, companyId: OTHER, effectiveFrom: d("2026-06-01") }, table)))).toBe("BuildingNotFoundError");
    expect(table.rows).toHaveLength(1);
  });
});
