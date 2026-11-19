import { describe, expect, it } from "vitest";

import { MAX_IMPORT_ROWS, readDeclaredRows } from "./read-rows";
import type { SheetDeclaration } from "./sheet-declaration";
import { writeWorkbook, type CellValue } from "./workbook";

/**
 * READING A FILLED-IN FILE (item Z, ticket 03).
 *
 * A fixture declaration again, not the buildings one: these are the reader's rules. Every file is
 * built with the real writer, so the reader is never tested against bytes a test invented.
 */
const SHEET: SheetDeclaration = {
  key: "widgets",
  title: "Widgets",
  area: "core",
  module: null,
  matchKey: "a widget name you already have",
  columns: [
    { header: "Widget name", field: "name", kind: "text", required: true, aliases: ["name"], help: "" },
    { header: "Count", field: "count", kind: "integer", aliases: ["how many"], help: "" },
    { header: "Weight", field: "weight", kind: "decimal", help: "" },
    { header: "Kind", field: "kind", kind: "enum", values: ["RED", "BLUE", "MIXED_USE"], help: "" },
    { header: "In use", field: "inUse", kind: "boolean", help: "" },
    { header: "Bought on", field: "boughtOn", kind: "date", help: "" },
    { header: "Value", field: "value", kind: "decimal", help: "", money: true, exportOnly: true },
  ],
  excluded: [],
};

const fileOf = async (rows: CellValue[][], name = "Widgets") =>
  writeWorkbook([{ name, rows }]);

const read = async (rows: CellValue[][], name?: string) => readDeclaredRows(SHEET, await fileOf(rows, name));

const HEAD = ["Widget name", "Count", "Weight", "Kind", "In use", "Bought on"];

describe("a file that can be read", () => {
  it("reads each row into the declaration's fields, numbered as Excel numbers them", async () => {
    const out = await read([HEAD, ["Big one", 3, 1.5, "RED", "yes", "2026-03-01"]]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;

    const [row] = out.result.rows;
    expect(row.rowNumber, "the header is row 1, so the first record is row 2").toBe(2);
    expect(row.reasons).toEqual([]);
    expect(row.values.name).toBe("Big one");
    expect(row.values.count).toBe(3);
    expect(row.values.weight).toBe(1.5);
    expect(row.values.kind).toBe("RED");
    expect(row.values.inUse).toBe(true);
    expect((row.values.boughtOn as Date).toISOString()).toBe("2026-03-01T00:00:00.000Z");
  });

  it("matches headers by alias, case and spacing, and keeps the columns in their own places", async () => {
    const out = await read([["  HOW   MANY ", "name"], [7, "Big one"]]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.rows[0].values).toMatchObject({ name: "Big one", count: 7 });
  });

  it("a column the person left out is simply absent, not an error", async () => {
    const out = await read([["Widget name"], ["Big one"]]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.rows[0].reasons).toEqual([]);
    expect(out.result.rows[0].values.count).toBeUndefined();
  });

  it("a column nobody declared is ignored, and said so rather than silently dropped", async () => {
    const out = await read([[...HEAD, "Favourite colour"], ["Big one", 1, 1, "RED", "no", "2026-03-01", "green"]]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.ignoredHeaders).toEqual(["Favourite colour"]);
    expect(out.result.rows[0].reasons).toEqual([]);
  });

  it("an export-only column is not read back in, even when the export put it there", async () => {
    /*
     * This is what makes the round trip safe: a company exports, edits and re-uploads, and the
     * computed columns the export added cannot write anything.
     */
    const out = await read([[...HEAD, "Value"], ["Big one", 1, 1, "RED", "no", "2026-03-01", 999]]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.rows[0].values.value).toBeUndefined();
    expect(out.result.ignoredHeaders).toEqual(["Value"]);
  });

  it("blank rows in the middle of a file are skipped, not read as empty records", async () => {
    const out = await read([HEAD, ["One", 1, 1, "RED", "no", "2026-03-01"], [null], ["Two", 2, 2, "BLUE", "no", "2026-03-02"]]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.rows.map((r) => r.values.name)).toEqual(["One", "Two"]);
  });

  it("reads the right tab when the file has several, and falls back to the first when renamed", async () => {
    const twoTabs = await writeWorkbook([
      { name: "Instructions", rows: [["How to fill this in"]] },
      { name: "Widgets", rows: [HEAD, ["Big one", 1, 1, "RED", "no", "2026-03-01"]] },
    ]);
    const out = await readDeclaredRows(SHEET, twoTabs);
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.result.rows[0].values.name).toBe("Big one");

    const renamed = await read([HEAD, ["Big one", 1, 1, "RED", "no", "2026-03-01"]], "My list");
    expect(renamed.ok).toBe(true);
    if (renamed.ok) expect(renamed.result.rows[0].values.name).toBe("Big one");
  });
});

