import { describe, expect, it } from "vitest";

import { rejectFileName, rejectSheets, REASON_HEADER } from "./reject-file";
import type { SheetDeclaration } from "./sheet-declaration";
import { readSheet, writeWorkbook } from "./workbook";

/**
 * THE FILE THAT COMES BACK (item Z, ticket 03).
 *
 * Every case writes the workbook and reads it again, because what matters is what somebody opens in
 * Excel, not the array that went in.
 */
const SHEET: SheetDeclaration = {
  key: "widgets",
  title: "Widgets",
  area: "core",
  module: null,
  matchKey: "a widget name you already have",
  columns: [{ header: "Widget name", field: "name", kind: "text", required: true, help: "" }],
  excluded: [],
};

const open = async (sheets: ReturnType<typeof rejectSheets>) => {
  const file = await writeWorkbook(sheets);
  return { data: await readSheet(file, "Widgets"), what: await readSheet(file, "What happened") };
};

describe("their whole file comes back, annotated", () => {
  it("their rows in their order, with a Reason column added at the end", async () => {
    const { data } = await open(
      rejectSheets({
        declaration: SHEET,
        headers: ["Widget name", "Count"],
        rows: [
          { rowNumber: 2, cells: ["One", 1], reasons: [] },
          { rowNumber: 3, cells: ["Two", "x"], reasons: ["Count should be a number."] },
        ],
      }),
    );

    const reasonAt = data.rows[0].length - 1;
    expect(data.rows[0]).toEqual(["Widget name", "Count", REASON_HEADER]);
    expect(data.rows[1].slice(0, 2)).toEqual(["One", 1]);
    expect(data.rows[1][reasonAt] ?? null, "a row with nothing wrong has an empty Reason").toBeNull();
    expect(data.rows[2][reasonAt]).toBe("Count should be a number.");
  });

  it("several reasons on one row arrive as one sentence, not as a lost list", async () => {
    const { data } = await open(
      rejectSheets({
        declaration: SHEET,
        headers: ["Widget name"],
        rows: [{ rowNumber: 2, cells: [null], reasons: ["Widget name is required.", "Row 5 has the same name."] }],
      }),
    );
    expect(String(data.rows[1][1])).toBe("Widget name is required. Row 5 has the same name.");
  });

  it("a row with more cells than there are headers keeps every cell it had", async () => {
    /*
     * People paste. A row wider than the header row must not lose its last cell on the way back, or
     * they will fix the file against a copy that quietly dropped something.
     */
    const { data } = await open(
      rejectSheets({
        declaration: SHEET,
        headers: ["Widget name"],
        rows: [{ rowNumber: 2, cells: ["One", "stray", "another"], reasons: ["Something."] }],
      }),
    );
    expect(data.rows[1].slice(0, 3)).toEqual(["One", "stray", "another"]);
    expect(data.rows[1][3]).toBe("Something.");
  });

  it("says in words that nothing was created, and what to do next", async () => {
    const { what } = await open(
      rejectSheets({
        declaration: SHEET,
        headers: ["Widget name"],
        rows: [
          { rowNumber: 2, cells: ["One"], reasons: [] },
          { rowNumber: 3, cells: [null], reasons: ["Widget name is required."] },
        ],
      }),
    );
    const text = what.rows.flat().join("\n");
    expect(text).toMatch(/2 rows were read, and 1 of them cannot be used/);
    expect(text).toMatch(/NOTHING WAS CREATED/);
    expect(text, "and that they can upload this very file again").toMatch(/upload this file again/);
    expect(text).toMatch(/Reason column.*ignored on the way in/s);
  });

  it("a file-level refusal is explained instead of a row list nobody can act on", async () => {
    const { what, data } = await open(
      rejectSheets({
        declaration: SHEET,
        headers: [],
        rows: [],
        refusal: { code: "MISSING_COLUMN", message: 'The file has no "Widget name" column.' },
      }),
    );
    expect(what.rows.flat().join("\n")).toMatch(/no row was even looked at[\s\S]*no "Widget name" column/);
    expect(data.rows[0]).toEqual([REASON_HEADER]);
  });

  it("ignored columns are named, because one of them is usually a misspelling", async () => {
    const { what } = await open(
      rejectSheets({
        declaration: SHEET,
        headers: ["Widget name", "Widgit nmae"],
        rows: [{ rowNumber: 2, cells: ["One", "x"], reasons: [] }],
        ignoredHeaders: ["Widgit nmae"],
      }),
    );
    const text = what.rows.flat().join("\n");
    expect(text).toMatch(/These columns were ignored/);
    expect(text).toMatch(/Widgit nmae/);
    expect(text).toMatch(/misspelling/);
  });

  it("the file says what it is in a downloads folder", () => {
    expect(rejectFileName("buildings", new Date("2026-11-20T09:00:00.000Z"))).toBe("rejects-buildings-2026-11-20.xlsx");
  });
});
