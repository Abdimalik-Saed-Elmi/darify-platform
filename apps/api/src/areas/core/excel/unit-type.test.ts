import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE UNIT TYPES SHEET (item Z, ticket 07, the unit-types half).
 *
 * One file for both directions, because a unit type is one small record and splitting it would be
 * two files of setup for eighteen assertions.
 *
 * The case that matters most is the one about the service charge rate: a unit type carries the
 * monthly Owner Service Charge for every unit that points at it, so a single cell here is money with
 * leverage. It must not arrive by spreadsheet, and the test proves it cannot even when a file has a
 * column for it.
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
import { parsePrismaSchema } from "@/architecture/prisma-schema";
import { readDeclaredRows } from "@/kernel/excel/read-rows";
import { exportHeaders, templateHeaders } from "@/kernel/excel/sheet-declaration";
import { writeWorkbook, type CellValue } from "@/kernel/excel/workbook";
import { UNIT_TYPE_SHEET } from "./unit-type.sheet";
import { createPlannedUnitTypes, planUnitTypeImport } from "./unit-type.import";
import {
  parseUnitTypeExportQuery,
  readUnitTypeExportRows,
  unitTypeColumnsWithoutAValue,
  UnitTypeExportTooLargeError,
} from "./unit-type.rows";

const C = "665f0000000000000000c001";
const OTHER = "665f0000000000000000c002";
const HEADERS = templateHeaders(UNIT_TYPE_SHEET);
const at = (header: string) => exportHeaders(UNIT_TYPE_SHEET).indexOf(header);

function row(values: Record<string, CellValue>, headers: string[] = HEADERS): CellValue[] {
  const cells: CellValue[] = headers.map(() => null);
  for (const [header, value] of Object.entries(values)) {
    const i = headers.indexOf(header);
    if (i < 0) throw new Error(`no "${header}" column`);
    cells[i] = value;
  }
  return cells;
}

async function planOf(rows: CellValue[][], headers: string[] = HEADERS) {
  const file = await writeWorkbook([{ name: UNIT_TYPE_SHEET.title, rows: [headers, ...rows] }]);
  const read = await readDeclaredRows(UNIT_TYPE_SHEET, file);
  if (!read.ok) throw new Error(`expected a readable file, got ${read.refusal.code}`);
  return planUnitTypeImport(C, read.result);
}

const seedType = (fields: Record<string, unknown>) =>
  h.db.seed("unitType", { companyId: C, isDeleted: false, isActive: true, ...fields });

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", isActive: true });
  h.db.seed("company", { id: OTHER, name: "Other", currency: "USD", isActive: true });
});

describe("the columns", () => {
  it("PLANTED: every declared column is a field of the model", () => {
    const schema = parsePrismaSchema(
      fs.readFileSync(path.resolve(__dirname, "..", "..", "..", "..", "prisma", "schema.prisma"), "utf8"),
    );
    const model = schema.models.get("UnitType");
    expect(model).toBeDefined();
    if (!model) return;
    expect(unitTypeColumnsWithoutAValue(model.fields.map((f) => f.name))).toEqual([]);
  });

  it("the export adds only the status a sheet may not set", () => {
    expect(exportHeaders(UNIT_TYPE_SHEET).filter((x) => !HEADERS.includes(x))).toEqual(["Status"]);
  });
});

describe("no money, and this is the sheet where that matters most", () => {
  it("PLANTED: a service charge rate in their file is ignored, not written", async () => {
    /*
     * One cell here is the monthly Owner Service Charge for every unit of the type, every month.
     * The column is not declared, so the reader reports it as ignored and the planned record carries
     * no rate at all.
     */
    const headers = [...HEADERS, "Service charge rate"];
    const file = await writeWorkbook([
      {
        name: UNIT_TYPE_SHEET.title,
        rows: [headers, row({ Name: "2 Bed Deluxe", "Service charge rate": 25 }, headers)],
      },
    ]);
    const read = await readDeclaredRows(UNIT_TYPE_SHEET, file);
    expect(read.ok).toBe(true);
    if (!read.ok) return;

    expect(read.result.ignoredHeaders).toEqual(["Service charge rate"]);
    const plan = await planUnitTypeImport(C, read.result);
    expect(plan.rejected).toBe(0);
    expect(plan.rows[0].create?.serviceChargeRate, "no rate reached the record").toBeNull();
  });
});

