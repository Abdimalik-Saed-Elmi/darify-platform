"use client";

import {
  downloadSheet,
  postSheetFile,
  postSheetFileForDownload,
} from "@/lib/sheet-files";

/**
 * THE EXCEL ENGINE'S FIVE DOORS, as this screen uses them (item Z, tickets 01-04).
 *
 * The API side is `src/routes/admin/sheets/Sheets.Routes.ts`, and these shapes are copied from its
 * controller rather than guessed: `reportOf` in `sheet-import.controller.ts` builds the report, and
 * the dry run adds `verdict` and `wouldCreate` to it. **The verdict SENTENCE is the server's**, not
 * this screen's - its own comment says it is phrased that way "because 'willCreate: 12, rejected: 1'
 * has caught people out before", so the screen shows that sentence and does not compose its own.
 *
 * ONE DECLARATION, THREE USES. The template, the export and the importer are all generated from the
 * same column declaration on the server, which is what ticket 01 bought and what keeps a downloaded
 * template, an exported file and the importer from drifting apart. Nothing here re-states the
 * columns, deliberately: the moment this screen knows what the columns are, there are two
 * declarations.
 */

/** The sheets this screen offers. The keys are the server's registry keys. */
export type SheetKey = "buildings" | "units" | "unit-types";

const BASE = "/api/v1/admin/sheets";

/** One rejected row, as the server reports it: its number in the file and why. */
export type SheetRowReport = { row: number; reasons: string[] };

/** The server's report. `rows` lists rejected rows only, capped; `rowsNotListed` is the remainder. */
export type SheetReport = {
  rowsInFile: number;
  willCreate: number;
  rejected: number;
  ignoredHeaders: string[];
  rows: SheetRowReport[];
  rowsNotListed: number;
  /** Present when the file was refused as a whole (an allowance, not a row fault). */
  refusal?: { code: string; message: string };
};

/** What the dry run adds: the sentence a person reads, and whether the button may be pressed. */
export type SheetDryRun = SheetReport & { verdict: string; wouldCreate: boolean };

/** What the import answers on success. */
export type SheetImportResult = SheetReport & { rowsCreated?: number };

/** Ticket 01: the template, generated from the column declaration. */
export function downloadTemplate(key: SheetKey) {
  return downloadSheet(`${BASE}/${key}/template.xlsx`, `${key}-template.xlsx`);
}

/**
 * Ticket 02: the rows and columns the screen is showing. The query is passed through verbatim so the
 * server's own scope decides what "showing" means - `withSheetScope` is the middleware that reads it,
 * and a filter this screen invented would be a second opinion about the same question.
 */
export function downloadExport(key: SheetKey, query?: string) {
  const q = query && query.length > 0 ? `?${query.replace(/^\?/, "")}` : "";
  return downloadSheet(`${BASE}/${key}/export.xlsx${q}`, `${key}.xlsx`);
}

/** Ticket 03, first half: what would happen if you pressed the button. Writes nothing. */
export function dryRun(key: SheetKey, file: File) {
  return postSheetFile<SheetDryRun>(`${BASE}/${key}/dry-run`, file);
}

/** Ticket 03, second half: create them, or refuse the file whole and create nothing. */
export function importSheet(key: SheetKey, file: File) {
  return postSheetFile<SheetImportResult>(`${BASE}/${key}/import`, file);
}

/** Ticket 03, the unhappy path: the user's own file back, with a Reason column filled in. */
export function downloadRejects(key: SheetKey, file: File) {
  return postSheetFileForDownload(
    `${BASE}/${key}/rejects.xlsx`,
    file,
    file.name.replace(/\.xlsx?$/i, "") + "-with-reasons.xlsx",
  );
}
