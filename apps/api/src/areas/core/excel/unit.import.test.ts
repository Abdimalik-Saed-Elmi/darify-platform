import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE UNITS IMPORT (item Z, ticket 04).
 *
 * What is new in this ticket is that a row points at something else, so most of what is below is
 * about names: resolved, not resolved, resolved two ways. The rest - create-only, the whole-file
 * rule, the form's own schema - is the buildings import's behaviour on a second entity, and it is
 * measured again here rather than assumed to carry over.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy(
    {},
    {
      get: (_t, p) => {
        const client = h.db.asGlobalClient as unknown as Record<string | symbol, unknown>;
        const value = client[p];
        if (p === "$transaction" && typeof value === "function") {
          return (...args: unknown[]) => (value as (...a: unknown[]) => unknown).apply(client, args);
        }
        return value;
      },
    },
  ),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { readDeclaredRows } from "@/kernel/excel/read-rows";
import { templateHeaders } from "@/kernel/excel/sheet-declaration";
import { writeWorkbook, type CellValue } from "@/kernel/excel/workbook";
import { UNIT_SHEET } from "./unit.sheet";
import { createPlannedUnits, planUnitImport, resolveName } from "./unit.import";

const C = "665f0000000000000000c001";
const OTHER = "665f0000000000000000c002";
const HEADERS = templateHeaders(UNIT_SHEET);

function row(values: Record<string, CellValue>, headers: string[] = HEADERS): CellValue[] {
  const cells: CellValue[] = headers.map(() => null);
  for (const [header, value] of Object.entries(values)) {
    const at = headers.indexOf(header);
    if (at < 0) throw new Error(`The units template has no "${header}" column`);
    cells[at] = value;
  }
  return cells;
}

async function planOf(rows: CellValue[][], headers: string[] = HEADERS) {
  const file = await writeWorkbook([{ name: UNIT_SHEET.title, rows: [headers, ...rows] }]);
  const read = await readDeclaredRows(UNIT_SHEET, file);
  if (!read.ok) throw new Error(`expected a readable file, got ${read.refusal.code}: ${read.refusal.message}`);
  return planUnitImport(C, read.result);
}

const seedBuilding = (id: string, name: string, floors: number | null = 4, companyId = C) =>
  h.db.seed("building", { id, companyId, name, floors, isDeleted: false, isActive: true, amenities: [] });

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", isActive: true });
  h.db.seed("company", { id: OTHER, name: "Other", currency: "USD", isActive: true });
});

describe("resolving a name on its own", () => {
  const candidates = [
    { id: "1", name: "Baraka Apartments" },
    { id: "2", name: "Hodan Towers" },
    { id: "3", name: "Baraka Annexe" },
  ];

  it("matches however the person capitalised or spaced it", () => {
    const r = resolveName("  baraka   APARTMENTS ", candidates, "building");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.candidate.id).toBe("1");
  });

  it("PLANTED: offers the near matches, because a typo is a second to fix and a hunt is not", () => {
    const r = resolveName("Baraka", candidates, "building");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toMatch(/no building called "Baraka"/);
    expect(r.reason).toMatch(/Did you mean "Baraka Apartments" or "Baraka Annexe"\?/);
  });

  it("says plainly when nothing is close, rather than offering nonsense", () => {
    const r = resolveName("Villa Somalia", candidates, "building");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toMatch(/Check the spelling against the building you already have/);
  });

  it("PLANTED: two of the same name is refused, never guessed", () => {
    /*
     * Picking one would attach units to the wrong building silently, which is the worst outcome
     * available here: nothing looks wrong afterwards.
     */
    const r = resolveName("Twin", [{ id: "a", name: "Twin" }, { id: "b", name: "twin " }], "building");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toMatch(/more than one building called "Twin"/);
  });
});

