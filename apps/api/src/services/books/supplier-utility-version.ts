import type { Prisma } from "@prisma/client";

/**
 * The books' record of whether pm's one-time Supplier-utility re-post has run
 * (`BooksSettings.utilitySupplierVersion`, a books field). pm's
 * `supplier-utility-repost.service` does the re-post and asks the books to
 * stamp the version; the utility area marks it stale when a Utility Provider's
 * Supplier or buying rate changes; the books' settings view reports whether it
 * is due. Kept here (P2-1 slice 6) because utility may not read pm.
 *
 * Every write of the field is in this file (ledger review S6-F2, closed in
 * Brief 17): `markSupplierUtilitiesStale` lowers it, `stampSupplierUtilityVersion`
 * writes the current version. No other area writes it.
 *
 * What the stored number means (Brief 18, ledger review P21S7-F3):
 * - `UTILITY_SUPPLIER_VERSION` (1): the re-post is done;
 * - anything below it: the re-post is due. Every stale mark takes one more off
 *   (1 -> 0 -> -1 -> ...), so two marks never leave the same number behind.
 *
 * That is what closes the lost update. The re-post reads the number, walks the
 * Invoices (minutes, on a large Company) and stamps "done" at the end. Before,
 * a stale mark wrote 0 and the stamp wrote 1 with no condition: a Supplier or
 * buying rate changed while the re-post ran was marked (0 again, the number
 * the re-post had read) and then stamped over, and the Invoices already walked
 * kept the old share for good. Now the stamp is written only while the row
 * still holds the number the re-post read (the same guard as the chart renames
 * in `ensureChartOfAccounts`, Brief 16 F1), and a mark in between has changed
 * that number, so the stamp is refused and the re-post is still due.
 */

export const UTILITY_SUPPLIER_VERSION = 1;

/** Is the one-time re-post still due for this Company's books? */
export const supplierUtilityRepostDue = (settings: { booksStartDate: Date | null; utilitySupplierVersion: number | null }) =>
  !!settings.booksStartDate && (settings.utilitySupplierVersion ?? 0) < UTILITY_SUPPLIER_VERSION;

/**
 * A Utility Provider's Supplier or buying rate changed: re-post its Invoices on the next sync.
 * One atomic step down, never a fixed value: a re-post that is running read the number as it was
 * before this mark, and must find it changed when it comes to stamp. Call it after the change is
 * saved, as the utility controller does.
 */
export async function markSupplierUtilitiesStale(db: Prisma.TransactionClient, companyId: string): Promise<void> {
  await db.booksSettings.updateMany({ where: { companyId }, data: { utilitySupplierVersion: { decrement: 1 } } });
}

/**
 * The re-post ran with nothing failed: record that it is done for these books, but only if nothing
 * was marked stale since the re-post read the settings. Called by pm's re-post as the last thing it
 * does, with the id and the version of the settings row it read before it read anything else
 * (S6-F2: the books are the one writer of their own field).
 *
 * Returns false when the row no longer holds `readVersion`: a Supplier or buying rate changed while
 * the re-post ran (or another run stamped first). Nothing is written then; the re-post stays due and
 * the next sync runs it again, which re-posts only the entries that differ.
 *
 * Call it with a transaction client (ledger review R4). The condition and the write below are one
 * Prisma call, but the MongoDB connector may send them as two commands (find the matching ids, then
 * update those ids), which on the plain client leaves a gap for a stale mark. In a transaction a
 * mark that lands in that gap is a write conflict, and the retried stamp refuses.
 */
export async function stampSupplierUtilityVersion(db: Prisma.TransactionClient, settingsId: string, readVersion: number): Promise<boolean> {
  const stamped = await db.booksSettings.updateMany({
    where: { id: settingsId, utilitySupplierVersion: readVersion },
    data: { utilitySupplierVersion: UTILITY_SUPPLIER_VERSION },
  });
  return stamped.count === 1;
}
