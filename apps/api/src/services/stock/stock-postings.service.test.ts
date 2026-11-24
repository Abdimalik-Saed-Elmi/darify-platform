import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { isOwnerLedgerCredit } from "@/services/owner-ledger-rules";
import {
  adjustStock,
  openStock,
  setMissingBatchCost,
  stockIn,
  withStockTransaction,
} from "@/services/stock/stock.service";
import { planStockIn } from "@/services/stock/stock-rules";
import { buildStockValuation } from "@/services/stock/stock-valuation-rules";
import { recordSupplyUsage } from "@/services/stock/supply-usage.service";
import { ensureSaleCounter } from "@/services/shop/sale-number.service";
import { recordShopSale, type RecordShopSaleInput } from "@/services/shop/shop-sale.service";
import { getShopAccountBalance, recordShopAccountPayment, voidShopSale } from "@/services/shop/shop-account.service";
import { ensureChartOfAccounts, getLedgerTotals } from "@/services/books/books.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

// The books read stock and shop through their module ports (P2-1); plug them in as the app does.
registerBooksModulePorts();

const C = "c1";
const start = new Date("2026-10-01T00:00:00Z");
const at = (d: string, h = 9) => new Date(`${d}T${String(h).padStart(2, "0")}:00:00Z`);
const now = at("2026-10-20");
const r2 = (n: number) => Math.round(n * 100) / 100;