describe("a unit names its building", () => {
  it("resolves it and plans the create", async () => {
    seedBuilding("b1", "Baraka Apartments");
    const plan = await planOf([row({ Building: "Baraka Apartments", "Unit number": "A-101", Floor: 1, Rooms: 2 })]);

    expect(plan.rejected).toBe(0);
    expect(plan.willCreate).toBe(1);
    expect(plan.rows[0].create?.buildingId).toBe("b1");
    expect(plan.rows[0].create?.fields.unitNumber).toBe("A-101");
    expect(plan.rows[0].create?.fields.rooms).toBe(2);
  });

  it("PLANTED: a building that does not exist is a row reason, not a unit attached to nothing", async () => {
    /*
     * The silent version of this failure is the one that matters: four hundred units with no
     * building, imported cleanly, looking like a successful migration.
     */
    seedBuilding("b1", "Baraka Apartments");
    const plan = await planOf([row({ Building: "Barakah Apartments", "Unit number": "A-101", Floor: 1 })]);

    expect(plan.willCreate).toBe(0);
    expect(plan.rows[0].create).toBeNull();
    expect(plan.rows[0].reasons[0]).toMatch(/^Building: There is no building called "Barakah Apartments"/);
    expect(plan.rows[0].reasons[0]).toMatch(/Did you mean/);
  });

  it("PLANTED: another company's building reads as not found, and does not say it exists elsewhere", async () => {
    seedBuilding("b9", "Villa Somalia", 2, OTHER);
    const plan = await planOf([row({ Building: "Villa Somalia", "Unit number": "1", Floor: 1 })]);

    expect(plan.rejected).toBe(1);
    expect(plan.rows[0].reasons[0]).toMatch(/There is no building called "Villa Somalia"/);
    expect(plan.rows[0].reasons.join(" "), "nothing may hint that the name exists in another company").not.toMatch(
      /another company|forbidden|not allowed/i,
    );
  });

  it("a missing Building column refuses the whole file, because no row can be read without it", async () => {
    seedBuilding("b1", "Baraka Apartments");
    const file = await writeWorkbook([
      { name: UNIT_SHEET.title, rows: [["Unit number", "Floor"], ["A-101", 1]] },
    ]);
    const read = await readDeclaredRows(UNIT_SHEET, file);
    expect(read.ok).toBe(false);
    if (read.ok) return;
    expect(read.refusal.code).toBe("MISSING_COLUMN");
  });
});

describe("a unit may name a unit type", () => {
  it("resolves it to the catalogue, and keeps the catalogue's own spelling", async () => {
    seedBuilding("b1", "Baraka Apartments");
    h.db.seed("unitType", { id: "t1", companyId: C, name: "2 Bed Deluxe", isDeleted: false });

    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", Floor: 1, "Unit type": "2 bed deluxe" }),
    ]);

    expect(plan.rejected).toBe(0);
    expect(plan.rows[0].create?.unitTypeId).toBe("t1");
    expect(plan.rows[0].create?.fields.unitType, "the catalogue's spelling, not the person's").toBe("2 Bed Deluxe");
  });

  it("PLANTED: a type that is not in the catalogue is rejected, not invented", async () => {
    /*
     * Stricter than the form, which accepts a typed type name - and deliberately so. If a sheet can
     * invent a type, the catalogue stops meaning anything, and nobody finds out until a report
     * groups by it.
     */
    seedBuilding("b1", "Baraka Apartments");
    h.db.seed("unitType", { id: "t1", companyId: C, name: "2 Bed Deluxe", isDeleted: false });

    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", Floor: 1, "Unit type": "Penthouse" }),
    ]);
    expect(plan.rejected).toBe(1);
    expect(plan.rows[0].reasons[0]).toMatch(/^Unit type: There is no unit type called "Penthouse"/);
  });

  it("a blank type is fine, and the unit gets the form's own default", async () => {
    seedBuilding("b1", "Baraka Apartments");
    const plan = await planOf([row({ Building: "Baraka Apartments", "Unit number": "A-101", Floor: 1 })]);
    expect(plan.rejected).toBe(0);
    expect(plan.rows[0].create?.fields.unitType, "the form turns an unnamed type into Other").toBe("Other");
    expect(plan.rows[0].create?.unitTypeId).toBeNull();
  });
});

describe("the building's rules apply to the unit", () => {
  it("PLANTED: a floor above the building's floors is refused, in the form's own words", async () => {
    seedBuilding("b1", "Baraka Apartments", 4);
    const plan = await planOf([row({ Building: "Baraka Apartments", "Unit number": "A-901", Floor: 9 })]);

    expect(plan.rejected).toBe(1);
    expect(plan.rows[0].reasons[0]).toBe("Floor: Floor must be between 1 and 4 for this building");
  });

  it("a building with no floor count recorded accepts any floor", async () => {
    seedBuilding("b1", "Baraka Apartments", null);
    const plan = await planOf([row({ Building: "Baraka Apartments", "Unit number": "A-901", Floor: 9 })]);
    expect(plan.rejected).toBe(0);
  });
});

