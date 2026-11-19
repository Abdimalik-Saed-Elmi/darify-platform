import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";

import { readSheet, sheetNameFor, writeWorkbook, type CellValue } from "./workbook";

/**
 * THE WORKBOOK MODULE (item Z, ticket 01).
 *
 * The round trip is the test that matters: it writes with the writer and reads with the reader, so
 * neither can be right about a format the other gets wrong. A test that asserted the writer's output
 * against a literal it built itself would pass with both halves broken - which is one of the seven
 * false greens this project has already paid for.
 */

const roundTrip = async (rows: CellValue[][]): Promise<CellValue[][]> => {
  const file = await writeWorkbook([{ name: "Data", rows }]);
  return (await readSheet(file)).rows;
};

describe("the workbook module writes and reads the same file", () => {
  it("round-trips text, numbers, booleans and dates", async () => {
    const date = new Date("2026-03-01T00:00:00.000Z");
    const rows = await roundTrip([
      ["Building name", "Floors", "Head office", "Built on"],
      ["Baraka Apartments", 4, true, date],
    ]);
    expect(rows[0]).toEqual(["Building name", "Floors", "Head office", "Built on"]);
    expect(rows[1][0]).toBe("Baraka Apartments");
    expect(rows[1][1]).toBe(4);
    expect(rows[1][2]).toBe(true);
    expect(rows[1][3]).toBeInstanceOf(Date);
    expect((rows[1][3] as Date).toISOString()).toBe(date.toISOString());
  });

  it("keeps an empty cell in the middle of a row, so a column cannot silently shift left", async () => {
    /*
     * The failure this guards is the worst kind an importer has: a blank Code column means every
     * value after it moves one place, the City lands in State, and the file imports CLEANLY with
     * every building in the wrong town.
     */
    const rows = await roundTrip([
      ["Name", "Code", "City"],
      ["Baraka", null, "Mogadishu"],
    ]);
    expect(rows[1]).toEqual(["Baraka", null, "Mogadishu"]);
  });

  it("drops the trailing emptiness a scrolled-through sheet reports, but keeps the real rows", async () => {
    const file = await writeWorkbook([
      {
        name: "Data",
        rows: [
          ["Name"],
          ["Baraka"],
          [null],
          [null],
        ],
      },
    ]);
    expect((await readSheet(file)).rows).toEqual([["Name"], ["Baraka"]]);
  });

  it("makes a tab name Excel will open", () => {
    expect(sheetNameFor("Buildings")).toBe("Buildings");
    expect(sheetNameFor("Buildings / Units [2026]")).toBe("Buildings Units 2026");
    expect(sheetNameFor("x".repeat(40))).toHaveLength(31);
    expect(sheetNameFor("   ")).toBe("Sheet");
  });

  it("reads a sheet by name, and says so plainly when there is no such sheet", async () => {
    const file = await writeWorkbook([
      { name: "Buildings", rows: [["Name"], ["Baraka"]] },
      { name: "Instructions", rows: [["How to fill this in"]] },
    ]);
    expect((await readSheet(file, "Instructions")).rows).toEqual([["How to fill this in"]]);
    expect((await readSheet(file)).name).toBe("Buildings");
    await expect(readSheet(file, "Tenants")).rejects.toThrow(/no sheet named "Tenants"/);
  });
});

describe("a value a person typed is data, never a formula", () => {
  it("PLANTED: a cell beginning with = comes back as that text, and is not a formula", async () => {
    /*
     * THIS IS THE WHOLE GUARD, so it is measured rather than trusted. exceljs treats only a
     * `{ formula }` object as a formula, so `cell.value = "=1+1"` is a string - but "the library
     * behaves this way" is exactly the kind of belief that turns out to be version-dependent, and
     * the thing it would cost is a company's building list opening as live formulas.
     *
     * Both halves are asserted: the text survives, AND the cell carries no formula. The second is
     * the one that would catch a future library deciding to be clever.
     */
    const file = await writeWorkbook([
      { name: "Data", rows: [["=1+1", "+252615000000", "-5", "@someone", "=cmd|' /c calc'!A0"]] },
    ]);

    const read = await readSheet(file);
    expect(read.rows[0]).toEqual(["=1+1", "+252615000000", "-5", "@someone", "=cmd|' /c calc'!A0"]);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(file);
    const row = workbook.worksheets[0].getRow(1);
    for (let i = 1; i <= 5; i += 1) {
      const cell = row.getCell(i);
      expect(cell.type, `cell ${i} should be a string, not a formula`).toBe(ExcelJS.ValueType.String);
      expect(cell.formula, `cell ${i} should carry no formula`).toBeUndefined();
    }
  });

  it("a phone number keeps its leading plus, because escaping one would corrupt real data", async () => {
    /*
     * The tempting hardening is to prefix a leading =, +, - or @ with an apostrophe. In a .xlsx that
     * buys nothing - a string cell cannot execute - and it costs the phone number of every tenant in
     * Somalia. If a CSV writer ever lands in this module it gets its own escape and its own test;
     * CSV is the format where the risk is real, because Excel parses it on open.
     */
    const rows = await roundTrip([["+252615000000"]]);
    expect(rows[0][0]).toBe("+252615000000");
  });
});

describe("reading a file somebody else kept by hand", () => {
  it("a formula cell reads as the number a person sees, not as an object", async () => {
    const workbook = new ExcelJS.Workbook();
    const ws = workbook.addWorksheet("Data");
    ws.getCell("A1").value = 12;
    ws.getCell("B1").value = 4;
    ws.getCell("C1").value = { formula: "A1+B1", result: 16 } as ExcelJS.CellFormulaValue;
    const file = Buffer.from(await workbook.xlsx.writeBuffer());

    expect((await readSheet(file)).rows[0]).toEqual([12, 4, 16]);
  });

  it("a broken reference reads as its error text, so the Reason can name it", async () => {
    /*
     * A sheet that has had a column deleted is full of #REF!. Reading it as blank would have the
     * importer answer "Building name is required" for a row where the name is visibly there but
     * broken, and the person would go looking in the wrong place.
     */
    const workbook = new ExcelJS.Workbook();
    const ws = workbook.addWorksheet("Data");
    ws.getCell("A1").value = { error: "#REF!" } as ExcelJS.CellErrorValue;
    const file = Buffer.from(await workbook.xlsx.writeBuffer());

    expect((await readSheet(file)).rows[0]).toEqual(["#REF!"]);
  });

  it("a pasted hyperlink and rich text read as the words on the screen", async () => {
    const workbook = new ExcelJS.Workbook();
    const ws = workbook.addWorksheet("Data");
    ws.getCell("A1").value = { text: "ahmed@example.test", hyperlink: "mailto:ahmed@example.test" };
    ws.getCell("B1").value = {
      richText: [{ text: "Baraka " }, { text: "Apartments", font: { bold: true } }],
    } as ExcelJS.CellRichTextValue;
    const file = Buffer.from(await workbook.xlsx.writeBuffer());

    expect((await readSheet(file)).rows[0]).toEqual(["ahmed@example.test", "Baraka Apartments"]);
  });
});

describe("refusals", () => {
  it("a workbook with no sheets is refused rather than written empty", async () => {
    await expect(writeWorkbook([])).rejects.toThrow(/at least one sheet/);
  });

  it("bytes that are not a workbook are refused, not read as an empty sheet", async () => {
    /*
     * An import that answers "0 rows found" for a PDF somebody renamed is an import that will be
     * blamed for losing the data. It must fail loudly at the read.
     */
    await expect(readSheet(Buffer.from("this is not a spreadsheet"))).rejects.toThrow();
  });
});