async function setup(options: { started?: boolean } = {}) {
  const db = new FakePrisma();
  db.defaults.stockBatch = { expiresAt: null, reference: null, notes: null, recordedById: null };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.defaults.posSale = { status: "COMPLETED", isDeleted: false };
  db.defaults.posTenantPayment = { isDeleted: false };
  db.defaults.expenseCategory = { isActive: true, isDeleted: false };
  db.seed("company", { id: C, currency: "USD" });
  db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 1000, isDeleted: false, isActive: true });
  const item = { companyId: C, isDeleted: false, isActive: true, quantityOnHand: 0, stockOpenedAt: null };
  db.seed("inventoryItem", { ...item, id: "s1", name: "Pipe tape", buyingUnitSize: null });
  // A Supply from before Stock Batches: 4 on hand, cost unknown (created after the books started).
  db.seed("inventoryItem", { ...item, id: "s2", name: "Bulbs", quantityOnHand: 4, createdAt: at("2026-10-01", 8) });
  db.seed("saleProductCategory", { id: "cat1", companyId: C, name: "Drinks" });
  db.seed("saleProduct", { ...item, id: "p1", categoryId: "cat1", name: "Water", sellingPrice: 1, unitCost: null });
  // A Shop Product from before Stock Batches: 5 on hand, cost unknown.
  db.seed("saleProduct", {
    ...item,
    id: "p2",
    categoryId: "cat1",
    name: "Juice",
    sellingPrice: 2,
    unitCost: null,
    quantityOnHand: 5,
    createdAt: at("2026-10-01", 8),
  });
  db.seed("building", { id: "b1", companyId: C });
  db.seed("unit", { id: "u1", companyId: C, buildingId: "b1", isDeleted: false });
  db.seed("user", { id: "o1", name: "Hodan" });
  db.seed("ownership", { companyId: C, unitId: "u1", ownerId: "o1", isActive: true, isDeleted: false, startDate: new Date("2025-01-01") });
  db.seed("maintenanceRequest", { id: "mr1", companyId: C, buildingId: "b1", unitId: null, isDeleted: false });
  const tenant = { companyId: C, isDeleted: false, contactEmail: null, contactPhone: null };
  db.seed("tenant", { ...tenant, id: "t1", displayName: "Amina" });
  db.seed("tenant", { ...tenant, id: "t2", displayName: "Bilan" });
  db.seed("paymentMethod", { id: "evc", companyId: C, name: "EVC", isDeleted: false, isActive: true });
  if (options.started !== false) {
    db.seed("booksSettings", { companyId: C, booksStartDate: start, chartVersion: 0, lastManualJournalNumber: 0 });
  }
  await ensureChartOfAccounts(db.direct, C);
  await ensureSaleCounter(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withStockTransaction(work, { client: db.runner });
  return { db, run, openingCash: 1000 };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

const supply = (itemId: string) => ({ companyId: C, kind: "SUPPLY" as const, itemId });
const product = (itemId: string) => ({ companyId: C, kind: "SHOP_PRODUCT" as const, itemId });

const buy = (ctx: Ctx, ref: ReturnType<typeof supply>, quantity: number, costPerUnit: number, date: string) =>
  ctx.run((tx) =>
    stockIn(tx, {
      ...ref,
      plan: planStockIn(
        { quantity, costPerUnit, receivedAt: at(date), cashAndBankAccountId: "cash", now },
        { buyingUnitSize: null },
      ),
    }),
  );

const sale = (lines: { productId: string; quantity: number }[], over: Partial<RecordShopSaleInput["sale"]> = {}, soldAt = at("2026-10-05")) =>
  ({
    companyId: C,
    tenantId: "t1",
    unitId: "u1",
    cashierId: "cashier1",
    soldAt,
    canDiscount: true,
    sale: { lines, paymentStatus: "PAID", paidIntoAccountId: "cash", paymentMethodId: "evc", ...over },
  }) as RecordShopSaleInput;

async function balanceOf(ctx: Ctx, where: Record<string, unknown>, side: "debit" | "credit" = "debit") {
  const account = ctx.db.all("ledgerAccount").find((a) => Object.entries(where).every(([k, v]) => a[k] === v));
  if (!account) return 0;
  const t = (await getLedgerTotals(ctx.db.direct, C)).get(account.id as string);
  if (!t) return 0;
  return r2(side === "debit" ? t.debit - t.credit : t.credit - t.debit);
}
const key = (ctx: Ctx, systemKey: string, side: "debit" | "credit" = "debit") => balanceOf(ctx, { systemKey }, side);

function valuation(ctx: Ctx) {
  const { db } = ctx;
  return buildStockValuation({
    asOf: new Date("2030-01-01"),
    items: [],
    batches: db.all("stockBatch").map((b) => ({
      id: b.id as string,
      itemKind: b.itemKind as "SUPPLY" | "SHOP_PRODUCT",
      itemId: b.itemId as string,
      source: b.source as "OPENING" | "STOCK_IN",
      receivedAt: b.receivedAt as Date,
      quantityReceived: b.quantityReceived as number,
      costPerUnit: b.costPerUnit as number,
      costMissing: !!b.costMissing,
      expiresAt: null,
      supplierName: null,
    })),
    draws: db.all("stockBatchDraw").map((d) => ({
      batchId: d.batchId as string,
      quantity: d.quantity as number,
      drawnAt: d.drawnAt as Date,
    })),
    writeDowns: db
      .all("stockAdjustment")
      .filter((a) => a.kind === "COST_WRITE_DOWN")
      .map((a) => ({ batchId: a.batchId as string, adjustedAt: a.adjustedAt as Date, costPerUnit: a.costPerUnit as number })),
  }).totals.byKind;
}

const ownerLedgerTotal = (db: FakePrisma) =>
  r2(
    db
      .all("ownerLedgerTransaction")
      .filter((t) => !t.isDeleted)
      .reduce((s, t) => s + (isOwnerLedgerCredit(t.type as string) ? 1 : -1) * (t.amount as number), 0),
  );

/** The invariants ticket 14 promises, checked after every step. */
async function expectInvariants(ctx: Ctx) {
  const { db } = ctx;
  const value = valuation(ctx);
  expect({
    stockSupplies: await key(ctx, "STOCK_SUPPLIES"),
    stockShop: await key(ctx, "STOCK_SHOP"),
  }).toEqual({ stockSupplies: value.SUPPLY, stockShop: value.SHOP_PRODUCT });

  let owed = 0;
  for (const t of db.all("tenant")) owed += await getShopAccountBalance(db.direct, C, t.id as string);
  expect({ shopReceivable: await key(ctx, "SHOP_RECEIVABLE") }).toEqual({ shopReceivable: r2(owed) });

  expect({ ownerFundsPayable: await key(ctx, "OWNER_FUNDS_PAYABLE", "credit") }).toEqual({
    ownerFundsPayable: ownerLedgerTotal(db),
  });

  const cash = db.all("account").find((a) => a.id === "cash")!.balance as number;
  expect({ cash: await balanceOf(ctx, { cashAndBankAccountId: "cash" }) }).toEqual({ cash: r2(cash - ctx.openingCash) });

  const perEntry = new Map<string, number>();
  for (const l of db.all("journalLine")) {
    const k = l.journalEntryId as string;
    perEntry.set(k, (perEntry.get(k) ?? 0) + Math.round(((l.debit as number) - (l.credit as number)) * 100));
  }
  expect([...perEntry.values()].filter((v) => v !== 0)).toEqual([]);
}

const entriesOf = (ctx: Ctx, sourceType: string) => ctx.db.all("journalEntry").filter((e) => e.sourceType === sourceType);
const linesOf = (ctx: Ctx, entryId: unknown) => {
  const name = new Map(ctx.db.all("ledgerAccount").map((a) => [a.id, (a.systemKey ?? a.cashAndBankAccountId) as string]));
  return ctx.db
    .all("journalLine")
    .filter((l) => l.journalEntryId === entryId)
    .map((l) => [name.get(l.ledgerAccountId), l.debit, l.credit]);
};

describe("stock and Shop events post to the books", () => {
  it("a Stock In and its Journal Entry commit together, or neither does", async () => {
    const ctx = await setup();
    await buy(ctx, supply("s1"), 10, 2, "2026-10-02");
    const [entry] = entriesOf(ctx, "STOCK_IN");
    expect(linesOf(ctx, entry.id)).toEqual([
      ["STOCK_SUPPLIES", 20, 0],
      ["cash", 0, 20],
    ]);
    expect(entry.sourceId).toBe(ctx.db.all("stockBatch")[0].id);

    ctx.db.failOn.add("journalEntry");
    await expect(buy(ctx, supply("s1"), 5, 2, "2026-10-03")).rejects.toThrow(/journalEntry.create failed/);
    expect(ctx.db.all("stockBatch")).toHaveLength(1);
    expect(ctx.db.all("account")[0].balance).toBe(980);
    expect(ctx.db.all("inventoryItem").find((i) => i.id === "s1")!.quantityOnHand).toBe(10);
  });

  it("a sale rolls back with its journal, and the usage too", async () => {
    const ctx = await setup();
    await ctx.run((tx) =>
      openStock(tx, { ...product("p1"), plan: { quantity: 10, costPerUnit: 0.5, receivedAt: at("2026-10-02"), costMissing: false } }),
    );
    await buy(ctx, supply("s1"), 10, 2, "2026-10-02");
    ctx.db.failOn.add("journalEntry");
    await expect(ctx.run((tx) => recordShopSale(tx, sale([{ productId: "p1", quantity: 2 }])))).rejects.toThrow();
    await expect(
      ctx.run((tx) => recordSupplyUsage(tx, { companyId: C, itemId: "s1", quantity: 1, usedAt: at("2026-10-05"), recordedById: "staff" })),
    ).rejects.toThrow();
    expect(ctx.db.all("posSale")).toHaveLength(0);
    expect(ctx.db.all("inventoryUsage")).toHaveLength(0);
    expect(ctx.db.all("stockBatchDraw")).toHaveLength(0);
    expect(ctx.db.all("account")[0].balance).toBe(980);
  });

  it("nothing posts before the Books Start Date is set; money and stock dated before it are refused once set", async () => {
    const off = await setup({ started: false });
    await buy(off, supply("s1"), 10, 2, "2026-09-20");
    expect(off.db.all("journalEntry")).toHaveLength(0);

    const ctx = await setup();
    await expect(buy(ctx, supply("s1"), 10, 2, "2026-09-20")).rejects.toThrow(/before the Books Start Date/);
    // Opening Stock dated before it is allowed: it belongs to the Opening Balances, so it posts nothing.
    await ctx.run((tx) =>
      openStock(tx, { ...product("p1"), plan: { quantity: 10, costPerUnit: 0.5, receivedAt: at("2026-09-20"), costMissing: false } }),
    );
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
    await expect(ctx.run((tx) => recordShopSale(tx, sale([{ productId: "p1", quantity: 1 }], {}, at("2026-09-25"))))).rejects.toThrow(
      /before the Books Start Date/,
    );
  });

  it("a void's Reversal restores income, cost, stock and cash/receivable exactly", async () => {
    const ctx = await setup();
    await ctx.run((tx) =>
      openStock(tx, { ...product("p1"), plan: { quantity: 10, costPerUnit: 0.5, receivedAt: at("2026-10-02"), costMissing: false } }),
    );
    const snapshot = async () => ({
      cash: await balanceOf(ctx, { cashAndBankAccountId: "cash" }),
      receivable: await key(ctx, "SHOP_RECEIVABLE"),
      sales: await key(ctx, "SHOP_SALES", "credit"),
      cost: await key(ctx, "COST_OF_SHOP_SALES"),
      stock: await key(ctx, "STOCK_SHOP"),
    });
    const before = await snapshot();
    const { sale: s } = await ctx.run((tx) =>
      recordShopSale(tx, sale([{ productId: "p1", quantity: 6 }], { paymentStatus: "PARTIAL_PAID", amountPaid: 2, discount: 1 })),
    );
    expect(await snapshot()).toEqual({ cash: 2, receivable: 3, sales: 5, cost: 3, stock: 2 });
    await ctx.run((tx) => voidShopSale(tx, { companyId: C, saleId: s.id, reason: "Wrong tenant", voidedById: "admin", now: at("2026-10-06") }));
    expect(await snapshot()).toEqual(before);
    const [original, reversal] = entriesOf(ctx, "SHOP_SALE");
    expect(reversal.reversalOfId).toBe(original.id);
    expect(reversal.date).toEqual(at("2026-10-06"));
    expect(reversal.reason).toBe("Wrong tenant");
    await expectInvariants(ctx);
  });

  it("keeps the stock accounts, Shop Receivable, Owner Funds Payable and cash in step through a mixed sequence", async () => {
    const ctx = await setup();
    const step = async (work: () => Promise<unknown>) => {
      await work();
      await expectInvariants(ctx);
    };

    // Supplies: Stock In 10 at $2.
    await step(() => buy(ctx, supply("s1"), 10, 2, "2026-10-02"));
    // Usage (Supplies Used): 3 → $6.
    await step(() =>
      ctx.run((tx) => recordSupplyUsage(tx, { companyId: C, itemId: "s1", quantity: 3, usedAt: at("2026-10-03"), recordedById: "staff" })),
    );
    // Usage for a Maintenance Request (Repairs & Maintenance): 1 → $2.
    await step(() =>
      ctx.run((tx) =>
        recordSupplyUsage(tx, { companyId: C, itemId: "s1", quantity: 1, maintenanceRequestId: "mr1", usedAt: at("2026-10-03"), recordedById: "staff" }),
      ),
    );
    // Usage charged to the Owner: 2 → $4 off Owner Funds Payable.
    await step(() =>
      ctx.run((tx) =>
        recordSupplyUsage(tx, { companyId: C, itemId: "s1", quantity: 2, unitId: "u1", chargeToOwner: true, usedAt: at("2026-10-03"), recordedById: "staff" }),
      ),
    );
    expect(await key(ctx, "SUPPLIES_USED")).toBe(6);
    expect(await key(ctx, "REPAIRS_MAINTENANCE")).toBe(2);
    expect(await key(ctx, "OWNER_FUNDS_PAYABLE")).toBe(4);

    // Legacy Supply s2 (4 on hand, cost unknown): using 2 posts nothing yet.
    await step(() =>
      ctx.run((tx) => recordSupplyUsage(tx, { companyId: C, itemId: "s2", quantity: 2, usedAt: at("2026-10-04"), recordedById: "staff" })),
    );
    expect(entriesOf(ctx, "SUPPLY_USAGE")).toHaveLength(3);

    // Shop: Water opens with 10 at $0.50 (Opening Balances), then Stock In 10 at $0.60.
    await step(() =>
      ctx.run((tx) =>
        openStock(tx, { ...product("p1"), plan: { quantity: 10, costPerUnit: 0.5, receivedAt: at("2026-10-02"), costMissing: false } }),
      ),
    );
    expect(await key(ctx, "OPENING_BALANCES", "credit")).toBe(5);
    await step(() => buy(ctx, product("p1"), 10, 0.6, "2026-10-03"));

    // Part-paid sale of 12 with $2 discount: total $10, paid $4, owed $6; cost 10×0.5 + 2×0.6 = $6.20.
    await step(() =>
      ctx.run((tx) =>
        recordShopSale(tx, sale([{ productId: "p1", quantity: 12 }], { paymentStatus: "PARTIAL_PAID", amountPaid: 4, discount: 2 })),
      ),
    );
    expect(await key(ctx, "SHOP_SALES", "credit")).toBe(10);
    expect(await key(ctx, "COST_OF_SHOP_SALES")).toBe(6.2);

    // Shop Account payment $3.
    await step(() => ctx.run((tx) => recordShopAccountPayment(tx, { companyId: C, tenantId: "t1", amount: 3, paidIntoAccountId: "cash", paymentMethodId: "evc", recordedById: "admin", paidAt: at("2026-10-06"), now })));

    // A sale on Shop Account for t2, then voided.
    const onAccount = await ctx.run((tx) =>
      recordShopSale(tx, { ...sale([{ productId: "p1", quantity: 2 }], { paymentStatus: "CUSTOMER_ACCOUNT", paidIntoAccountId: undefined, paymentMethodId: undefined }), tenantId: "t2" }),
    );
    await expectInvariants(ctx);
    await step(() =>
      ctx.run((tx) => voidShopSale(tx, { companyId: C, saleId: onAccount.sale.id, reason: "Mistake", voidedById: "admin", now: at("2026-10-07") })),
    );

    // Stock lost: 1 Pipe tape damaged ($2).
    const s1Batch = ctx.db.all("stockBatch").find((b) => b.itemId === "s1")!;
    await step(() =>
      ctx.run((tx) =>
        adjustStock(tx, {
          ...supply("s1"),
          batchId: s1Batch.id as string,
          adjustment: { kind: "QUANTITY_LOSS", reason: "DAMAGED", quantity: 1, adjustedAt: at("2026-10-08") },
          recordedById: "admin",
          now,
        }),
      ),
    );
    // Write-down: Water Stock In batch (8 left) from $0.60 to $0.40 → $1.60.
    const p1StockIn = ctx.db.all("stockBatch").find((b) => b.itemId === "p1" && b.source === "STOCK_IN")!;
    await step(() =>
      ctx.run((tx) =>
        adjustStock(tx, {
          ...product("p1"),
          batchId: p1StockIn.id as string,
          adjustment: { kind: "COST_WRITE_DOWN", reason: "EXPIRED", newCostPerUnit: 0.4, adjustedAt: at("2026-10-08") },
          recordedById: "admin",
          now,
        }),
      ),
    );
    expect(await key(ctx, "STOCK_LOSSES")).toBe(3.6);

    // Legacy Juice p2 (5 on hand, cost unknown): sell 2 for cash, cost counts 0 for now.
    const juice = await ctx.run((tx) => recordShopSale(tx, sale([{ productId: "p2", quantity: 2 }], {}, at("2026-10-09"))));
    await expectInvariants(ctx);
    expect(await key(ctx, "COST_OF_SHOP_SALES")).toBe(6.2);

    // Set the missing costs: Bulbs $3, Juice $1. Their Opening Stock and every draw are re-posted.
    const s2Batch = ctx.db.all("stockBatch").find((b) => b.itemId === "s2")!;
    await step(() => ctx.run((tx) => setMissingBatchCost(tx, { ...supply("s2"), batchId: s2Batch.id as string, costPerUnit: 3 })));
    expect(await key(ctx, "SUPPLIES_USED")).toBe(12);
    const p2Batch = ctx.db.all("stockBatch").find((b) => b.itemId === "p2")!;
    await step(() => ctx.run((tx) => setMissingBatchCost(tx, { ...product("p2"), batchId: p2Batch.id as string, costPerUnit: 1 })));
    expect(await key(ctx, "COST_OF_SHOP_SALES")).toBe(8.2);
    expect(await key(ctx, "OPENING_BALANCES", "credit")).toBe(5 + 12 + 5);

    // Voiding the Juice sale after its cost was set restores it exactly.
    await step(() =>
      ctx.run((tx) => voidShopSale(tx, { companyId: C, saleId: juice.sale.id, reason: "Returned", voidedById: "admin", now: at("2026-10-10") })),
    );
    expect(await key(ctx, "COST_OF_SHOP_SALES")).toBe(6.2);

    // Profit check: Shop Sales 10 (+4 juice voided) − cost 6.20.
    expect(await key(ctx, "SHOP_SALES", "credit")).toBe(10);
  });

  it("a stock loss from a cost-missing batch posts once its cost is set, and the re-post keeps its date", async () => {
    const ctx = await setup();
    const batch = ctx.db.all("inventoryItem").find((i) => i.id === "s2")!;
    expect(batch).toBeTruthy();
    await ctx.run((tx) => recordSupplyUsage(tx, { companyId: C, itemId: "s2", quantity: 1, usedAt: at("2026-10-04"), recordedById: "staff" }));
    const s2Batch = ctx.db.all("stockBatch").find((b) => b.itemId === "s2")!;
    await ctx.run((tx) =>
      adjustStock(tx, {
        ...supply("s2"),
        batchId: s2Batch.id as string,
        adjustment: { kind: "QUANTITY_LOSS", reason: "MISSING", quantity: 1, adjustedAt: at("2026-10-05") },
        recordedById: "admin",
        now,
      }),
    );
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
    await ctx.run((tx) => setMissingBatchCost(tx, { ...supply("s2"), batchId: s2Batch.id as string, costPerUnit: 2.5 }));
    expect(entriesOf(ctx, "STOCK_ADJUSTMENT").map((e) => e.date)).toEqual([at("2026-10-05")]);
    expect(entriesOf(ctx, "SUPPLY_USAGE").map((e) => e.date)).toEqual([at("2026-10-04")]);
    expect(entriesOf(ctx, "STOCK_OPENING").map((e) => e.date)).toEqual([at("2026-10-01", 8)]);
    expect(await key(ctx, "STOCK_SUPPLIES")).toBe(5); // 2 left × $2.50
    await expectInvariants(ctx);
  });
});
