import type { CellValue, SheetToWrite } from "./workbook";

/**
 * ONE COLUMN DECLARATION PER ENTITY (item Z, ticket 01).
 *
 * The owner's words: "template, export and validator generated from one column declaration per
 * entity". So a column is described HERE, once, and the three things that need to know about it read
 * it rather than each holding their own copy. Today the nearest thing to a template in the whole
 * system is an alias table hardcoded inside a React dialog, which the person filling in the sheet
 * has never seen (docs/questions/b23/EXCEL-INVENTORY.md section 1).
 *
 * This file is machinery - it knows nothing about buildings - so it is kernel. The declarations
 * themselves live with the area that owns the entity, and the registry that lists them is
 * platform's (src/areas/platform/excel/sheet-registry.ts).
 */

/** How a cell is read, and what the Reason says when it cannot be. */
export type ColumnKind = "text" | "integer" | "decimal" | "date" | "enum" | "boolean" | "reference";

/**
 * The switched Modules, as literals rather than an import: kernel is read by every area and may not
 * import platform's SwitchedModule. sheet-registry.test.ts joins the two lists so they cannot drift
 * apart - the project's rule after a copied constant diverged from its original.
 */
export type DeclarationModule = "sales" | "assoc";

export interface SheetColumn {
  /** The header in row 1, as a person reads it. */
  header: string;
  /** The field it fills. */
  field: string;
  kind: ColumnKind;
  /** A row without this is rejected. */
  required?: true;
  /** Other headers accepted on a file somebody else made. Matched case- and space-insensitively. */
  aliases?: readonly string[];
  /** The line this column gets on the Instructions sheet. Written for the person, not for us. */
  help: string;
  /** For an enum column: what a person may type. */
  values?: readonly string[];
  /** The cell this column gets in the example row. */
  example?: CellValue;
  /**
   * This column is an amount of money. **No import column may carry this in v1** - the owner's
   * ruling: no payments, invoices, journal entries or leases through Excel. The test in
   * sheet-registry.test.ts enumerates every declaration and fails if an importable column is marked
   * money, so the rule is a mechanism and not a memory.
   */
  money?: true;
  /**
   * Shown on the way out, never read on the way in: a figure the system computed, or money. The
   * export shows what the screen shows and never recomputes money, and an import may not set it.
   */
  exportOnly?: true;
}

export interface SheetDeclaration {
  /** A slug: "buildings". The URL and the file name are built from it. */
  key: string;
  /** What a person calls them. The tab name. */
  title: string;
  /** The area that owns the entity (src/architecture/areas.ts). */
  area: string;
  /**
   * The switched Module this entity sits behind, or null when it is always on.
   *
   * Most of what item Z imports is pm, and **pm has no switch**: it is on for every Company
   * (ADR-027, and src/middlewares/module-switch.ts says so in as many words). So "off means gone
   * covers templates too" bites on assoc and sales - the quota basis, the plots - and a test
   * asserting that a BUILDINGS template disappears when a module is off could never fail. That is
   * why this field exists and why the drift test reads it.
   */
  module: DeclarationModule | null;
  /**
   * The natural key a create-only import matches on, in a sentence a person reads when their row is
   * rejected. Create-only is the owner's ruling: a row matching an existing record is rejected,
   * never merged and never updated, so an import cannot overwrite a figure somebody typed.
   */
  matchKey: string;
  columns: readonly SheetColumn[];
  /**
   * Fewer rows than `MAX_IMPORT_ROWS`, when this sheet's rows cost more than the others'.
   *
   * One sheet needs it: owners. Creating an owner login hashes a password with bcrypt, which takes
   * about a sixth of a second each and cannot be made parallel - a 2000-row file would hold the
   * request for five minutes hashing passwords nobody will ever be told. The alternative was one
   * shared hash for every owner in a file, which is a security decision taken to save typing, or a
   * cheaper cost factor, which is a security decision taken by a spreadsheet. A smaller file is
   * neither.
   *
   * It is a DECLARATION rather than a number in the importer so the Instructions tab says the
   * sheet's own limit: the number a person reads before they paste and the number enforced on the
   * way in must be one number, which is why MAX_IMPORT_ROWS lives in this file at all.
   */
  maxRows?: number;
  /**
   * Every field the form accepts and this sheet does NOT, with the reason. An exclusion that is
   * written down is a decision; an exclusion that is merely absent is an oversight, and six months
   * from now nobody can tell which a missing column was.
   */
  excluded: readonly { field: string; because: string }[];
}

/**
 * The most rows one upload may carry.
 *
 * It lives here, beside the template, because the TEMPLATE has to say it: a person who pastes five
 * thousand rows into a file should read the limit before they upload, not after. `read-rows.ts`
 * enforces it and re-exports this constant, so the number said in the instructions and the number
 * enforced on the way in cannot be two numbers.
 */
export const MAX_IMPORT_ROWS = 2_000;

/**
 * How a HEADING is compared: lower-cased, with runs of whitespace, underscores, dots, slashes and
 * hyphens all read as one space.
 *
 * Deliberately looser than `normaliseName` below, and it has to be: the tenant import that this
 * engine replaces folded exactly these characters, so `id_number`, `id-number` and `ID Number` were
 * all one heading. Anything narrower would reject files that imported last month.
 */
export function normaliseHeader(header: string): string {
  return header.replace(/[\s_./-]+/g, " ").trim().toLowerCase();
}

