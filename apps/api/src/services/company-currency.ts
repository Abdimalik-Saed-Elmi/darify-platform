import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";

/** The Company's currency code (ISO), used to show money in its own currency. */
export async function companyCurrency(
  companyId: string,
  db: Prisma.TransactionClient = prisma,
): Promise<string> {
  const company = await db.company.findUnique({
    where: { id: companyId },
    select: { currency: true },
  });
  return company?.currency || "USD";
}

/**
 * The active Company's currency code, or undefined when the Company is missing or soft-deleted.
 * No fallback: the caller decides. Kernel split K-C6 (KERNEL-SPLIT-design.md section 3.4): core's
 * Unit page may not read platform's Company, so the route hands it this lookup.
 */
export async function activeCompanyCurrency(
  companyId: string,
  db: Prisma.TransactionClient = prisma,
): Promise<string | undefined> {
  const company = await db.company.findFirst({
    where: { id: companyId, isDeleted: false },
    select: { currency: true },
  });
  return company?.currency;
}
