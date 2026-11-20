import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE UNITS EXPORT (item Z, ticket 04).
 *
 * The claim is that this is the company-wide Units register, in a file, with the building as a NAME
 * so the file can be fed back in. Both halves are measured: the filter is the register's own
 * function, and the building column is the related record's name rather than its id.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { parsePrismaSchema } from "@/architecture/prisma-schema";
import { exportHeaders, templateHeaders } from "@/kernel/excel/sheet-declaration";
import { UNIT_SHEET } from "./unit.sheet";
import {
  parseUnitExportQuery,
  readUnitExportRows,
  unitColumnsWithoutAValue,
  unitExportWhere,
  UnitExportTooLargeError,
  UNIT_EXPORT_ROW_CAP,
} from "./unit.rows";

const C = "665f0000000000000000c001";
const OTHER = "665f0000000000000000c002";
const at = (header: string) => exportHeaders(UNIT_SHEET).indexOf(header);

const seedBuilding = (id: string, name: string, companyId = C) =>
  h.db.seed("building", { id, companyId, name, floors: 4, isDeleted: false, isActive: true, amenities: [] });

const seedUnit = (fields: Record<string, unknown>) =>
  h.db.seed("unit", { companyId: C, isDeleted: false, floorNumber: 1, ...fields });

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", isActive: true });
  h.db.seed("company", { id: OTHER, name: "Other", currency: "USD", isActive: true });
});

describe("every declared column can be read", () => {
  it("PLANTED: a column with no way to read it fails here, not as a blank column in the file", () => {
    /*
     * The field names come from prisma/schema.prisma, the one source that cannot be stale - not a
     * list kept by hand beside the declaration, and not a sample record, whose keys depend on what a
     * test happened to seed.
     */
    const schema = parsePrismaSchema(
      fs.readFileSync(path.resolve(__dirname, "..", "..", "..", "..", "prisma", "schema.prisma"), "utf8"),
    );
    const model = schema.models.get("Unit");
    expect(model, "the Unit model should be in the schema").toBeDefined();
    if (!model) return;

    expect(
      unitColumnsWithoutAValue(model.fields.map((f) => f.name)),
      "declared columns that are neither a Unit field nor a listed exception",
    ).toEqual([]);
  });

  it("the export and the template are the same columns, so the file round-trips exactly", () => {
    // Units have no export-only column: everything a Unit knows about itself in core is something a
    // sheet may set, and occupancy - the one thing that is not - is pm's and deliberately absent.
    expect(exportHeaders(UNIT_SHEET)).toEqual(templateHeaders(UNIT_SHEET));
  });
});

describe("the rows are the register's rows", () => {
  it("PLANTED: the building arrives as its NAME, which is what makes the file feedable back in", async () => {
    seedBuilding("b1", "Baraka Apartments");
    seedUnit({ id: "u1", buildingId: "b1", unitNumber: "A-101", rooms: 2 });

    const rows = await readUnitExportRows(C);
    expect(rows[0]).toEqual(exportHeaders(UNIT_SHEET));
    expect(rows[1][at("Building")], "the name, not the id").toBe("Baraka Apartments");
    expect(rows[1][at("Unit number")]).toBe("A-101");
    expect(rows[1][at("Rooms")]).toBe(2);
  });

  it("orders them the way the register orders them: building, then floor, then number", async () => {
    seedBuilding("b1", "Baraka Apartments");
    seedBuilding("b2", "Hodan Towers");
    seedUnit({ id: "u3", buildingId: "b2", unitNumber: "1", floorNumber: 1 });
    seedUnit({ id: "u2", buildingId: "b1", unitNumber: "A-201", floorNumber: 2 });
    seedUnit({ id: "u1", buildingId: "b1", unitNumber: "A-101", floorNumber: 1 });

    const rows = await readUnitExportRows(C);
    expect(rows.slice(1).map((r) => r[at("Unit number")])).toEqual(["A-101", "A-201", "1"]);
  });

  it("another company's units are not in it, and nor are deleted ones", async () => {
    seedBuilding("b1", "Baraka Apartments");
    seedBuilding("b9", "Theirs", OTHER);
    seedUnit({ id: "u1", buildingId: "b1", unitNumber: "Mine" });
    seedUnit({ id: "u2", buildingId: "b1", unitNumber: "Gone", isDeleted: true });
    h.db.seed("unit", { id: "u9", companyId: OTHER, buildingId: "b9", unitNumber: "Theirs", floorNumber: 1, isDeleted: false });

    const rows = await readUnitExportRows(C);
    expect(rows.slice(1).map((r) => r[at("Unit number")])).toEqual(["Mine"]);
  });

  it("a unit whose building has gone leaves the column empty rather than printing an id", async () => {
    seedUnit({ id: "u1", buildingId: null, unitNumber: "Orphan" });
    const rows = await readUnitExportRows(C);
    expect(rows[1][at("Building")]).toBeNull();
  });
});

