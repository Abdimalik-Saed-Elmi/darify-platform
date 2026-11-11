import { businessDateOf, resolveCompanyTimeZone } from "@/utils/business-timezone";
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
 * Only a row that is exactly the Company's midnight on some day is re-labelled. A row that is a UTC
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
  company: { findMany(args: { where: { id: { in: string[] } }; select: { id: true; timezone: true } }): Promise<{ id: string; timezone: string | null }[]> };
  $transaction<T>(fn: (tx: RelabelTx) => Promise<T>): Promise<T>;
};

export type RelabelLine = { booksSettingsId: string; companyId: string; timeZone: string; before: string; after: string };
export type RelabelResult = { checked: number; alreadyLabels: number; relabelled: RelabelLine[]; unreadable: RelabelLine[] };

const isUtcMidnight = (d: Date) =>
  d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;

export async function relabelBooksStartDates(
  db: RelabelDb,
  opts: { dryRun: boolean; log: (m: string) => void; now?: Date },
): Promise<RelabelResult> {
  const rows = (await db.booksSettings.findMany({ where: { booksStartDate: { not: null } } })).filter(
    (r): r is { id: string; companyId: string; booksStartDate: Date } => r.booksStartDate instanceof Date,
  );
  const zones = new Map(
    (await db.company.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.companyId))] } }, select: { id: true, timezone: true } })).map(
      (c) => [c.id, resolveCompanyTimeZone(c.timezone)],
    ),
  );
  const out: RelabelResult = { checked: rows.length, alreadyLabels: 0, relabelled: [], unreadable: [] };
  for (const row of rows) {
    const stored = row.booksStartDate;
    if (isUtcMidnight(stored)) {
      out.alreadyLabels += 1;
      continue;
    }
    const timeZone = zones.get(row.companyId) ?? resolveCompanyTimeZone(null);
    const label = businessDateOf(stored, timeZone);
    const line = { booksSettingsId: row.id, companyId: row.companyId, timeZone, before: stored.toISOString(), after: label.toISOString() };
    if (booksStartInstant(label, timeZone).getTime() !== stored.getTime()) {
      out.unreadable.push(line);
      opts.log(`left alone: Company ${row.companyId}'s Books Start Date ${line.before} is not a midnight in ${timeZone}`);
      continue;
    }
    out.relabelled.push(line);
    opts.log(`${opts.dryRun ? "would re-label" : "re-labelled"} Company ${row.companyId}'s Books Start Date ${line.before} -> ${line.after} (${timeZone})`);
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
          description: `Books Start Date stored as the date ${line.after.slice(0, 10)} (UTC midnight) instead of midnight in ${timeZone} (${line.before}). The books still open at the same moment.`,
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