describe("row reasons: this row cannot be used, and here is why in words", () => {
  const reasonsFor = async (cells: CellValue[]) => {
    const out = await read([HEAD, cells]);
    if (!out.ok) throw new Error(`expected a readable file, got ${out.refusal.code}`);
    return out.result.rows[0].reasons;
  };

  it("a required value that is missing names the column the person sees", async () => {
    expect(await reasonsFor([null, 1, 1, "RED", "no", "2026-03-01"])).toEqual([
      "Widget name is required, and this row has none.",
    ]);
  });

  it("a number that is not a number, and a whole number that is not whole", async () => {
    expect((await reasonsFor(["One", "four", 1, "RED", "no", "2026-03-01"]))[0]).toMatch(/Count should be a number.*"four"/);
    expect((await reasonsFor(["One", 4.5, 1, "RED", "no", "2026-03-01"]))[0]).toMatch(/Count should be a whole number/);
    // A decimal column is content with 4.5, so the rule above is about the kind and not about dots.
    expect(await reasonsFor(["One", 4, 4.5, "RED", "no", "2026-03-01"])).toEqual([]);
  });

  it("a number typed the way people type numbers is still a number", async () => {
    const out = await read([HEAD, ["One", " 1 200 ", "1,5", "RED", "no", "2026-03-01"]]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.rows[0].values.count).toBe(1200);
    expect(out.result.rows[0].reasons).toEqual([]);
  });

  it("an enum takes the words a person would write, and lists the choices when it cannot", async () => {
    const ok = await read([["Widget name", "Kind"], ["One", "mixed use"], ["Two", "Red"]]);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.result.rows.map((r) => r.values.kind)).toEqual(["MIXED_USE", "RED"]);

    expect((await reasonsFor(["One", 1, 1, "GREEN", "no", "2026-03-01"]))[0]).toMatch(
      /Kind should be one of RED, BLUE, MIXED_USE, and this row has "GREEN"/,
    );
  });

  it("PLANTED: a date typed as 03/04/2026 is refused rather than guessed at", async () => {
    /*
     * Half the world reads that as 3 April and half as 4 March. An importer that picks one puts a
     * date nobody typed into a record nobody will check again. The reason says exactly what to do.
     */
    const reasons = await reasonsFor(["One", 1, 1, "RED", "no", "03/04/2026"]);
    expect(reasons[0]).toMatch(/Bought on should be a date/);
    expect(reasons[0], "it must say what IS accepted, not only what is not").toMatch(/2026-03-01/);
  });

  it("a real date cell is taken as it is, because Excel already knows what it means", async () => {
    const date = new Date("2026-03-01T00:00:00.000Z");
    const out = await read([HEAD, ["One", 1, 1, "RED", "no", date]]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.rows[0].reasons).toEqual([]);
    expect((out.result.rows[0].values.boughtOn as Date).toISOString()).toBe(date.toISOString());
  });

  it("a broken formula says #REF! back, instead of saying the value is missing", async () => {
    const reasons = await reasonsFor(["One", "#REF!", 1, "RED", "no", "2026-03-01"]);
    expect(reasons[0]).toMatch(/Count holds a broken formula \(#REF!\)/);
  });

  it("yes, no, true, false, 1 and 0 all mean what they look like", async () => {
    const out = await read([
      ["Widget name", "In use"],
      ["a", "Yes"],
      ["b", "NO"],
      ["c", "true"],
      ["d", 0],
      ["e", "maybe"],
    ]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.rows.map((r) => r.values.inUse)).toEqual([true, false, true, false, undefined]);
    expect(out.result.rows[4].reasons[0]).toMatch(/In use should say yes or no/);
  });

  it("every reason in a row is collected, so one upload tells them everything", async () => {
    const reasons = await reasonsFor([null, "four", 1, "GREEN", "maybe", "03/04/2026"]);
    expect(reasons).toHaveLength(5);
  });
});

describe("file refusals: nothing could be read, so nothing was validated", () => {
  const refusalOf = async (rows: CellValue[][]) => {
    const out = await readDeclaredRows(SHEET, await fileOf(rows));
    if (out.ok) throw new Error("expected a refusal");
    return out.refusal;
  };

  it("bytes that are not a spreadsheet", async () => {
    const out = await readDeclaredRows(SHEET, Buffer.from("this is a PDF, honestly"));
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.refusal.code).toBe("NOT_A_SPREADSHEET");
  });

  it("PLANTED: a missing required column refuses the FILE and validates no rows", async () => {
    /*
     * The alternative - validating anyway - answers "Widget name is required" for all four hundred
     * rows of a file whose names are all present under a heading this sheet does not know. Four
     * hundred confident reasons, every one of them wrong.
     */
    const refusal = await refusalOf([["Count", "Kind"], [1, "RED"], [2, "BLUE"]]);
    expect(refusal.code).toBe("MISSING_COLUMN");
    expect(refusal.message).toMatch(/no "Widget name" column/);
  });

  it("two columns with the same heading, because which one wins would be a guess", async () => {
    const refusal = await refusalOf([["Widget name", "Name"], ["One", "Two"]]);
    expect(refusal.code).toBe("DUPLICATE_COLUMN");
  });

  it("headings with nothing under them says so, rather than reporting nothing created", async () => {
    expect((await refusalOf([HEAD])).code).toBe("NO_ROWS");
    expect((await refusalOf([HEAD, [null, null]])).code).toBe("NO_ROWS");
  });

  it("a file past the row cap is refused with the count and the cap in the words", async () => {
    const rows: CellValue[][] = [["Widget name"]];
    for (let i = 0; i < 6; i += 1) rows.push([`Widget ${i}`]);
    const out = await readDeclaredRows(SHEET, await fileOf(rows), { maxRows: 5 });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.refusal.code).toBe("TOO_MANY_ROWS");
    expect(out.refusal.message).toMatch(/has 6 rows, and 5 is the most/);
  });

  it("the cap it uses by default is the declared one", () => {
    expect(MAX_IMPORT_ROWS).toBe(2_000);
  });
});
