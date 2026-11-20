import { describe, expect, it } from "vitest";

import {
  exportHeaders,
  MAX_IMPORT_ROWS,
  normaliseName,
  headerLookup,
  importColumns,
  instructionRows,
  normaliseHeader,
  templateFileName,
  templateHeaders,
  templateSheets,
  type SheetDeclaration,
} from "./sheet-declaration";
import { readSheet, writeWorkbook } from "./workbook";

/**
 * ONE DECLARATION, THREE OUTPUTS (item Z, ticket 01).
 *
 * The declaration below is a fixture, not the buildings one: these are the engine's rules, and a
 * test that read the real declaration would change meaning every time a column was added to it.
 * The real declarations are checked by sheet-registry.test.ts.
 */
const SAMPLE: SheetDeclaration = {
  key: "widgets",
  title: "Widgets",
  area: "core",
  module: null,
  matchKey: "a widget name you already have",
  columns: [
    { header: "Widget name", field: "name", kind: "text", required: true, aliases: ["name", "widget"], help: "What you call it.", example: "Big one" },
    { header: "Count", field: "count", kind: "integer", help: "A whole number.", example: 3 },
    { header: "Kind", field: "kind", kind: "enum", values: ["RED", "BLUE"], help: "", example: "RED" },
    { header: "Value", field: "value", kind: "decimal", help: "", money: true, exportOnly: true },
  ],
  excluded: [{ field: "secret", because: "Nobody types this in." }],
};

describe("the three outputs come from the one declaration", () => {
  it("the template offers the columns a person may fill in, and not the export-only ones", () => {
    expect(templateHeaders(SAMPLE)).toEqual(["Widget name", "Count", "Kind"]);
    expect(importColumns(SAMPLE).map((c) => c.field)).toEqual(["name", "count", "kind"]);
  });

  it("the export shows every column, including the one an import may not set", () => {
    expect(exportHeaders(SAMPLE)).toEqual(["Widget name", "Count", "Kind", "Value"]);
  });

  it("PLANTED: adding a column to the declaration moves the template and the export together", () => {
    /*
     * THE JOIN. This is the claim the whole engine rests on - "template, export and validator
     * generated from one column declaration" - so it is measured on a changed declaration rather
     * than asserted about a fixed one. If the template ever grew its own list of headers, this is
     * the case that would catch it.
     */
    const grown: SheetDeclaration = {
      ...SAMPLE,
      columns: [...SAMPLE.columns, { header: "Colour", field: "colour", kind: "text", help: "" }],
    };
    expect(templateHeaders(grown)).toContain("Colour");
    expect(exportHeaders(grown)).toContain("Colour");
    expect(headerLookup(grown).get("colour")?.field).toBe("colour");
  });

  it("a header is matched however a person capitalised or spaced it, and by its aliases", () => {
    const lookup = headerLookup(SAMPLE);
    expect(lookup.get(normaliseHeader("  WIDGET   NAME "))?.field).toBe("name");
    expect(lookup.get("widget")?.field).toBe("name");
    expect(lookup.get("name")?.field).toBe("name");
    // The export-only column is not offered to an import, by alias or by header.
    expect(lookup.has("value")).toBe(false);
  });

  it("PLANTED: a heading folds punctuation, so a file that imported last month still imports", () => {
    /*
     * The import this engine replaces folded whitespace, underscores, dots, slashes and hyphens into
     * one space when matching a heading, so `id_number`, `id-number` and `ID Number` were one
     * column. Anything narrower here rejects files people already have.
     */
    const lookup = headerLookup(SAMPLE);
    for (const written of ["widget_name", "widget-name", "Widget.Name", "WIDGET / NAME"]) {
      expect(lookup.get(normaliseHeader(written))?.field, written).toBe("name");
    }
  });

  it("PLANTED: a VALUE does not fold punctuation, because two doors are two doors", () => {
    /*
     * The counterpart, and the reason these are two functions rather than one. Every match rule in
     * the engine compares values with `normaliseName`: a create-only import that folded hyphens
     * would read unit "A-101" and unit "A 101" as the same unit and refuse a real one as a
     * duplicate. They were briefly one function, which is how that nearly happened.
     */
    expect(normaliseName("A-101")).not.toBe(normaliseName("A 101"));
    expect(normaliseHeader("A-101"), "a heading would fold them, and that is the difference").toBe(
      normaliseHeader("A 101"),
    );
    // What a value comparison DOES ignore: case, and runs of spaces.
    expect(normaliseName("  Baraka   APARTMENTS ")).toBe(normaliseName("baraka apartments"));
  });

  it("the file name is the one a person will find again in their downloads folder", () => {
    expect(templateFileName(SAMPLE)).toBe("widgets-template.xlsx");
  });
});

describe("the instructions tab says the two things that otherwise surprise people", () => {
  const text = () => instructionRows(SAMPLE).flat().filter((c): c is string => typeof c === "string").join("\n");

  it("that a matching row is rejected and not updated, naming what it is matched on", () => {
    expect(text()).toContain("a widget name you already have");
    expect(text()).toMatch(/rejected, not updated/);
  });

  it("that one bad row rejects the whole file", () => {
    expect(text()).toMatch(/If any row is wrong, NOTHING is created/);
  });

  it("PLANTED: and the row cap, with the number that is actually enforced", () => {
    /*
     * Ticket 03 asked for the cap to be said in the instructions sheet and it was not - a review
     * caught that. The number is read from the constant the reader enforces, so the sheet cannot
     * promise 2,000 while the reader refuses at 500.
     */
    expect(text()).toMatch(new RegExp(`up to ${MAX_IMPORT_ROWS} rows`));
  });

  it("what each column is for, including whether it is required", () => {
    const rows = instructionRows(SAMPLE);
    const header = rows.findIndex((r) => r[0] === "Column");
    expect(header).toBeGreaterThan(0);
    const widget = rows.slice(header + 1).find((r) => r[0] === "Widget name");
    expect(widget).toEqual(["Widget name", "Yes", "text", "What you call it."]);
    const kind = rows.slice(header + 1).find((r) => r[0] === "Kind");
    expect(kind?.[1]).toBe("No");
    expect(kind?.[2]).toBe("one of: RED, BLUE");
    // The export-only column has no line, because there is nothing for a person to do about it.
    expect(rows.slice(header + 1).some((r) => r[0] === "Value")).toBe(false);
  });
});

describe("the template as a file", () => {
  it("opens as two tabs: the one to fill in, then the instructions", async () => {
    const file = await writeWorkbook(templateSheets(SAMPLE));
    const data = await readSheet(file);
    const instructions = await readSheet(file, "Instructions");

    expect(data.name).toBe("Widgets");
    expect(data.rows[0]).toEqual(["Widget name", "Count", "Kind"]);
    expect(data.rows[1]).toEqual(["Big one", 3, "RED"]);
    expect(instructions.rows[0][0]).toBe("How to fill in the Widgets sheet");
  });

  it("a column with no example leaves an empty cell rather than shifting the row", async () => {
    const sparse: SheetDeclaration = {
      ...SAMPLE,
      columns: [SAMPLE.columns[0], { header: "Code", field: "code", kind: "text", help: "" }, SAMPLE.columns[1]],
    };
    const file = await writeWorkbook(templateSheets(sparse));
    const data = await readSheet(file);
    expect(data.rows[0]).toEqual(["Widget name", "Code", "Count"]);
    expect(data.rows[1]).toEqual(["Big one", null, 3]);
  });
});
