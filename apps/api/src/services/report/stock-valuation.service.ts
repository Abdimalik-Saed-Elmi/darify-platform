import type { Prisma, StockItemKind } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  ensureStockOpened,
  stockItemLabels,
  unopenedStockItemIds,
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
 *
 * R9-27 (a): this file is stock code (code-area-map.ts), so the write is the
 * stock area's. The books reach it through the stock port
 * (`stockSubledger().openLegacyItems`, stock-books-adapter.ts), never by import.
 * It is still run by GET requests (the Opening Balances, the health check, this
 * report): a named Phase 1 item (ADR-034 class), not changed here.
 */
export async function openLegacyStockItems(
  companyId: string,
  kinds: StockItemKind[] = ["SUPPLY", "SHOP_PRODUCT"],
): Promise<void> {
  // Items from before Stock Batches have no batch until first touched: open them
  // (a Shop Product at its stored unit cost, otherwise cost missing) so their
  // stock is not left out.
  // The two reads (Supplies, then Shop Products) are in stock.service.ts, in the same order.
  const db = prisma as unknown as Prisma.TransactionClient;
  const unopened: { kind: StockItemKind; id: string }[] = [
    ...(kinds.includes("SUPPLY")
      ? (await unopenedStockItemIds(db, companyId, "SUPPLY")).map((id) => ({ kind: "SUPPLY" as const, id }))
      : []),
    ...(kinds.includes("SHOP_PRODUCT")
      ? (await unopenedStockItemIds(db, companyId, "SHOP_PRODUCT")).map((id) => ({ kind: "SHOP_PRODUCT" as const, id }))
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
  // The item reads (Supplies and Shop Products) are in stock.service.ts (R9-27): same fields, same order.
  const itemsDb = prisma as unknown as Prisma.TransactionClient;
  const [supplies, products] = await Promise.all([
    stockItemLabels(itemsDb, companyId, "SUPPLY", supplyIds),
    stockItemLabels(itemsDb, companyId, "SHOP_PRODUCT", productIds),
  ]);

  const items: ValuationItem[] = [
    ...supplies.map((s) => ({ kind: "SUPPLY" as const, id: s.id, name: s.name, unitName: s.unitName, categoryName: s.categoryName })),
    ...products.map((p) => ({ kind: "SHOP_PRODUCT" as const, id: p.id, name: p.name, unitName: p.unitName, categoryName: p.categoryName })),
  ];

  return buildStockValuation({
    asOf,
    items,
    batches: batches.map((b) => ({ ...b, supplierName: b.supplier?.name ?? null })),
    draws,
    writeDowns,
  });
}
