import type { Prisma } from "@prisma/client";
import { formatSaleNumber, ShopSaleRuleError } from "./shop-sale-rules";

/**
 * Shop sale numbers come from one PosSaleCounter document per Company,
 * incremented atomically inside the sale's transaction. Two sales at once both
 * write that document, so MongoDB aborts one with a write conflict and it is
 * re-run with the next number: no two sales share a number.
 *
 *   await ensureSaleCounter(prisma, companyId);              // before the transaction
 *   withStockTransaction(async (tx) => {
 *     const saleNumber = await allocateSaleNumber(tx, companyId);
 *     ...
 *   });
 */

const isUniqueViolation = (err: unknown) =>
  !!err && typeof err === "object" && (err as { code?: unknown }).code === "P2002";

/**
 * Create the Company's counter if it has none, starting after the sales it
 * already has (so numbers carry on from the old count-based scheme). Safe to
 * call every time and from two requests at once.
 */
export async function ensureSaleCounter(
  db: Prisma.TransactionClient,
  companyId: string,
): Promise<void> {
  const existing = await db.posSaleCounter.findFirst({
    where: { companyId },
    select: { id: true },
  });
  if (existing) return;
  const sales = await db.posSale.count({ where: { companyId } });
  try {
    await db.posSaleCounter.create({ data: { companyId, lastNumber: sales } });
  } catch (err) {
    // Another request created it first.
    if (!isUniqueViolation(err)) throw err;
  }
}

/**
 * The next sale number, inside the sale's transaction. Skips a number an
 * older sale already holds (sales from before the counter may have gaps or
 * duplicates).
 */
export async function allocateSaleNumber(
  tx: Prisma.TransactionClient,
  companyId: string,
): Promise<string> {
  const counter = await tx.posSaleCounter.findFirst({
    where: { companyId },
    select: { id: true },
  });
  if (!counter) throw new ShopSaleRuleError("Sale numbering is not set up for this company");
  for (let i = 0; i < 1000; i++) {
    const updated = await tx.posSaleCounter.update({
      where: { id: counter.id },
      data: { lastNumber: { increment: 1 } },
      select: { lastNumber: true },
    });
    const saleNumber = formatSaleNumber(updated.lastNumber);
    const taken = await tx.posSale.findFirst({
      where: { companyId, saleNumber },
      select: { id: true },
    });
    if (!taken) return saleNumber;
  }
  throw new Error("Could not allocate a free sale number");
}
