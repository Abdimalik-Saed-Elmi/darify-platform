import ExcelJS from "exceljs";

/**
 * THE ONE PLACE A SPREADSHEET LIBRARY IS IMPORTED (item Z, ticket 01).
 *
 * Machinery with no business meaning, so it is kernel (KERNEL-SPLIT-design.md section 2). Nothing
 * above it knows which library is underneath, which is the point: the web app currently carries TWO
 * (`xlsx@0.18.5` and `exceljs@4.4.0`) and nine export writers between them, no two alike
 * (docs/questions/b23/EXCEL-INVENTORY.md section 2).
 *
 * WHY exceljs AND NOT xlsx. The engine parses files that people upload, so the choice has a
 * security side and not only a taste side. `xlsx` on npm is the abandoned SheetJS line: the project
 * moved to its own CDN and the npm package no longer receives the fixes. `exceljs` is maintained on
 * npm, writes a real `.xlsx` (not an HTML table with a spreadsheet extension), and can stream a
 * large sheet out through `stream.xlsx.WorkbookWriter`, which ticket 11 needs for the SMS export.
 * Pinned exact, because an engine whose output depends on a patch release is not an engine.
 */

/** What a cell may hold. `null` is an empty cell, and stays distinguishable from the empty string. */
export type CellValue = string | number | boolean | Date | null;

export interface SheetToWrite {
  /** The tab name a person sees. Excel refuses some characters; `sheetNameFor` makes one safe. */
  name: string;
  /** Row 1 first. Rows need not be the same length; short rows simply end. */
  rows: readonly (readonly CellValue[])[];
  /** Per-column width in characters, applied left to right. Cosmetic, and worth it on a template. */
  columnWidths?: readonly number[];
  /** Freeze row 1, so the headers stay visible while someone fills in 400 rows. */
  freezeHeader?: boolean;
}

/**
 * Excel refuses `: \ / ? * [ ]` in a tab name and cuts it at 31 characters. A template that fails to
 * open because a Module was renamed is not a failure anyone would guess from the message, so the
 * name is made safe here rather than trusted.
 */
export function sheetNameFor(name: string): string {
  const cleaned = name.replace(/[:\/?*[\]]/g, " ").replace(/\s+/g, " ").trim();
  return (cleaned || "Sheet").slice(0, 31);
}

/**
 * A user's value is written as DATA, never as a formula. exceljs only treats `{ formula }` objects
 * as formulas, so a plain string is a string whatever it begins with - and `workbook.test.ts`
 * holds that down rather than trusting it, because it is the whole guard.
 *
 * Note what is deliberately NOT done: a leading `=`, `+`, `-` or `@` is not escaped with an
 * apostrophe. In a `.xlsx` a string cell cannot execute, and `+252615000000` is a phone number this
 * company's tenants actually have. Mangling it to `'+252615000000` would corrupt real data to
 * prevent a thing that cannot happen in this format. CSV is the format where a leading `=` is a
 * live risk, and when a CSV writer lands here it gets its own escape and its own test.
 */
function putCell(cell: ExcelJS.Cell, value: CellValue): void {
  if (value === null || value === undefined) return;
  if (value instanceof Date) {
    cell.value = value;
    return;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    cell.value = value;
    return;
  }
  cell.value = String(value);
}

/** Render sheets to the bytes of an `.xlsx` file. */
export async function writeWorkbook(sheets: readonly SheetToWrite[]): Promise<Buffer> {
  if (sheets.length === 0) throw new Error("A workbook needs at least one sheet");
  const workbook = new ExcelJS.Workbook();
  workbook.created = new Date();
  for (const sheet of sheets) {
    const ws = workbook.addWorksheet(sheetNameFor(sheet.name));
    sheet.rows.forEach((row, rowIndex) => {
      const target = ws.getRow(rowIndex + 1);
      row.forEach((value, colIndex) => putCell(target.getCell(colIndex + 1), value));
      target.commit();
    });
    if (sheet.columnWidths) {
      sheet.columnWidths.forEach((width, i) => {
        ws.getColumn(i + 1).width = width;
      });
    }
    if (sheet.freezeHeader && sheet.rows.length > 0) {
      ws.views = [{ state: "frozen", ySplit: 1 }];
      ws.getRow(1).font = { bold: true };
    }
  }
  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out);
}