describe("create-only on the name", () => {
  it("a clean file plans one create per row", async () => {
    const plan = await planOf([
      row({ Name: "2 Bed Deluxe", Rooms: 2, Bathrooms: 1, "Size (sq m)": 78 }),
      row({ Name: "Studio", Rooms: 1 }),
    ]);
    expect(plan.rejected).toBe(0);
    expect(plan.rows.map((r) => r.create?.name)).toEqual(["2 Bed Deluxe", "Studio"]);
    expect(plan.rows[0].create?.unitSizeSm).toBe(78);
    expect(plan.rows[0].create?.isActive, "a new type is active").toBe(true);
  });

  it("PLANTED: a name this company already uses is rejected, in the catalogue's spelling", async () => {
    seedType({ id: "t1", name: "2 Bed Deluxe" });
    const plan = await planOf([row({ Name: "2 bed   DELUXE" })]);

    expect(plan.rejected).toBe(1);
    expect(plan.rows[0].reasons[0]).toMatch(/already a unit type called "2 Bed Deluxe"/);
  });

  it("another company's catalogue is not this one's", async () => {
    h.db.seed("unitType", { id: "t9", companyId: OTHER, name: "2 Bed Deluxe", isDeleted: false, isActive: true });
    const plan = await planOf([row({ Name: "2 Bed Deluxe" })]);
    expect(plan.rejected).toBe(0);
  });

  it("two rows of one file with one name are caught", async () => {
    const plan = await planOf([row({ Name: "Studio" }), row({ Name: "studio " })]);
    expect(plan.rejected).toBe(1);
    expect(plan.rows[1].reasons[0]).toMatch(/Row 2 of this file has the same name/);
  });

  it("the form's own schema still judges the row", async () => {
    const plan = await planOf([row({ Name: "x".repeat(101) }), row({ Name: "Fine", Rooms: -2 })]);
    expect(plan.rejected).toBe(2);
    expect(plan.rows[0].reasons.join(" ")).toMatch(/^Name: /);
    expect(plan.rows[1].reasons.join(" ")).toMatch(/^Rooms: /);
  });

  it("a row with no name is refused", async () => {
    const plan = await planOf([row({ Rooms: 2 })]);
    expect(plan.rejected).toBe(1);
    expect(plan.rows[0].reasons[0]).toMatch(/^Name is required/);
  });
});

describe("committing a plan", () => {
  it("creates each type, and only the rows that could be used", async () => {
    seedType({ id: "t1", name: "Studio" });
    const plan = await planOf([row({ Name: "Studio" }), row({ Name: "2 Bed Deluxe", Rooms: 2 })]);

    const made = await createPlannedUnitTypes(C, plan);
    expect(made.map((m) => m.name)).toEqual(["2 Bed Deluxe"]);
    expect(made[0].rowNumber).toBe(3);
    expect(await h.db.asGlobalClient.unitType.count({ where: { companyId: C, isDeleted: false } })).toBe(2);
  });
});

describe("the export a company reads before filling in its units sheet", () => {
  it("is the catalogue, by name, with the status as a word", async () => {
    seedType({ id: "t2", name: "Studio", rooms: 1 });
    seedType({ id: "t1", name: "2 Bed Deluxe", rooms: 2, isActive: false });

    const rows = await readUnitTypeExportRows(C);
    expect(rows[0]).toEqual(exportHeaders(UNIT_TYPE_SHEET));
    expect(rows.slice(1).map((r) => r[at("Name")])).toEqual(["2 Bed Deluxe", "Studio"]);
    expect(rows[1][at("Status")]).toBe("Inactive");
    expect(rows[2][at("Status")]).toBe("Active");
  });

  it("searches the name and narrows on status", async () => {
    seedType({ id: "t1", name: "2 Bed Deluxe" });
    seedType({ id: "t2", name: "Studio", isActive: false });

    expect((await readUnitTypeExportRows(C, { search: "stud" })).slice(1).map((r) => r[at("Name")])).toEqual([
      "Studio",
    ]);
    expect((await readUnitTypeExportRows(C, { isActive: true })).slice(1).map((r) => r[at("Name")])).toEqual([
      "2 Bed Deluxe",
    ]);
  });

  it("refuses an isActive that is neither true nor false, and accepts the two it can honour", () => {
    expect(parseUnitTypeExportQuery({ isActive: "maybe" }).ok).toBe(false);
    const parsed = parseUnitTypeExportQuery({ search: " stud ", isActive: "false" });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.filters).toEqual({ search: "stud", isActive: false });
  });

  it("the cap is refused out loud", async () => {
    for (let i = 0; i < 11; i += 1) seedType({ id: `t${i}`, name: `Type ${i}` });
    await expect(readUnitTypeExportRows(C, {}, 10)).rejects.toThrow(UnitTypeExportTooLargeError);
  });
});
