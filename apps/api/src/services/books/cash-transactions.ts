import type { Prisma } from "@prisma/client";

/**
 * The first Cash & Bank movement per referenceId of one reference type (a
 * books record). The hr and pm catch-up providers date salary advances and
 * Owner money by it. Its own module (P2-1 slice 5, slice 3 review F3) so a
 * module imports one helper, not the whole catch-up.
 */
export async function cashTransactionsByReference(db: Prisma.TransactionClient, companyId: string, referenceType: string) {
  const rows = await db.accountTransaction.findMany({ where: { companyId, referenceType } });
  const map = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (r.referenceId && !map.has(r.referenceId)) map.set(r.referenceId, r);
  return map;
}