describe("create-only, within the building and not across the company", () => {
  it("PLANTED: a unit number that building already has is rejected, naming it", async () => {
    seedBuilding("b1", "Baraka Apartments");
    h.db.seed("unit", { id: "u1", companyId: C, buildingId: "b1", unitNumber: "A-101", floorNumber: 1, isDeleted: false });

    const plan = await planOf([row({ Building: "Baraka Apartments", "Unit number": "a-101", Floor: 1 })]);
    expect(plan.rejected).toBe(1);
    expect(plan.rows[0].reasons[0]).toMatch(/already a unit A-101 in Baraka Apartments/);
    expect(plan.rows[0].reasons[0]).toMatch(/nothing about that unit was changed/);
  });

  it("PLANTED: the same number in a DIFFERENT building is not a clash", async () => {
    /*
     * Almost every building has a unit 1. Matching unit numbers across the company would reject a
     * whole migration on its second building.
     */
    seedBuilding("b1", "Baraka Apartments");
    seedBuilding("b2", "Hodan Towers");
    h.db.seed("unit", { id: "u1", companyId: C, buildingId: "b1", unitNumber: "1", floorNumber: 1, isDeleted: false });

    const plan = await planOf([row({ Building: "Hodan Towers", "Unit number": "1", Floor: 1 })]);
    expect(plan.rejected).toBe(0);
    expect(plan.rows[0].create?.buildingId).toBe("b2");
  });

  it("PLANTED: A-101 and A 101 are two doors, not one", async () => {
    /*
     * This is what the value comparison must NOT fold. If it folded hyphens the way a heading does,
     * the second row here would be refused as a duplicate of the first - a real unit rejected on a
     * migration, with a reason the person cannot act on.
     */
    seedBuilding("b1", "Baraka Apartments");
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", Floor: 1 }),
      row({ Building: "Baraka Apartments", "Unit number": "A 101", Floor: 1 }),
    ]);
    expect(plan.rejected).toBe(0);
    expect(plan.willCreate).toBe(2);
  });

  it("two rows of one file for the same unit are caught, naming the other row", async () => {
    seedBuilding("b1", "Baraka Apartments");
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", Floor: 1 }),
      row({ Building: "Baraka Apartments", "Unit number": "A-102", Floor: 1 }),
      row({ Building: "Baraka Apartments", "Unit number": "a-101 ", Floor: 1 }),
    ]);
    expect(plan.rejected).toBe(1);
    expect(plan.rows[2].reasons[0]).toMatch(/Row 2 of this file is the same unit in the same building/);
  });
});

describe("no money comes in, whatever the file carries", () => {
  it("PLANTED: a rent column in their file is ignored, not written", async () => {
    /*
     * People will bring sheets with rent in them - their own sheet has a rent column, because that
     * is what they track. The column is not declared, so the reader reports it as ignored and no
     * amount reaches a record. v1 lets no money in by spreadsheet.
     */
    seedBuilding("b1", "Baraka Apartments");
    const headers = [...HEADERS, "Monthly rent"];
    const file = await writeWorkbook([
      {
        name: UNIT_SHEET.title,
        rows: [headers, row({ Building: "Baraka Apartments", "Unit number": "A-101", Floor: 1, "Monthly rent": 450 }, headers)],
      },
    ]);
    const read = await readDeclaredRows(UNIT_SHEET, file);
    expect(read.ok).toBe(true);
    if (!read.ok) return;

    expect(read.result.ignoredHeaders).toEqual(["Monthly rent"]);
    const plan = await planUnitImport(C, read.result);
    expect(plan.rejected).toBe(0);
    expect(plan.rows[0].create?.fields.monthlyRent, "no rent reached the record").toBeUndefined();
  });
});

describe("committing a plan", () => {
  it("creates each unit with its rental profile, under its building's property", async () => {
    seedBuilding("b1", "Baraka Apartments");
    seedBuilding("b2", "Hodan Towers");
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", Floor: 1 }),
      row({ Building: "Baraka Apartments", "Unit number": "A-102", Floor: 2 }),
      row({ Building: "Hodan Towers", "Unit number": "1", Floor: 1 }),
    ]);

    const made = await createPlannedUnits(C, plan);

    expect(made.map((m) => m.name)).toEqual(["A-101", "A-102", "1"]);
    expect(made.map((m) => m.rowNumber)).toEqual([2, 3, 4]);
    expect(await h.db.asGlobalClient.unit.count({ where: { companyId: C } })).toBe(3);
    expect(
      // `rentalProfile` is the model accessor; pm_rental_profiles is only its collection name.
      await h.db.asGlobalClient.rentalProfile.count({ where: { companyId: C } }),
      "every unit has its RentalProfile (ADR-005), created with it",
    ).toBe(3);
    expect(
      await h.db.asGlobalClient.property.count({ where: { companyId: C } }),
      "one property per building, asked once per building and not once per unit",
    ).toBe(2);
  });

  it("PLANTED: a row with a reason is never created, even if a caller commits the plan anyway", async () => {
    seedBuilding("b1", "Baraka Apartments");
    const plan = await planOf([
      row({ Building: "Nowhere", "Unit number": "A-101", Floor: 1 }),
      row({ Building: "Baraka Apartments", "Unit number": "A-102", Floor: 1 }),
    ]);

    const made = await createPlannedUnits(C, plan);
    expect(made.map((m) => m.name)).toEqual(["A-102"]);
  });
});
