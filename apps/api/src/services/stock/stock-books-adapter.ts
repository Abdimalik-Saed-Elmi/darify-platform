import type { Prisma, StockItemKind } from "@prisma/client";
import {
  CATCH_UP_SEQUENCE,
  registerCatchUpProvider,
  type CatchUpCandidate,
} from "@/services/books/ports/catch-up-port";
import { registerSourceDescriber, sourceKey, type SourceDescription, type SourceRef } from "@/services/books/ports/source-port";
import { registerStockSubledger, type StockSubledger } from "@/services/books/ports/subledger-port";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { planSupplierBillJournal, planSupplierPaymentJournal } from "@/services/books/utility-posting-plans";
import { adjustmentPosting, batchPosting, registerDrawRepost } from "./stock-postings.service";
import { stockItemNames } from "./stock.service";
import { openLegacyStockItems } from "@/services/report/stock-valuation.service";
import { buildStockValuation } from "./stock-valuation-rules";
import { repostSupplyUsagesAfterBatchCost, usagePosting } from "./supply-usage.service";

/**
 * What the stock area tells the books (P2-1 slice 1): its subledger balances
 * (the Stock valuation, Supplier Bills and payouts) and which of its records
 * are waiting for a Journal Entry. Every read here was a read the books made
 * themselves before the inversion, moved line for line; the books call it by
 * contract through `services/books/ports`.
 */

type Db = Prisma.TransactionClient;

const onOrAfter = (date: Date | null | undefined, start: Date) => !!date && date.getTime() >= start.getTime();

// ------------------------------------------------------------- subledger

export const stockSubledger: StockSubledger = {
  async valuationAsOf(db, companyId, asOf) {
    const batches = await db.stockBatch.findMany({
      where: { companyId, receivedAt: { lte: asOf } },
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
      },
    });
    const ids = batches.map((b) => b.id);
    const draws = ids.length
      ? await db.stockBatchDraw.findMany({
          where: { companyId, batchId: { in: ids }, drawnAt: { lte: asOf } },
          select: { batchId: true, quantity: true, drawnAt: true },
        })
      : [];
    const writeDowns = ids.length
      ? await db.stockAdjustment.findMany({
          where: { companyId, batchId: { in: ids }, kind: "COST_WRITE_DOWN", adjustedAt: { gt: asOf } },
          select: { batchId: true, adjustedAt: true, costPerUnit: true },
        })
      : [];
    const itemIds = (kind: StockItemKind) => [...new Set(batches.filter((b) => b.itemKind === kind).map((b) => b.itemId))];
    const supplyIds = itemIds("SUPPLY");
    const productIds = itemIds("SHOP_PRODUCT");
    const supplies = await stockItemNames(db, companyId, "SUPPLY", supplyIds);
    const products = await stockItemNames(db, companyId, "SHOP_PRODUCT", productIds);
    return buildStockValuation({
      asOf,
      items: [
        ...supplies.map((s) => ({ kind: "SUPPLY" as const, id: s.id, name: s.name, unitName: null, categoryName: null })),
        ...products.map((p) => ({ kind: "SHOP_PRODUCT" as const, id: p.id, name: p.name, unitName: null, categoryName: null })),
      ],
      batches: batches.map((b) => ({
        id: b.id,
        itemKind: b.itemKind,
        itemId: b.itemId,
        source: b.source,
        receivedAt: b.receivedAt,
        quantityReceived: b.quantityReceived,
        costPerUnit: b.costPerUnit,
        costMissing: !!b.costMissing,
        expiresAt: b.expiresAt ?? null,
        supplierName: null,
      })),
      draws,
      writeDowns,
    });
  },

  async unpaidSupplierBillBalances(db, companyId) {
    const rows = await db.supplierBill.findMany({ where: { companyId, status: { not: "CANCELLED" } }, select: { balance: true } });
    return rows.map((r) => r.balance ?? 0);
  },

  async supplierPayouts(db, companyId, before) {
    const payouts = await db.supplierPayment.findMany({
      where: { companyId, isCancelled: false, supplierBillId: null, ...(before ? { paidAt: { lt: before } } : {}) },
    });
    return payouts.map((p) => ({ supplierId: p.supplierId, amount: p.amount }));
  },

  async supplierBillsBefore(db, companyId, start) {
    const bills = await db.supplierBill.findMany({
      where: { companyId, status: { not: "CANCELLED" }, billDate: { lt: start } },
    });
    const payments = bills.length
      ? await db.supplierPayment.findMany({ where: { companyId, isCancelled: false, paidAt: { lt: start } } })
      : [];
    return {
      bills: bills.map((b) => ({
        id: b.id,
        billNumber: b.billNumber,
        description: b.description,
        supplierId: b.supplierId,
        billDate: b.billDate,
        totalAmount: b.totalAmount,
      })),
      payments: payments.map((p) => ({ supplierBillId: p.supplierBillId, amount: p.amount, paidAt: p.paidAt })),
    };
  },

  async supplierNames(db, companyId, supplierIds) {
    const unique = [...new Set(supplierIds)];
    if (!unique.length) return new Map();
    const rows = await db.supplier.findMany({ where: { companyId, id: { in: unique } } });
    return new Map(rows.map((s) => [s.id, s.name]));
  },
  // The accounting screens' Supplier labels (was the books' own read, P2-1 slice 7a).
  async supplierContacts(db, supplierIds) {
    const rows = await db.supplier.findMany({ where: { id: { in: supplierIds } }, select: { id: true, name: true, phone: true } });
    return new Map(rows.map((s) => [s.id, { name: s.name, phone: s.phone ?? null }]));
  },
  // R9-27 (a): the opening of legacy stock items is the stock area's write; the books ask for it here.
  openLegacyItems: (companyId, kinds) => openLegacyStockItems(companyId, kinds),
};

