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
 * Brief 17): `markSupplierUtilitiesStale` writes 0, `stampSupplierUtilityVersion`
 * writes the current version. No other area writes it.
 */

export const UTILITY_SUPPLIER_VERSION = 1;

/** Is the one-time re-post still due for this Company's books? */
export const supplierUtilityRepostDue = (settings: { booksStartDate: Date | null; utilitySupplierVersion: number | null }) =>
  !!settings.booksStartDate && (settings.utilitySupplierVersion ?? 0) < UTILITY_SUPPLIER_VERSION;

/** A Utility Provider's Supplier or buying rate changed: re-post its Invoices on the next sync. */
export async function markSupplierUtilitiesStale(db: Prisma.TransactionClient, companyId: string): Promise<void> {
  await db.booksSettings.updateMany({ where: { companyId }, data: { utilitySupplierVersion: 0 } });
}

/**
 * The re-post ran with nothing failed: record that it is done for these books. Called by pm's
 * re-post, with the settings row it read, as the last thing it does (S6-F2: the books are the
 * one writer of their own field; the write itself is the one pm made before).
 */
export async function stampSupplierUtilityVersion(db: Prisma.TransactionClient, settingsId: string): Promise<void> {
  await db.booksSettings.update({ where: { id: settingsId }, data: { utilitySupplierVersion: UTILITY_SUPPLIER_VERSION } });
}
