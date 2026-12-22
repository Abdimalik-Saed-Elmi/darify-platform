/**
 * A Lease the invoicing runs bill: not deleted and not archived. Judged on the row as read, not in the query.
 *
 * Both fields are required Booleans with a default. A MongoDB document may lack either key; Prisma reads it as false,
 * but no Prisma filter selects it: `isSet` and `null` are refused on a required field, and `{ not: true }` adds
 * `$ne: $$REMOVE`, which leaves the absent document out (measured on mongod 8.2 with Prisma 6.12). PostgreSQL stores
 * both NOT NULL DEFAULT false. So the runs read Leases without the two conditions and judge them here, and both engines
 * bill the same Leases.
 */
export function isLiveLease(lease: { isDeleted: boolean | null; isArchived: boolean | null }): boolean {
  return lease.isDeleted !== true && lease.isArchived !== true;
}