// -------------------------------------------------------------- catch-up

/** Supplier Bills and Supplier payments waiting for their entry (they sat between the utility bills and payroll in the books' scan). */
async function listWaitingSupplierBills(db: Db, companyId: string): Promise<CatchUpCandidate[]> {
  const out: CatchUpCandidate[] = [];
  const supplierBills = (await db.supplierBill.findMany({ where: { companyId } })).filter((b) => b.status !== "CANCELLED");
  const supplierBillById = new Map(supplierBills.map((b) => [b.id, b]));
  for (const b of supplierBills) {
    out.push({
      kind: "SUPPLIER_BILL",
      source: { type: JOURNAL_SOURCE.SUPPLIER_BILL, id: b.id },
      date: b.billDate,
      memo: `Supplier Bill ${b.billNumber}: ${b.description}`,
      createdById: b.createdById,
      lines: async () =>
        planSupplierBillJournal({ totalAmount: b.totalAmount, expenseCategoryId: b.categoryId, buildingId: b.buildingId, unitId: b.unitId, supplierId: b.supplierId }),
    });
  }
  for (const p of await db.supplierPayment.findMany({ where: { companyId, isCancelled: false } })) {
    const bill = p.supplierBillId ? supplierBillById.get(p.supplierBillId) : null;
    if (p.supplierBillId && !bill) continue; // its bill was cancelled
    out.push({
      kind: "SUPPLIER_PAYMENT",
      source: { type: JOURNAL_SOURCE.SUPPLIER_PAYMENT, id: p.id },
      date: p.paidAt,
      memo: bill ? `Supplier payment — ${bill.billNumber}` : "Supplier payout",
      createdById: p.recordedById,
      lines: async () =>
        planSupplierPaymentJournal({ amount: p.amount, accountId: p.accountId, buildingId: bill?.buildingId ?? null, supplierId: p.supplierId }),
    });
  }
  return out;
}

/**
 * Stock movements waiting for their entry: batches, Supply usages and
 * adjustments, planned from the record now so one that moves no money (a $0
 * cost) is never counted as waiting.
 */
