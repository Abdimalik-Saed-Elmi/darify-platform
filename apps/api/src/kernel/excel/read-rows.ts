import {
  headerLookup,
  importColumns,
  MAX_IMPORT_ROWS,
  normaliseHeader,
  normaliseName,
  type SheetColumn,
  type SheetDeclaration,
} from "./sheet-declaration";
import { readSheet, type CellValue } from "./workbook";

/**
 * READING A FILE SOMEBODY FILLED IN, AGAINST THE DECLARATION (item Z, ticket 03).
 *
 * The third thing generated from the one declaration: the validator. The template offered these
 * columns and the export produced them, so this reads them - and because all three come from the
 * same list, a column cannot be offered and then rejected, which is the state the tenant import is
 * in today (its aliases live in a React dialog the API has never seen).
 *
 * TWO KINDS OF "NO", and they are not the same thing:
 *
 *   a FILE REFUSAL means nothing could be read at all - this is not the right file, or the column a
 *   row cannot do without is missing. Nothing is validated, because validating rows against the
 *   wrong columns produces twenty confident reasons that are all wrong.
 *
 *   a ROW REASON means this row cannot be used, in words the person can act on. Under the owner's
 *   ruling a single row reason rejects the whole FILE - nothing is created - but the reasons are all
 *   collected first, so one upload tells them everything rather than one thing at a time.
 *
 * Kernel: it knows about columns and cells and nothing about buildings.
 */

export interface FileRefusal {
  code: string;
  message: string;
}

/** A value that survived reading. `null` is "the person left it blank". */
export type ReadValue = string | number | boolean | Date | null;

export interface ReadRow {
  /** The row number the person sees in Excel: the header is row 1, so the first record is row 2. */
  rowNumber: number;
  /** The cells as they were, kept for the reject file so somebody gets their own row back. */
  cells: CellValue[];
  /** Field to value, for the columns that read cleanly. */
  values: Record<string, ReadValue>;
  /** Why this row cannot be used. Empty means it can. */
  reasons: string[];
}

export interface ReadResult {
  /** The header row as the file had it. */
  headers: string[];
  /** Headers no column claims. Ignored on purpose, and reported so a typo is visible. */
  ignoredHeaders: string[];
  rows: ReadRow[];
}

/**
 * The most rows one upload may carry. A migration is a few hundred buildings; a file of fifty
 * thousand rows is a paste accident, and holding a request open while it validates serves nobody.
 *
 * Declared in `sheet-declaration.ts` so the INSTRUCTIONS SHEET can say it - ticket 03 asked for the
 * cap to be stated in the template and it was not, which a review caught. Re-exported here because
 * this is where it is enforced, and the two must be one number.
 */
export { MAX_IMPORT_ROWS };

const refuse = (code: string, message: string) => ({ ok: false as const, refusal: { code, message } });

export async function readDeclaredRows(
  declaration: SheetDeclaration,
  file: Buffer,
  options: { maxRows?: number } = {},
): Promise<{ ok: true; result: ReadResult } | { ok: false; refusal: FileRefusal }> {
  const maxRows = options.maxRows ?? MAX_IMPORT_ROWS;

  let sheet;
  try {
    sheet = await readSheet(file, declaration.title);
  } catch {
    // Named sheet missing (they renamed the tab, or built their own file): fall back to the first.
    try {
      sheet = await readSheet(file);
    } catch {
      return refuse(
        "NOT_A_SPREADSHEET",
        "That file could not be read as a spreadsheet. Save it as .xlsx and upload it again.",
      );
    }
  }

  if (sheet.rows.length === 0) {
    return refuse("EMPTY_FILE", "That file has no rows in it at all - not even the column headings.");
  }

  const headers = sheet.rows[0].map((c) => (c === null || c === undefined ? "" : String(c)));
  const lookup = headerLookup(declaration);

  /** Which file column each declared column sits in, by index, and how many claim it. */
  const columnAt = new Map<SheetColumn, number>();
  const claimsFor = new Map<SheetColumn, string[]>();
  headers.forEach((header, index) => {
    const column = lookup.get(normaliseHeader(header));
    if (!column) return;
    claimsFor.set(column, [...(claimsFor.get(column) ?? []), header]);
    if (!columnAt.has(column)) columnAt.set(column, index);
  });

  /*
   * Two of the file's columns feeding ONE declared column: which wins would be a guess, and a guess
   * here puts somebody's data in the wrong field silently. Counted per declared COLUMN and not per
   * heading, because the pair that does this is almost never two identical headings - it is a
   * heading and one of its aliases, "Widget name" beside "Name", which a check on spellings alone
   * waves straight through. A planted case proved it did.
   */
  const contested = [...claimsFor.entries()].find(([, claims]) => claims.length > 1);
  if (contested) {
    const [column, claims] = contested;
    return refuse(
      "DUPLICATE_COLUMN",
      `The file has ${claims.length} columns that both mean ${column.header} (${claims.join(", ")}). ` +
        `Delete the one you do not want and upload it again.`,
    );
  }

  const missingRequired = importColumns(declaration)
    .filter((c) => c.required && !columnAt.has(c))
    .map((c) => c.header);
  if (missingRequired.length) {
    return refuse(
      "MISSING_COLUMN",
      `The file has no "${missingRequired[0]}" column, and no row can be read without it. ` +
        `Download the template and copy your data into it.`,
    );
  }

  const claimed = new Set([...columnAt.values()]);
  const ignoredHeaders = headers.filter((h, i) => h.trim() !== "" && !claimed.has(i));

  const body = sheet.rows.slice(1).filter((cells) => cells.some((c) => c !== null && c !== ""));
  if (body.length === 0) {
    return refuse(
      "NO_ROWS",
      "That file has its column headings but no rows under them. Nothing was created.",
    );
  }
  if (body.length > maxRows) {
    return refuse(
      "TOO_MANY_ROWS",
      `That file has ${body.length} rows, and ${maxRows} is the most one upload may carry. Split it and upload the parts.`,
    );
  }

  const rows: ReadRow[] = body.map((cells, i) => {
    const row: ReadRow = { rowNumber: i + 2, cells, values: {}, reasons: [] };
    for (const column of importColumns(declaration)) {
      const index = columnAt.get(column);
      if (index === undefined) {
        // The file does not have this column at all. That is not the same as having it and leaving
        // it blank, so the field is absent rather than null, and whoever creates the record can
        // tell "they did not say" from "they said nothing". A required column never reaches here:
        // its absence refuses the whole file above.
        continue;
      }
      const raw = cells[index] ?? null;
      const read = readCellAs(column, raw);
      if ("reason" in read) {
        row.reasons.push(read.reason);
        continue;
      }
      if (read.value === null && column.required) {
        row.reasons.push(`${column.header} is required, and this row has none.`);
        continue;
      }
      row.values[column.field] = read.value;
    }
    return row;
  });

  return { ok: true, result: { headers, ignoredHeaders, rows } };
}

