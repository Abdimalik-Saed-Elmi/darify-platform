import type { Prisma } from "@prisma/client";

/**
 * The first Cash & Bank movement per referenceId of one reference type (a
 * books record). The hr and pm catch-up providers date salary advances and
 * Owner money by it. Its own module (P2-1 slice 5, slice 3 review F3) so a
 * module imports one helper, not the whole catch-up.
 *
 * "First" is the EARLIEST, not whatever the database returned first. That is
 * HARDENING, and not the fix for a bug - a claim I made on 18 November and
 * withdrew when the review tested it. The shape I described, a caller asking
 * for a DEBIT being handed a reference's CREDIT, was unreachable: the only
 * writer of a second movement under one reference was the advance cancellation,
 * which sets `isDeleted: true` in the same transaction, and the only listing
 * that read this map filtered those rows out. It is worth having anyway,
 * because "the first row of an unordered query" is not a thing to build on.
 *
 * Sorted in JS rather than by the database: there is no index covering
 * (companyId, referenceType) with createdAt, so an `orderBy` asks the server to
 * sort - with the memory limit that brings - and every row is loaded into a Map
 * here regardless.
 */
export async function cashTransactionsByReference(db: Prisma.TransactionClient, companyId: string, referenceType: string) {
  const rows = (await db.accountTransaction.findMany({ where: { companyId, referenceType } })).sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  );
  const map = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (r.referenceId && !map.has(r.referenceId)) map.set(r.referenceId, r);
  return map;
}

/**
 * EVERY Cash & Bank movement per referenceId, earliest first. A salary advance
 * holds two under one reference - the money out, and the money back if it is
 * cancelled - and both owe a Journal Entry, so a helper that keeps one of them
 * cannot describe it.
 */
export async function cashMovementsByReference(db: Prisma.TransactionClient, companyId: string, referenceType: string) {
  const rows = (await db.accountTransaction.findMany({ where: { companyId, referenceType } })).sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  );
  const map = new Map<string, (typeof rows)[number][]>();
  for (const r of rows) {
    if (!r.referenceId) continue;
    const list = map.get(r.referenceId) ?? [];
    list.push(r);
    map.set(r.referenceId, list);
  }
  return map;
}