async function listWaitingStockMovements(db: Db, companyId: string, start: Date): Promise<CatchUpCandidate[]> {
  const out: CatchUpCandidate[] = [];
  for (const batch of await db.stockBatch.findMany({ where: { companyId } })) {
    out.push({ kind: "STOCK", ...batchPosting(batch), date: batch.receivedAt, createdById: batch.recordedById ?? null });
  }
  for (const u of await db.inventoryUsage.findMany({ where: { companyId } })) {
    if (!onOrAfter(u.usedAt, start)) continue;
    const p = await usagePosting(db, companyId, u.id);
    if (p) out.push({ kind: "STOCK", ...p });
  }
  for (const adj of await db.stockAdjustment.findMany({ where: { companyId } })) {
    if (!onOrAfter(adj.adjustedAt, start)) continue;
    const p = await adjustmentPosting(db, companyId, adj.id);
    if (p) out.push({ kind: "STOCK", ...p });
  }
  return out;
}

// -------------------------------------------------------------- register

/** A stock event's item and kind, for the accounting screens' "View" link (P2-1 slice 7a). */
async function describeStockSources(db: Db, refs: SourceRef[]): Promise<Map<string, SourceDescription>> {
  const ids = (...types: string[]) => refs.filter((r) => types.includes(r.type)).map((r) => r.id);
  const batchIds = ids(JOURNAL_SOURCE.STOCK_IN, JOURNAL_SOURCE.STOCK_OPENING);
  const usageIds = ids(JOURNAL_SOURCE.SUPPLY_USAGE);
  const adjustmentIds = ids(JOURNAL_SOURCE.STOCK_ADJUSTMENT);
  const [batches, usages, adjustments] = await Promise.all([
    batchIds.length ? db.stockBatch.findMany({ where: { id: { in: batchIds } }, select: { id: true, itemId: true, itemKind: true } }) : [],
    usageIds.length ? db.inventoryUsage.findMany({ where: { id: { in: usageIds } }, select: { id: true, itemId: true } }) : [],
    adjustmentIds.length
      ? db.stockAdjustment.findMany({ where: { id: { in: adjustmentIds } }, select: { id: true, itemId: true, itemKind: true } })
      : [],
  ]);
  const byId = new Map<string, SourceDescription>([
    ...batches.map((b) => [b.id, { parentId: b.itemId, itemKind: b.itemKind }] as [string, SourceDescription]),
    ...usages.map((u) => [u.id, { parentId: u.itemId, itemKind: "SUPPLY" }] as [string, SourceDescription]),
    ...adjustments.map((a) => [a.id, { parentId: a.itemId, itemKind: a.itemKind }] as [string, SourceDescription]),
  ]);
  const out = new Map<string, SourceDescription>();
  for (const ref of refs) {
    const d = byId.get(ref.id);
    if (d) out.set(sourceKey(ref), d);
  }
  return out;
}

/** Plug the stock area into the books' ports. Idempotent. */
export function registerStockBooksPorts(): void {
  registerStockSubledger(stockSubledger);
  registerSourceDescriber({
    area: "stock",
    types: [JOURNAL_SOURCE.STOCK_IN, JOURNAL_SOURCE.STOCK_OPENING, JOURNAL_SOURCE.SUPPLY_USAGE, JOURNAL_SOURCE.STOCK_ADJUSTMENT],
    describe: describeStockSources,
  });
  registerCatchUpProvider({
    area: "stock",
    kinds: ["SUPPLIER_BILL", "SUPPLIER_PAYMENT"],
    sequence: CATCH_UP_SEQUENCE.SUPPLIER_BILLS,
    listWaiting: (db, companyId) => listWaitingSupplierBills(db, companyId),
  });
  registerCatchUpProvider({
    area: "stock",
    kinds: ["STOCK"],
    sequence: CATCH_UP_SEQUENCE.STOCK_MOVEMENTS,
    listWaiting: listWaitingStockMovements,
  });
  registerDrawRepost("SUPPLY_USAGE", repostSupplyUsagesAfterBatchCost);
}