type CellReading = { value: ReadValue } | { reason: string };

/** The ISO form, which is the one form of a typed date that cannot be read two ways. */
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function readCellAs(column: SheetColumn, raw: CellValue): CellReading {
  if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) {
    return { value: null };
  }

  // A cell left over from a deleted column reads as its error text (workbook.ts), and saying
  // "#REF!" back to the person is the one answer that sends them to the right place.
  if (typeof raw === "string" && /^#(REF|VALUE|NAME|DIV\/0|N\/A|NULL|NUM)[!?]/i.test(raw.trim())) {
    return { reason: `${column.header} holds a broken formula (${raw.trim()}). Fix or retype that cell.` };
  }

  switch (column.kind) {
    case "integer":
    case "decimal": {
      const n = typeof raw === "number" ? raw : Number(String(raw).replace(/[\s,]/g, ""));
      if (!Number.isFinite(n)) {
        return { reason: `${column.header} should be a number, and this row has "${String(raw)}".` };
      }
      if (column.kind === "integer" && !Number.isInteger(n)) {
        return { reason: `${column.header} should be a whole number, and this row has "${String(raw)}".` };
      }
      return { value: n };
    }

    case "boolean": {
      const s = String(raw).trim().toLowerCase();
      if (["yes", "y", "true", "1"].includes(s)) return { value: true };
      if (["no", "n", "false", "0"].includes(s)) return { value: false };
      if (typeof raw === "boolean") return { value: raw };
      return { reason: `${column.header} should say yes or no, and this row says "${String(raw)}".` };
    }

    case "date": {
      if (raw instanceof Date) return { value: raw };
      const m = ISO_DATE.exec(String(raw).trim());
      if (m) {
        const date = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00.000Z`);
        if (!Number.isNaN(date.getTime())) return { value: date };
      }
      /*
       * Deliberately NOT parsing "03/04/2026". Half the world reads that as March and half as
       * April, and an import that guesses wrong puts a date nobody typed into a record nobody will
       * re-check. A real date cell or the ISO form, or the row says what is wanted.
       */
      return {
        reason:
          `${column.header} should be a date. Format the cell as a date in Excel, or type it as ` +
          `2026-03-01 (year-month-day), and not as 03/01/2026 - that could mean two different days.`,
      };
    }

    case "enum": {
      // A cell, so the VALUE comparison - then spaces and hyphens folded to underscores, because an
      // enum is written MIXED_USE in the system and "mixed use" by a person.
      const s = normaliseName(String(raw)).replace(/[\s-]+/g, "_");
      const match = (column.values ?? []).find((v) => normaliseName(v).replace(/[\s-]+/g, "_") === s);
      if (match) return { value: match };
      return {
        reason: `${column.header} should be one of ${(column.values ?? []).join(", ")}, and this row has "${String(raw)}".`,
      };
    }

    default: {
      // Text and reference: a reference is resolved by whoever owns the records, not here.
      const s = raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw).trim();
      return { value: s === "" ? null : s };
    }
  }
}
