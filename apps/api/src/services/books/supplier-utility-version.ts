import type { Prisma } from "@prisma/client";

/**
 * The books' record of whether pm's one-time Supplier-utility re-post has run
 * (`BooksSettings.utilitySupplierVersion`, a books field). pm's
 * `supplier-utility-repost.service` does the re-post and stamps the version;
 * the utility area marks it stale when a Utility Provider's Supplier or buying
 * rate changes; the books' settings view reports whether it is due. Kept here
 * (P2-1 slice 6) because utility may not read pm.
 */

export const UTILITY_SUPPLIER_VERSION = 1;

/** Is the one-time re-post still due for this Company's books? */
export const supplierUtilityRepostDue = (settings: { booksStartDate: Date | null; utilitySupplierVersion: number | null }) =>
  !!settings.booksStartDate && (settings.utilitySupplierVersion ?? 0) < UTILITY_SUPPLIER_VERSION;

/** A Utility Provider's Supplier or buying rate changed: re-post its Invoices on the next sync. */
export async function markSupplierUtilitiesStale(db: Prisma.TransactionClient, companyId: string): Promise<void> {
  await db.booksSettings.updateMany({ where: { companyId }, data: { utilitySupplierVersion: 0 } });
}
