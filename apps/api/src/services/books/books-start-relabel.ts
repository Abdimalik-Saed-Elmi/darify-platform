import { businessDateOf, DEFAULT_COMPANY_TIMEZONE, isKnownTimeZone } from "@/utils/business-timezone";
import { booksStartInstant } from "./journal-rules";

/**
 * The Books Start Date re-label (Brief 15 A; round 10 R10-G3(a), R10-G4(a), R10-R11(a)).
 *
 * Earlier code stored the Books Start Date as the Company zone's midnight (21:00Z the day before,
 * for Mogadishu). It is now a date label, UTC midnight of the day, and `getBooksStartDate` turns the
 * label back into the moment the books open. No reader guesses which frame a row is in (G4(a)), so a
 * row in the old frame is rewritten here once, with one recorded AuditLog line per row, in the same
 * transaction. The moment the books open does not move: the old row and the new label give the same
 * `getBooksStartDate`.
 *
 * Dormant for real data until T-IMPORT or T-UPGRADE (ADR-049): there is no production. On a seed
 * saved by earlier code (the golden master's), it is run as a GM_BEFORE_EXERCISE hook.
 *
 * Ledger review F2: earlier code never passed a zone, so every old start is a midnight in the
 * server-wide BUSINESS_TZ as it was set when the row was written (default Africa/Mogadishu),
 * whatever `Company.timezone` said. That zone (`writtenInZone`, read once from the retired setting
 * by the script) is the frame read here, never the Company's.
 *
 * Only a row that is exactly a midnight in that zone is re-labelled. A row that is a UTC
 * midnight already is left alone (idempotent); a row that is neither is reported and left alone,
 * because its day cannot be known without guessing.
 */

export const BOOKS_START_RELABEL_ACTION = "BOOKS_START_DATE_RELABELLED";

type RelabelTx = {
  booksSettings: { update(args: { where: { id: string }; data: { booksStartDate: Date } }): Promise<unknown> };
  auditLog: { create(args: { data: Record<string, unknown> }): Promise<unknown> };
};
export type RelabelDb = {
  booksSettings: { findMany(args: { where: { booksStartDate: { not: null } } }): Promise<{ id: string; companyId: string; booksStartDate: Date | null }[]> };
  $transaction<T>(fn: (tx: RelabelTx) => Promise<T>): Promise<T>;
};

export type RelabelLine = { booksSettingsId: string; companyId: string; writtenInZone: string; before: string; after: string };

/** The zone old rows were written in: the retired BUSINESS_TZ as it was set, default Africa/Mogadishu. */
export function legacyBusinessZone(env: Record<string, string | undefined> = process.env): string {
  const set = env.BUSINESS_TZ?.trim();
  return set && isKnownTimeZone(set) ? set : DEFAULT_COMPANY_TIMEZONE;
}
export type RelabelResult = { checked: number; alreadyLabels: number; relabelled: RelabelLine[]; unreadable: RelabelLine[] };

const isUtcMidnight = (d: Date) =>
  d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;

export async function relabelBooksStartDates(
  db: RelabelDb,
  opts: { dryRun: boolean; log: (m: string) => void; now?: Date; writtenInZone?: string },
): Promise<RelabelResult> {
  const writtenInZone = opts.writtenInZone ?? legacyBusinessZone();
  const rows = (await db.booksSettings.findMany({ where: { booksStartDate: { not: null } } })).filter(
    (r): r is { id: string; companyId: string; booksStartDate: Date } => r.booksStartDate instanceof Date,
  );
  const out: RelabelResult = { checked: rows.length, alreadyLabels: 0, relabelled: [], unreadable: [] };
  for (const row of rows) {
    const stored = row.booksStartDate;
    if (isUtcMidnight(stored)) {
      out.alreadyLabels += 1;
      continue;
    }
    const label = businessDateOf(stored, writtenInZone);
    const line = { booksSettingsId: row.id, companyId: row.companyId, writtenInZone, before: stored.toISOString(), after: label.toISOString() };
    if (booksStartInstant(label, writtenInZone).getTime() !== stored.getTime()) {
      out.unreadable.push(line);
      opts.log(`left alone: Company ${row.companyId}'s Books Start Date ${line.before} is not a midnight in ${writtenInZone}; its books stay closed until it is corrected`);
      continue;
    }
    out.relabelled.push(line);
    opts.log(`${opts.dryRun ? "would re-label" : "re-labelled"} Company ${row.companyId}'s Books Start Date ${line.before} -> ${line.after} (written in ${writtenInZone})`);
    if (opts.dryRun) continue;
    await db.$transaction(async (tx) => {
      await tx.booksSettings.update({ where: { id: row.id }, data: { booksStartDate: label } });
      await tx.auditLog.create({
        data: {
          action: BOOKS_START_RELABEL_ACTION,
          entityType: "BOOKS_SETTINGS",
          entityId: row.id,
          companyId: row.companyId,
          oldData: { booksStartDate: line.before },
          newData: { booksStartDate: line.after },
          description: `Books Start Date stored as the date ${line.after.slice(0, 10)} (UTC midnight) instead of midnight in ${writtenInZone} (${line.before}), the zone it was written in. The books open on the same date, at the Company's midnight.`,
          metadata: { source: "brief-15-a-books-start-relabel" },
          ...(opts.now ? { timestamp: opts.now } : {}),
        },
      });
    });
  }
  opts.log(
    `${out.checked} Books Start Dates: ${out.alreadyLabels} already date labels, ${out.relabelled.length} ${opts.dryRun ? "to re-label" : "re-labelled"}, ${out.unreadable.length} left alone`,
  );
  return out;
}
