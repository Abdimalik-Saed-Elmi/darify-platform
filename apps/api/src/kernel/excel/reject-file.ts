import type { FileRefusal } from "./read-rows";
import type { CellValue, SheetToWrite } from "./workbook";

/**
 * THE FILE THAT COMES BACK (item Z, ticket 03).
 *
 * The owner asked for "rejected rows back as an Excel with a Reason column". What comes back is the
 * WHOLE file with a Reason column, and that is deliberate: under his other ruling one bad row
 * rejects everything, so nothing was created and every row still needs uploading. Handing back only
 * the bad rows would leave somebody to merge two files by hand to get back to one they can upload -
 * which is how a Reason column turns into a second afternoon's work.
 *
 * So: their rows, in their order, with their own cells untouched, and one more column saying what is
 * wrong with the ones that are wrong. They fix those rows in place and upload the same file again.
 */

export const REASON_HEADER = "Reason";

export interface RejectRow {
  rowNumber: number;
  cells: readonly CellValue[];
  reasons: readonly string[];
}

export interface RejectFile {
  /**
   * What a person calls these records - the tab name. A whole declaration was passed here and only
   * its title was ever read, which a review named as Feature Envy; a title is what this file needs.
   */
  title: string;
  /** The header row exactly as the file had it. */
  headers: readonly string[];
  rows: readonly RejectRow[];
  /** Set when the whole file was unreadable; then `rows` is usually empty. */
  refusal?: FileRefusal;
  /** Headers the import ignored, so a misspelled one is visible rather than merely inert. */
  ignoredHeaders?: readonly string[];
}

/** One sheet of their data plus a Reason column, and one sheet saying what happened in words. */
export function rejectSheets(file: RejectFile): SheetToWrite[] {
  // Zero, not one: a file-level refusal has no headers and no rows, and a floor of 1 gave the
  // data sheet a leading empty column before the Reason heading.
  const width = Math.max(file.headers.length, ...file.rows.map((r) => r.cells.length), 0);
  const headerRow: CellValue[] = [...padTo([...file.headers], width), REASON_HEADER];

  const dataRows: CellValue[][] = file.rows.map((row) => [
    ...padTo([...row.cells], width),
    row.reasons.length ? row.reasons.join(" ") : null,
  ]);

  const summary: CellValue[][] = [["What happened"], []];
  if (file.refusal) {
    summary.push(["Nothing was created, and no row was even looked at:"], [file.refusal.message], []);
  } else {
    const bad = file.rows.filter((r) => r.reasons.length).length;
    summary.push([`${file.rows.length} rows were read, and ${bad} of them cannot be used.`]);
    summary.push(["NOTHING WAS CREATED. One row that cannot be used stops the whole file, so that"]);
    summary.push(["you never have to work out which half of your file went in."]);
    summary.push([]);
    summary.push([`Fix the rows with something in the ${REASON_HEADER} column and upload this file again.`]);
    summary.push([`You can leave the ${REASON_HEADER} column where it is - it is ignored on the way in.`]);
  }
  if (file.ignoredHeaders?.length) {
    summary.push([]);
    summary.push(["These columns were ignored, because this sheet has no place for them:"]);
    summary.push([file.ignoredHeaders.join(", ")]);
    summary.push(["If one of those is a misspelling of a column you meant, correct it and try again."]);
  }

  return [
    {
      name: file.title,
      rows: [headerRow, ...dataRows],
      freezeHeader: true,
      columnWidths: [...headerRow.slice(0, -1).map(() => 18), 80],
    },
    { name: "What happened", rows: summary, columnWidths: [100] },
  ];
}

/** `rejects-buildings-2026-11-20.xlsx` - it says what it is in a downloads folder. */
export function rejectFileName(key: string, today: Date = new Date()): string {
  return datedFileName(`rejects-${key}`, today);
}

/**
 * `buildings-2026-11-20.xlsx` - dated, because somebody will have four of them in a folder.
 *
 * Here beside the reject name because they were the same builder written twice, once in the kernel
 * and once in a platform controller, which a review spotted.
 */
export function datedFileName(stem: string, today: Date = new Date()): string {
  return `${stem}-${today.toISOString().slice(0, 10)}.xlsx`;
}

function padTo(cells: CellValue[], width: number): CellValue[] {
  while (cells.length < width) cells.push(null);
  return cells;
}
