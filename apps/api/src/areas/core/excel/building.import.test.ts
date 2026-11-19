import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE BUILDINGS IMPORT: WHAT IT WOULD DO, AND WHAT IT DOES (item Z, ticket 03).
 *
 * The two rulings being enforced are the owner's of 19 November: create-only matched on the
 * building name, and a partly-bad file creates nothing. Both are measured here against a plan built
 * from real read rows rather than from hand-written field maps, so the test cannot be right about a
 * shape the reader never produces.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy(
    {},
    {
      get: (_t, p) => {
        const client = h.db.asGlobalClient as unknown as Record<string | symbol, unknown>;
        const value = client[p];
        // The import creates its whole file in one transaction; the fake runs the callback with itself.
        if (p === "$transaction" && typeof value === "function") {
          return (arg: unknown, ...rest: unknown[]) =>
            typeof arg === "function"
              ? (value as (...a: unknown[]) => unknown).call(client, arg, ...rest)
              : (value as (...a: unknown[]) => unknown).call(client, arg, ...rest);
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
import { BUILDING_SHEET } from "./building.sheet";
import { createPlannedBuildings, planBuildingImport } from "./building.import";

const C = "665f0000000000000000c001";
const HEADERS = templateHeaders(BUILDING_SHEET);
const col = (header: string) => HEADERS.indexOf(header);

/** A row in the template's own column order, so the test cannot drift from the declaration. */
function row(values: Record<string, CellValue>): CellValue[] {
  const cells: CellValue[] = HEADERS.map(() => null);
  for (const [header, value] of Object.entries(values)) {
    const at = col(header);
    if (at < 0) throw new Error(`The buildings template has no "${header}" column`);
    cells[at] = value;
  }
  return cells;
}

async function planOf(rows: CellValue[][]) {
  const file = await writeWorkbook([{ name: BUILDING_SHEET.title, rows: [HEADERS, ...rows] }]);
  const read = await readDeclaredRows(BUILDING_SHEET, file);
  if (!read.ok) throw new Error(`expected a readable file, got ${read.refusal.code}: ${read.refusal.message}`);
  return planBuildingImport(C, read.result);
}

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", isActive: true });
});

describe("planning writes nothing and says what would happen", () => {
  it("a clean file plans one create per row", async () => {
    const plan = await planOf([
      row({ "Building name": "Baraka Apartments", City: "Mogadishu", Floors: 4 }),
      row({ "Building name": "Hodan Towers", City: "Hargeisa", Floors: 9 }),
    ]);

    expect(plan.willCreate).toBe(2);
    expect(plan.rejected).toBe(0);
    expect(plan.rows.map((r) => r.create?.name)).toEqual(["Baraka Apartments", "Hodan Towers"]);
    expect(plan.rows[0].create?.city).toBe("Mogadishu");
    expect(plan.rows[0].create?.floors).toBe(4);
  });

  it("PLANTED: planning creates nothing, however clean the file is", async () => {
    /*
     * A dry run that writes is not a dry run. Measured by counting buildings before and after.
     */
    await planOf([row({ "Building name": "Baraka Apartments" })]);
    expect(await h.db.asGlobalClient.building.count({ where: { companyId: C } })).toBe(0);
  });

  it("the form's own defaults apply, so an imported building is not a different kind of building", async () => {
    const plan = await planOf([row({ "Building name": "Baraka Apartments", "Street address": "Maka Al Mukarama" })]);
    const create = plan.rows[0].create!;
    expect(create.floors, "the form defaults floors to 1 and so does this").toBe(1);
    expect(create.amenities).toEqual([]);
    expect(create.isHeadOffice, "a sheet cannot claim the head office; it is not a column").toBe(false);
    expect(create.address, "streetAddress falls back into the legacy address field as the form does").toBe(
      "Maka Al Mukarama",
    );
    expect(create.email, "an absent email is null, not an empty string").toBeNull();
  });
});

describe("create-only: a row that matches something is rejected, never merged", () => {
  it("PLANTED: a name this company already has is rejected, and says which building it clashed with", async () => {
    h.db.seed("building", { id: "b1", companyId: C, name: "Baraka Apartments", isDeleted: false, amenities: [] });

    const plan = await planOf([
      row({ "Building name": "baraka   APARTMENTS" }),
      row({ "Building name": "Hodan Towers" }),
    ]);

    expect(plan.willCreate, "only the new one").toBe(1);
    expect(plan.rows[0].create).toBeNull();
    expect(plan.rows[0].reasons[0]).toMatch(/already a building called "Baraka Apartments"/);
    expect(plan.rows[0].reasons[0], "and it must say that nothing was changed").toMatch(/nothing about that building was changed/);
  });

  it("a deleted building does not block the name, because it is not there any more", async () => {
    h.db.seed("building", { id: "b1", companyId: C, name: "Baraka Apartments", isDeleted: true, amenities: [] });
    const plan = await planOf([row({ "Building name": "Baraka Apartments" })]);
    expect(plan.rejected).toBe(0);
  });

  it("another company's building of the same name is not a clash", async () => {
    h.db.seed("company", { id: "665f0000000000000000c002", name: "Other", currency: "USD", isActive: true });
    h.db.seed("building", {
      id: "b9",
      companyId: "665f0000000000000000c002",
      name: "Baraka Apartments",
      isDeleted: false,
      amenities: [],
    });
    const plan = await planOf([row({ "Building name": "Baraka Apartments" })]);
    expect(plan.rejected).toBe(0);
  });

  it("PLANTED: two rows of the same file with one name are caught, naming the other row", async () => {
    /*
     * The clash the database cannot see, because neither row exists yet. Without this the file would
     * create two buildings with the same name and the second upload of the same file would then
     * reject both - a mess made by the first import.
     */
    const plan = await planOf([
      row({ "Building name": "Baraka Apartments" }),
      row({ "Building name": "Hodan Towers" }),
      row({ "Building name": "BARAKA apartments" }),
    ]);

    expect(plan.rejected).toBe(1);
    expect(plan.rows[2].reasons[0]).toMatch(/Row 2 of this file has the same building name/);
  });
});

describe("the sheet cannot set what the form would refuse", () => {
  it("PLANTED: a value the form's schema rejects becomes a row reason, named by its column", async () => {
    /*
     * THE JOIN to the form. The import parses every row with `buildingCreateSchema` - the form's own
     * schema - so a rule added to the form is added to the import in the same breath. The tenant
     * import that exists today cannot say that: it validates in the browser and writes straight to
     * the database, so the two have been drifting apart for as long as it has existed.
     */
    const plan = await planOf([
      row({ "Building name": "Baraka Apartments", "Year built": 1700 }),
      row({ "Building name": "Hodan Towers", Floors: 0 }),
      row({ "Building name": "Third Block", Email: "not-an-email" }),
    ]);

    expect(plan.willCreate).toBe(0);
    expect(plan.rejected).toBe(3);
    expect(plan.rows[0].reasons.join(" ")).toMatch(/^Year built: /);
    expect(plan.rows[1].reasons.join(" ")).toMatch(/^Floors: /);
    expect(plan.rows[2].reasons.join(" ")).toMatch(/^Email: /);
  });

  it("a blank optional cell is left alone rather than refused as an empty string", async () => {
    const plan = await planOf([row({ "Building name": "Baraka Apartments", Code: null, Notes: "   " })]);
    expect(plan.rejected).toBe(0);
    expect(plan.rows[0].create?.code).toBeNull();
  });
});

describe("committing a plan", () => {
  it("creates each planned building, with its Property and its Address", async () => {
    const plan = await planOf([
      row({ "Building name": "Baraka Apartments", City: "Mogadishu" }),
      row({ "Building name": "Hodan Towers", City: "Hargeisa" }),
    ]);

    const made = await createPlannedBuildings(C, plan);

    expect(made.map((m) => m.name)).toEqual(["Baraka Apartments", "Hodan Towers"]);
    expect(made.map((m) => m.rowNumber), "each one says which row of their file it came from").toEqual([2, 3]);
    expect(await h.db.asGlobalClient.building.count({ where: { companyId: C } })).toBe(2);
    expect(await h.db.asGlobalClient.property.count({ where: { companyId: C } })).toBe(2);
    expect(await h.db.asGlobalClient.address.count({ where: { companyId: C } })).toBe(2);
  });

  it("PLANTED: a row with a reason is never created, even if a caller commits the plan anyway", async () => {
    /*
     * The whole-file rule is the controller's to enforce, and this is the second lock: a plan handed
     * here with a rejected row in it still creates only the rows that were plannable. Belt and
     * braces, because "nothing was created" is the promise the person was given.
     */
    h.db.seed("building", { id: "b1", companyId: C, name: "Baraka Apartments", isDeleted: false, amenities: [] });
    const plan = await planOf([
      row({ "Building name": "Baraka Apartments" }),
      row({ "Building name": "Hodan Towers" }),
    ]);

    const made = await createPlannedBuildings(C, plan);
    expect(made.map((m) => m.name)).toEqual(["Hodan Towers"]);
    expect(await h.db.asGlobalClient.building.count({ where: { companyId: C, isDeleted: false } })).toBe(2);
  });

  it("an empty plan creates nothing and does not open a transaction for the fun of it", async () => {
    const plan = await planOf([row({ "Building name": "Baraka Apartments" })]);
    plan.rows[0].create = null;
    expect(await createPlannedBuildings(C, plan)).toEqual([]);
  });
});
