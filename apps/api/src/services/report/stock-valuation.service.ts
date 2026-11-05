import type { StockItemKind } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  ensureStockOpened,
  withStockTransaction,
} from "@/services/stock/stock.service";
import {
  buildStockValuation,
  type StockValuation,
  type ValuationItem,
} from "@/services/stock/stock-valuation-rules";

/**
 * Stock valuation report: what Supplies and Shop Products are worth as of a date, item by item and batch by
 * batch. Includes stock of deactivated or deleted items: it is still stock.
 * The books' Stock – Supplies / Stock – Shop balances (ticket 14) should equal
 * these totals.
 */
export async function getStockValuationReport(input: {
  companyId: string;
  asOf: Date;
  kinds: StockItemKind[];
}): Promise<StockValuation> {
  const { companyId, asOf, kinds } = input;
  await openLegacyStockItems(companyId, kinds);
  return readStockValuation(companyId, asOf, kinds);
}

/**
 * Open the items from before Stock Batches that were never touched (writes
 * their opening batch), so every reader of stock value counts them.
 */
export async function openLegacyStockItems(
  companyId: string,
  kinds: StockItemKind[] = ["SUPPLY", "SHOP_PRODUCT"],
): Promise<void> {
  // Items from before Stock Batches have no batch until first touched: open them
  // (a Shop Product at its stored unit cost, otherwise cost missing) so their
  // stock is not left out.
  // An unset field is not "null" in MongoDB: match both.
  const unopenedWhere = {
    companyId,
    isDeleted: false,
    quantityOnHand: { gt: 0 },
    OR: [{ stockOpenedAt: null }, { stockOpenedAt: { isSet: false } }],
  };
  const unopened: { kind: StockItemKind; id: string }[] = [
    ...(kinds.includes("SUPPLY")
      ? (await prisma.inventoryItem.findMany({ where: unopenedWhere, select: { id: true } })).map(
          (i) => ({ kind: "SUPPLY" as const, id: i.id }),
        )
      : []),
    ...(kinds.includes("SHOP_PRODUCT")
      ? (await prisma.saleProduct.findMany({ where: unopenedWhere, select: { id: true } })).map(
          (i) => ({ kind: "SHOP_PRODUCT" as const, id: i.id }),
        )
      : []),
  ];
  for (const item of unopened) {
    await withStockTransaction((tx) =>
      ensureStockOpened(tx, { companyId, kind: item.kind, itemId: item.id }),
    );
  }
}

async function readStockValuation(
  companyId: string,
  asOf: Date,
  kinds: StockItemKind[],
): Promise<StockValuation> {

  const batches = await prisma.stockBatch.findMany({
    where: { companyId, itemKind: { in: kinds }, receivedAt: { lte: asOf } },
    select: {
      id: true,
      itemKind: true,
      itemId: true,
      source: true,
      receivedAt: true,
      quantityReceived: true,
      costPerUnit: true,
      costMissing: true,
      expiresAt: true,
      supplier: { select: { name: true } },
    },
  });
  const batchIds = batches.map((b) => b.id);
  const draws = batchIds.length
    ? await prisma.stockBatchDraw.findMany({
        where: { companyId, batchId: { in: batchIds }, drawnAt: { lte: asOf } },
        select: { batchId: true, quantity: true, drawnAt: true },
      })
    : [];
  // Write-downs after the date: the batch was worth its earlier cost then.
  const writeDowns = batchIds.length
    ? await prisma.stockAdjustment.findMany({
        where: {
          companyId,
          batchId: { in: batchIds },
          kind: "COST_WRITE_DOWN",
          adjustedAt: { gt: asOf },
        },
        select: { batchId: true, adjustedAt: true, costPerUnit: true },
      })
    : [];

  const idsOf = (kind: StockItemKind) => [
    ...new Set(batches.filter((b) => b.itemKind === kind).map((b) => b.itemId)),
  ];
  const supplyIds = idsOf("SUPPLY");
  const productIds = idsOf("SHOP_PRODUCT");
  const [supplies, products] = await Promise.all([
    supplyIds.length
      ? prisma.inventoryItem.findMany({
          where: { companyId, id: { in: supplyIds } },
          select: {
            id: true,
            name: true,
            baseUnit: { select: { name: true } },
            category: { select: { name: true } },
          },
        })
      : [],
    productIds.length
      ? prisma.saleProduct.findMany({
          where: { companyId, id: { in: productIds } },
          select: {
            id: true,
            name: true,
            unitOfMeasure: true,
            baseUnit: { select: { name: true } },
            category: { select: { name: true } },
          },
        })
      : [],
  ]);

  const items: ValuationItem[] = [
    ...supplies.map((s) => ({
      kind: "SUPPLY" as const,
      id: s.id,
      name: s.name,
      unitName: s.baseUnit?.name ?? null,
      categoryName: s.category?.name ?? null,
    })),
    ...products.map((p) => ({
      kind: "SHOP_PRODUCT" as const,
      id: p.id,
      name: p.name,
      unitName: p.baseUnit?.name ?? p.unitOfMeasure ?? null,
      categoryName: p.category?.name ?? null,
    })),
  ];

  return buildStockValuation({
    asOf,
    items,
    batches: batches.map((b) => ({ ...b, supplierName: b.supplier?.name ?? null })),
    draws,
    writeDowns,
  });
}