/**
 * What a cell in a file somebody else made reads as.
 *
 * A sheet people have been keeping by hand is full of things a plain value reader would turn into
 * `[object Object]`: a formula with its cached result, a hyperlink, rich text from a paste, a
 * `#REF!` left over from a deleted column. Each is given the reading a human looking at the screen
 * would give it, and `#REF!` is kept AS TEXT so the row's Reason can name it instead of saying
 * "required".
 */
function readCell(value: ExcelJS.CellValue): CellValue {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "object") {
    // Through `unknown`: exceljs's cell union includes a shared-formula shape with no index
    // signature, so a direct cast is rejected. The shapes are probed by key below either way.
    const v = value as unknown as Record<string, unknown>;
    if ("error" in v && typeof v.error === "string") return v.error;
    if ("result" in v) return readCell(v.result as ExcelJS.CellValue);
    if ("formula" in v || "sharedFormula" in v) return null;
    if ("richText" in v && Array.isArray(v.richText)) {
      return (v.richText as { text?: string }[]).map((part) => part.text ?? "").join("");
    }
    if ("text" in v && typeof v.text === "string") return v.text;
    if ("hyperlink" in v && typeof v.hyperlink === "string") return v.hyperlink;
  }
  return null;
}

export interface ReadSheet {
  name: string;
  /** Row 1 first, trailing empty cells trimmed. A row that is entirely empty is dropped. */
  rows: CellValue[][];
}

/**
 * Read one sheet of an uploaded file - the first by default, or the one named.
 *
 * Trailing empty cells are trimmed, and empty rows at the END of the sheet are dropped, because a
 * sheet somebody has scrolled through reports a used range far below the last real row and an import
 * that reports "900 rows, 880 of them blank" has already lost the person's trust.
 *
 * An empty row in the MIDDLE is kept here, as an empty row, so a reader can still see that row 7 of
 * their file was blank. Dropping those is the importer's business, not this one's
 * (`read-rows.ts` skips them when it maps rows to records). This paragraph said "wholly empty rows
 * are dropped" before a review pointed out the code only pops trailing ones.
 */
export async function readSheet(data: Buffer | ArrayBuffer, sheetName?: string): Promise<ReadSheet> {
  const workbook = new ExcelJS.Workbook();
  // exceljs ships its own Buffer typing, which no longer lines up with node's. The call takes
  // exactly these bytes, so the parameter type is borrowed from the function rather than guessed.
  await workbook.xlsx.load(data as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const ws = sheetName ? workbook.getWorksheet(sheetNameFor(sheetName)) : workbook.worksheets[0];
  if (!ws) {
    throw new Error(sheetName ? `The file has no sheet named "${sheetName}"` : "The file has no sheets");
  }
  const rows: CellValue[][] = [];
  ws.eachRow({ includeEmpty: true }, (row) => {
    // `row.values` is 1-based with a hole at index 0, and HOLES where cells are empty. `.map` skips
    // a hole, which left `undefined` in place of an empty cell and made a blank Code column read as
    // a missing one - the failure that shifts every later column left and imports every building
    // into the wrong town. Indexing explicitly turns a hole into null, which is a value.
    const values = Array.isArray(row.values) ? (row.values as ExcelJS.CellValue[]) : [];
    const cells: CellValue[] = [];
    for (let i = 1; i < values.length; i += 1) cells.push(readCell(values[i]));
    while (cells.length > 0 && (cells[cells.length - 1] === null || cells[cells.length - 1] === "")) cells.pop();
    rows.push(cells);
  });
  while (rows.length > 0 && rows[rows.length - 1].length === 0) rows.pop();
  return { name: ws.name, rows };
}