/**
 * How a VALUE is compared: lower-cased, runs of whitespace collapsed, trimmed. Nothing else.
 *
 * This is the comparison behind every match rule - a building name, a unit number - and it must NOT
 * fold punctuation the way a heading does. Unit "A-101" and unit "A 101" are two different doors,
 * and a create-only import that treated them as one would refuse a real unit as a duplicate. The
 * two functions were briefly one, which is how that nearly happened.
 */
export function normaliseName(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

/** The rows this sheet takes, which is the engine's limit unless the sheet asks for less. */
export function maxRowsFor(declaration: SheetDeclaration): number {
  return declaration.maxRows && declaration.maxRows < MAX_IMPORT_ROWS ? declaration.maxRows : MAX_IMPORT_ROWS;
}

/** The columns a person may fill in: everything except the export-only ones. */
export function importColumns(declaration: SheetDeclaration): readonly SheetColumn[] {
  return declaration.columns.filter((c) => !c.exportOnly);
}

/** Row 1 of the template. */
export function templateHeaders(declaration: SheetDeclaration): string[] {
  return importColumns(declaration).map((c) => c.header);
}

/** Row 1 of an export: every column, including what a person may not set. */
export function exportHeaders(declaration: SheetDeclaration): string[] {
  return declaration.columns.map((c) => c.header);
}

/**
 * Header (or alias) to column, for reading a file somebody else made. Headers are normalised, so
 * "Full Name", "full name" and "FULL  NAME" are one key.
 */
export function headerLookup(declaration: SheetDeclaration): Map<string, SheetColumn> {
  const lookup = new Map<string, SheetColumn>();
  for (const column of importColumns(declaration)) {
    for (const name of [column.header, ...(column.aliases ?? [])]) {
      lookup.set(normaliseHeader(name), column);
    }
  }
  return lookup;
}

function kindInWords(column: SheetColumn): string {
  switch (column.kind) {
    case "integer":
      return "a whole number";
    case "decimal":
      return "a number";
    case "date":
      return "a date";
    case "boolean":
      return "yes or no";
    case "enum":
      return "one of: " + (column.values ?? []).join(", ");
    case "reference":
      return "the name of something that already exists";
    default:
      return "text";
  }
}

/**
 * The Instructions tab. It carries what the columns mean, and the two things that otherwise surprise
 * people: that a row matching an existing record is REJECTED rather than updated, and that one bad
 * row rejects the whole file.
 */
export function instructionRows(declaration: SheetDeclaration): CellValue[][] {
  const maxRows = maxRowsFor(declaration);
  const rows: CellValue[][] = [
    ["How to fill in the " + declaration.title + " sheet"],
    [],
    ["This file creates new records only."],
    ["A row that matches " + declaration.matchKey + " is rejected, not updated. Nothing you have"],
    ["already typed into the system can be overwritten by this file."],
    [],
    ["If any row is wrong, NOTHING is created. You get this file back with a Reason column,"],
    ["you fix those rows, and you upload it again."],
    [],
    ["Do not rename, reorder or delete the columns on the other tab. Extra columns are ignored."],
    [],
    [`One file may carry up to ${maxRows} rows. If you have more than that, split the file`],
    ["and upload the parts."],
    [],
    ["Column", "Required", "What goes in it", "Notes"],
  ];
  for (const column of importColumns(declaration)) {
    rows.push([column.header, column.required ? "Yes" : "No", kindInWords(column), column.help]);
  }
  return rows;
}

/** The example row, which doubles as the shape a person copies. */
function exampleRow(declaration: SheetDeclaration): CellValue[] {
  return importColumns(declaration).map((c) => c.example ?? null);
}

/**
 * The template: the sheet to fill in, then the instructions. The data tab is first because that is
 * the one a person needs, and an example row is included because an empty grid under a header is
 * the thing people guess wrong at.
 */
export function templateSheets(declaration: SheetDeclaration): SheetToWrite[] {
  const headers = templateHeaders(declaration);
  return [
    {
      name: declaration.title,
      rows: [headers, exampleRow(declaration)],
      columnWidths: importColumns(declaration).map((c) => Math.min(Math.max(c.header.length + 4, 12), 40)),
      freezeHeader: true,
    },
    {
      name: "Instructions",
      rows: instructionRows(declaration),
      columnWidths: [28, 10, 34, 70],
    },
  ];
}

/**
 * How a value is written into an export cell, given the kind the declaration gave the column.
 *
 * Buildings and units each had their own two-line `text` and `number` pair, which was fine until
 * tenants arrived with a DATE: `String(aDate)` writes "Mon Apr 03 1990 00:00:00 GMT+0300" into a
 * spreadsheet, which is not a date to Excel and not a date to a person either. A Date is written as
 * a Date, so the cell is a real date cell that sorts and filters, and the importer reads it straight
 * back (`read-rows.ts` takes a real date cell as it is).
 *
 * An empty string reads as blank, never as the word "null": a person scanning a column of nulls
 * cannot tell which ones they were supposed to fill in.
 */
export function cellForKind(kind: ColumnKind, raw: unknown): CellValue {
  if (raw === null || raw === undefined || raw === "") return null;
  if (kind === "integer" || kind === "decimal") {
    return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
  }
  if (kind === "date") {
    if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
    const parsed = new Date(String(raw));
    return Number.isNaN(parsed.getTime()) ? String(raw) : parsed;
  }
  if (kind === "boolean") return typeof raw === "boolean" ? raw : String(raw);
  return String(raw);
}

/** buildings-template.xlsx */
export function templateFileName(declaration: SheetDeclaration): string {
  return declaration.key + "-template.xlsx";
}