describe("the filter is the register's filter", () => {
  it("building, floor, unit type and unit number all narrow it", async () => {
    seedBuilding("b1", "Baraka Apartments");
    seedBuilding("b2", "Hodan Towers");
    seedUnit({ id: "u1", buildingId: "b1", unitNumber: "A-101", floorNumber: 1, unitType: "Studio" });
    seedUnit({ id: "u2", buildingId: "b1", unitNumber: "A-201", floorNumber: 2, unitType: "2 Bed" });
    seedUnit({ id: "u3", buildingId: "b2", unitNumber: "B-101", floorNumber: 1, unitType: "Studio" });

    const numbers = async (f: Parameters<typeof readUnitExportRows>[1]) =>
      (await readUnitExportRows(C, f)).slice(1).map((r) => r[at("Unit number")]);

    expect(await numbers({ buildingId: "b2" })).toEqual(["B-101"]);
    expect(await numbers({ floorNumber: 2 })).toEqual(["A-201"]);
    expect(await numbers({ unitType: "Studio" })).toEqual(["A-101", "B-101"]);
    expect(await numbers({ search: "a-2" })).toEqual(["A-201"]);
  });

  it("a manager's buildings, and the units the register leaves out, both narrow it", async () => {
    seedBuilding("b1", "Baraka Apartments");
    seedBuilding("b2", "Hodan Towers");
    seedUnit({ id: "u1", buildingId: "b1", unitNumber: "A-101" });
    seedUnit({ id: "u2", buildingId: "b1", unitNumber: "A-102" });
    seedUnit({ id: "u3", buildingId: "b2", unitNumber: "B-101" });

    const mine = await readUnitExportRows(C, { onlyBuildingIds: ["b1"] });
    expect(mine.slice(1).map((r) => r[at("Unit number")])).toEqual(["A-101", "A-102"]);

    const narrowed = await readUnitExportRows(C, { onlyBuildingIds: ["b1"], excludeUnitIds: ["u2"] });
    expect(narrowed.slice(1).map((r) => r[at("Unit number")])).toEqual(["A-101"]);
  });

  it("PLANTED: an explicit building is intersected with the manager's list, not substituted for it", () => {
    /*
     * THIS CASE USED TO ASSERT THE OPPOSITE, and said it was "as the register's own check does". A
     * review on ticket 06 read the register: `managerBuildingIdFilter` DENIES a manager who names a
     * building outside their list, so an export that obeyed the parameter was weaker than the screen
     * it mirrors. Nobody could reach it - the admin router answers a building manager 403 - so it was
     * a trap rather than a hole, and it is closed in the same shape as the unit owners export.
     */
    expect(unitExportWhere(C, { buildingId: "b1", onlyBuildingIds: ["b1"] })).toMatchObject({ buildingId: "b1" });
    expect(
      unitExportWhere(C, { buildingId: "b2", onlyBuildingIds: ["b1"] }),
      "a building outside the manager's list selects nothing, rather than selecting it",
    ).toMatchObject({ buildingId: { in: [] } });
  });

  it("the picker's parameters and the page are accepted and ignored", () => {
    const parsed = parseUnitExportQuery({ page: "3", limit: "10", forLeaseAssignment: "true", search: " a-1 " });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.filters).toEqual({ search: "a-1" });
  });

  it("a filter the register would refuse is refused here too", () => {
    const parsed = parseUnitExportQuery({ floorNumber: "0" });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(Object.keys(parsed.errors)).toContain("floorNumber");
  });
});

describe("the cap is refused out loud", () => {
  it("PLANTED: over the cap it throws rather than quietly stopping at the cap", async () => {
    seedBuilding("b1", "Baraka Apartments");
    for (let i = 0; i < 11; i += 1) seedUnit({ id: `u${i}`, buildingId: "b1", unitNumber: `A-${i}` });

    await expect(readUnitExportRows(C, {}, 10)).rejects.toThrow(UnitExportTooLargeError);
    await expect(readUnitExportRows(C, {}, 10)).rejects.toThrow(/would hold 11 rows, and the limit is 10/);
  });

  it("the cap it uses by default is the declared one", () => {
    expect(UNIT_EXPORT_ROW_CAP).toBe(20_000);
  });
});
