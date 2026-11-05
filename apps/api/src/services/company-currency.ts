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
