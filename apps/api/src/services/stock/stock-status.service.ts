import type { Prisma, StockItemKind } from "@prisma/client";
import { classifyStockStatus, type StockStatus } from "./stock-rules";

/**
 * Low / Out / Expiring soon for each Supply or Shop Product in a list, from
 * its batches with stock left and an expiry date (one query for the whole list).
 */
export async function stockStatusesFor(
  db: Prisma.TransactionClient,
  companyId: string,
  kind: StockItemKind,
  items: { id: string; quantityOnHand: number; minimumStockLevel: number }[],
  now = new Date(),
): Promise<Map<string, StockStatus>> {
  const batches = items.length
    ? await db.stockBatch.findMany({
        where: {
          companyId,
          itemKind: kind,
          itemId: { in: items.map((i) => i.id) },
          quantityLeft: { gt: 0 },
          expiresAt: { not: null },
        },
        select: { itemId: true, quantityLeft: true, expiresAt: true },
      })
    : [];
  const byItem = new Map<string, { quantityLeft: number; expiresAt: Date | null }[]>();
  for (const b of batches) {
    const list = byItem.get(b.itemId) ?? [];
    list.push(b);
    byItem.set(b.itemId, list);
  }
  return new Map(
    items.map((i) => [
      i.id,
      classifyStockStatus({
        quantityOnHand: i.quantityOnHand,
        minimumStockLevel: i.minimumStockLevel,
        batches: byItem.get(i.id) ?? [],
        now,
      }),
    ]),
  );
}
