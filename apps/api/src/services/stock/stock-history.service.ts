import type { Prisma } from "@prisma/client";
import type { StockItemRef } from "./stock.service";
import {
  buildStockHistory,
  type HistorySaleLine,
  type HistoryUsage,
  type StockHistoryRow,
} from "./stock-history-rules";

/**
 * An item's History tab: every Stock In (and Opening Stock), use, sale and
 * Stock Adjustment, newest first, with who recorded it. Supplies add their
 * usage records (reason, Maintenance Request, Unit, Charge to Owner); Shop
 * Products add their sale lines (sale number, cashier).
 */
export async function getStockHistory(
  db: Prisma.TransactionClient,
  ref: StockItemRef,
): Promise<StockHistoryRow[]> {
  const where = { companyId: ref.companyId, itemKind: ref.kind, itemId: ref.itemId };
  const [batches, draws, adjustments, usages, lines] = await Promise.all([
    db.stockBatch.findMany({
      where,
      select: {
        id: true,
        source: true,
        receivedAt: true,
        createdAt: true,
        quantityReceived: true,
        costPerUnit: true,
        costMissing: true,
        totalCost: true,
        recordedById: true,
        reference: true,
      },
    }),
    db.stockBatchDraw.findMany({
      where,
      select: {
        batchId: true,
        quantity: true,
        costPerUnit: true,
        costMissing: true,
        sourceType: true,
        sourceId: true,
        drawnAt: true,
      },
    }),
    db.stockAdjustment.findMany({ where }),
    ref.kind === "SUPPLY"
      ? db.inventoryUsage.findMany({
          where: { companyId: ref.companyId, itemId: ref.itemId },
          select: {
            id: true,
            quantityUsed: true,
            usedAt: true,
            createdAt: true,
            recordedById: true,
            reason: true,
            unitCost: true,
            chargedToOwner: true,
            maintenanceRequest: { select: { id: true, title: true } },
            unit: { select: { id: true, unitNumber: true } },
          },
        })
      : Promise.resolve([] as HistoryUsage[]),
    ref.kind === "SHOP_PRODUCT"
      ? db.posSaleLineItem.findMany({
          where: { companyId: ref.companyId, productId: ref.itemId },
          select: {
            id: true,
            quantity: true,
            createdAt: true,
            sale: {
              select: { id: true, saleNumber: true, soldAt: true, cashierId: true, voidedById: true },
            },
          },
        })
      : Promise.resolve([]),
  ]);
  const saleLines: HistorySaleLine[] = lines
    .filter((l) => !!l.sale)
    .map((l) => ({
      id: l.id,
      saleId: l.sale.id,
      saleNumber: l.sale.saleNumber,
      quantity: l.quantity,
      soldAt: l.sale.soldAt,
      createdAt: l.createdAt,
      cashierId: l.sale.cashierId,
      voidedById: l.sale.voidedById ?? null,
    }));

  const userIds = [
    ...new Set(
      [
        ...batches.map((b) => b.recordedById),
        ...adjustments.map((a) => a.recordedById),
        ...usages.map((u) => u.recordedById),
        ...saleLines.map((l) => l.cashierId),
        ...saleLines.map((l) => l.voidedById),
      ].filter((id): id is string => !!id),
    ),
  ];
  const users = userIds.length
    ? await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })
    : [];

  return buildStockHistory({
    batches,
    draws,
    adjustments,
    usages,
    saleLines,
    userNames: new Map(users.map((u) => [u.id, u.name])),
  });
}
