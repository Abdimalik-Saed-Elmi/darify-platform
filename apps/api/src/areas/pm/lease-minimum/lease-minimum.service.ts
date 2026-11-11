/**
 * Reads and applies the Company's minimum lease term (brief 14 D; round 10 R10-D9 (a), D10). The
 * setting lives in CompanySettings (platform, readable by every area); pm reads it and applies the
 * rule in lease-minimum-rules.ts. The check runs in the Lease service, not only in the controller,
 * so a Lease made by a job, a bulk import or another service meets it too.
 *
 * The read never creates the settings row (the automation screen's `getOrCreateCompanySettings`
 * does): a Company with no row has the default minimum, and nothing the golden master exercises
 * gains a document.
 */
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { assertLeaseMeetsMinimum, leaseMinimumFrom, type LeaseMinimum } from "./lease-minimum-rules";

type Db = Prisma.TransactionClient;

export async function readLeaseMinimum(companyId: string, db: Db = prisma): Promise<LeaseMinimum> {
  const row = await db.companySettings.findUnique({ where: { companyId }, select: { minimumLeaseLength: true, minimumLeaseUnit: true } });
  return leaseMinimumFrom(row);
}

/**
 * Refuses a term shorter than the Company's minimum. Applies to a letting (occupantType TENANT): an
 * owner-occupier's Lease is not a letting and carries no term the Company sells. Nothing to check
 * without an end date.
 */
export async function assertLeaseTermMeetsMinimum(
  companyId: string,
  term: { startDate: Date; endDate?: Date | null; occupantType?: string | null },
  db: Db = prisma,
): Promise<void> {
  if (term.occupantType === "OWNER") return;
  if (!term.endDate) return;
  assertLeaseMeetsMinimum(term, await readLeaseMinimum(companyId, db));
}
