import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { openStock, receiveStock, setMissingBatchCost, withStockTransaction } from "@/services/stock/stock.service";
import { allocateSaleNumber, ensureSaleCounter } from "./sale-number.service";
import { recordShopSale, type RecordShopSaleInput } from "./shop-sale.service";

const C = "c1";
const soldAt = new Date("2026-10-02T09:00:00Z");

function setup() {
  const db = new FakePrisma();
  db.defaults.stockBatch = { expiresAt: null, reference: null, notes: null, recordedById: null };
  db.seed("saleProductCategory", { id: "cat1", companyId: C, name: "Drinks" });
  db.seed("saleProduct", {
    id: "p1",
    companyId: C,
    categoryId: "cat1",
    name: "Water",
    sellingPrice: 1,
    unitCost: null,
    isDeleted: false,
    isActive: true,
    quantityOnHand: 0,
    stockOpenedAt: null,
  });
  db.seed("saleProduct", {
    id: "p2",
    companyId: C,
    categoryId: "cat1",
    name: "Juice",
    sellingPrice: 2.5,
    unitCost: null,
    isDeleted: false,
    isActive: true,
    quantityOnHand: 0,
    stockOpenedAt: null,
  });
  db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 0, isDeleted: false, isActive: true });
  db.seed("account", { id: "old", companyId: C, name: "Closed", balance: 0, isDeleted: false, isActive: false });
  db.seed("paymentMethod", { id: "evc", companyId: C, name: "EVC", isDeleted: false, isActive: true });
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withStockTransaction(work, { client: db.runner });
  return { db, run };
}

/** Water: 5 at $0.40 (opening) then 10 at $0.60 (Stock In). Juice: 3 at $1. */
async function stock(ctx: ReturnType<typeof setup>) {
  const ref = (itemId: string) => ({ companyId: C, kind: "SHOP_PRODUCT" as const, itemId });
  await ctx.run((tx) =>
    openStock(tx, {
      ...ref("p1"),
      plan: { quantity: 5, costPerUnit: 0.4, receivedAt: new Date("2026-09-01"), costMissing: false },
    }),
  );
  await ctx.run((tx) =>
    receiveStock(tx, { ...ref("p1"), quantity: 10, costPerUnit: 0.6, receivedAt: new Date("2026-09-10") }),
  );
  await ctx.run((tx) =>
    openStock(tx, {
      ...ref("p2"),
      plan: { quantity: 3, costPerUnit: 1, receivedAt: new Date("2026-09-01"), costMissing: false },
    }),
  );
  await ensureSaleCounter(ctx.db.direct, C);
}

const sale = (over: Partial<RecordShopSaleInput["sale"]> = {}): RecordShopSaleInput => ({
  companyId: C,
  tenantId: "t1",
  unitId: "u1",
  cashierId: "cashier1",
  soldAt,
  sale: {
    lines: [{ productId: "p1", quantity: 7 }],
    paymentStatus: "PAID",
    paidIntoAccountId: "cash",
    paymentMethodId: "evc",
    ...over,
  },
});

const product = (ctx: ReturnType<typeof setup>, id: string) =>
  ctx.db.all("saleProduct").find((p) => p.id === id)!;

describe("recordShopSale", () => {
  it("records sale, oldest-first draws with cost, and the cash in one transaction", async () => {
    const ctx = setup();
    await stock(ctx);
    const result = await ctx.run((tx) => recordShopSale(tx, sale()));

    expect(result.sale).toMatchObject({
      saleNumber: "POS-00001",
      grandTotal: 7,
      amountPaid: 7,
      amountOwed: 0,
      paymentStatus: "PAID",
      paidIntoAccountId: "cash",
      paymentMethodId: "evc",
    });
    // 5 at 0.40 + 2 at 0.60 = 3.20
    expect(result.lines[0]).toMatchObject({ totalCost: 3.2, costMissing: false });
    expect(result.lines[0].draws.map((d) => [d.quantity, d.costPerUnit])).toEqual([
      [5, 0.4],
      [2, 0.6],
    ]);

    const [line] = ctx.db.all("posSaleLineItem");
    expect(line).toMatchObject({
      saleId: result.sale.id,
      productId: "p1",
      categoryName: "Drinks",
      quantity: 7,
      unitPrice: 1,
      lineTotal: 7,
      totalCost: 3.2,
      costMissing: false,
    });
    const draws = ctx.db.all("stockBatchDraw");
    expect(draws.every((d) => d.sourceType === "SHOP_SALE_LINE" && d.sourceId === line.id)).toBe(true);
    expect(product(ctx, "p1").quantityOnHand).toBe(8);

    const [txRow] = ctx.db.all("accountTransaction");
    expect(txRow).toMatchObject({
      accountId: "cash",
      type: "CREDIT",
      amount: 7,
      referenceType: "SHOP_SALE",
      referenceId: result.sale.id,
    });
    expect(result.sale.cashAndBankTransactionId).toBe(txRow.id);
    expect(ctx.db.all("account").find((a) => a.id === "cash")!.balance).toBe(7);
  });

  it("combines the same product twice into one line", async () => {
    const ctx = setup();
    await stock(ctx);
    await ctx.run((tx) =>
      recordShopSale(
        tx,
        sale({
          lines: [
            { productId: "p1", quantity: 2 },
            { productId: "p2", quantity: 1 },
            { productId: "p1", quantity: 3 },
          ],
        }),
      ),
    );
    const lines = ctx.db.all("posSaleLineItem");
    expect(lines.map((l) => [l.productId, l.quantity, l.lineTotal])).toEqual([
      ["p1", 5, 5],
      ["p2", 1, 2.5],
    ]);
    expect(product(ctx, "p1").quantityOnHand).toBe(10);
  });

  it("part paid: the paid part lands in Cash & Bank, the rest is owed", async () => {
    const ctx = setup();
    await stock(ctx);
    const result = await ctx.run((tx) =>
      recordShopSale(tx, sale({ paymentStatus: "PARTIAL_PAID", amountPaid: 3 })),
    );
    expect(result.sale).toMatchObject({ amountPaid: 3, amountOwed: 4, paymentStatus: "PARTIAL_PAID" });
    expect(ctx.db.all("account").find((a) => a.id === "cash")!.balance).toBe(3);
  });

  it("Shop Account: no money moves, the whole total is owed", async () => {
    const ctx = setup();
    await stock(ctx);
    const result = await ctx.run((tx) =>
      recordShopSale(
        tx,
        sale({ paymentStatus: "CUSTOMER_ACCOUNT", paidIntoAccountId: undefined, paymentMethodId: undefined }),
      ),
    );
    expect(result.sale).toMatchObject({ amountPaid: 0, amountOwed: 7, cashAndBankTransactionId: null });
    expect(ctx.db.all("accountTransaction")).toHaveLength(0);
    expect(ctx.db.all("stockBatchDraw")).toHaveLength(2);
  });

  it("refuses an inactive Cash & Bank Account or unknown method, and writes nothing", async () => {
    const ctx = setup();
    await stock(ctx);
    const drawsBefore = ctx.db.all("stockBatchDraw").length;
    await expect(ctx.run((tx) => recordShopSale(tx, sale({ paidIntoAccountId: "old" })))).rejects.toThrow(
      "Cash & Bank Account not found or inactive",
    );
    await expect(ctx.run((tx) => recordShopSale(tx, sale({ paymentMethodId: "nope" })))).rejects.toThrow(
      "Payment method not found or inactive",
    );
    expect(ctx.db.all("posSale")).toHaveLength(0);
    expect(ctx.db.all("stockBatchDraw")).toHaveLength(drawsBefore);
    expect(product(ctx, "p1").quantityOnHand).toBe(15);
    expect(ctx.db.all("posSaleCounter")[0].lastNumber).toBe(0);
  });

  it("refuses more than is in stock, naming the product", async () => {
    const ctx = setup();
    await stock(ctx);
    await expect(
      ctx.run((tx) => recordShopSale(tx, sale({ lines: [{ productId: "p2", quantity: 4 }] }))),
    ).rejects.toThrow("Not enough stock of Juice (3 on hand)");
  });

  it("rolls back stock and cash when saving the sale fails", async () => {
    const ctx = setup();
    await stock(ctx);
    ctx.db.failOn.add("posSale");
    await expect(ctx.run((tx) => recordShopSale(tx, sale()))).rejects.toThrow();
    expect(ctx.db.all("stockBatchDraw")).toHaveLength(0);
    expect(ctx.db.all("accountTransaction")).toHaveLength(0);
    expect(ctx.db.all("account").find((a) => a.id === "cash")!.balance).toBe(0);
    expect(product(ctx, "p1").quantityOnHand).toBe(15);
    expect(ctx.db.all("stockBatch").map((b) => b.quantityLeft)).toEqual([5, 10, 3]);
  });

  it("two sales at once get different numbers and never sell the same stock twice", async () => {
    const ctx = setup();
    await stock(ctx);
    const results = await Promise.allSettled([
      ctx.run((tx) => recordShopSale(tx, sale({ lines: [{ productId: "p1", quantity: 8 }] }))),
      ctx.run((tx) => recordShopSale(tx, sale({ lines: [{ productId: "p1", quantity: 8 }] }))),
    ]);
    // 15 on hand: only one sale of 8 can go through.
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(String(rejected.reason?.message)).toMatch(/Not enough stock of Water/);
    expect(product(ctx, "p1").quantityOnHand).toBe(7);
    expect(ctx.db.all("posSale")).toHaveLength(1);
  });

  it("many sales at once all land with distinct numbers", async () => {
    const ctx = setup();
    await stock(ctx);
    await Promise.all(
      [0, 1, 2, 3].map(() =>
        ctx.run((tx) => recordShopSale(tx, sale({ lines: [{ productId: "p1", quantity: 1 }] }))),
      ),
    );
    const numbers = ctx.db.all("posSale").map((s) => s.saleNumber).sort();
    expect(numbers).toEqual(["POS-00001", "POS-00002", "POS-00003", "POS-00004"]);
    expect(product(ctx, "p1").quantityOnHand).toBe(11);
    expect(ctx.db.all("account").find((a) => a.id === "cash")!.balance).toBe(4);
  });

  it("a legacy product opens at its stored unit cost on its first sale", async () => {
    const ctx = setup();
    const p = ctx.db.all("saleProduct").find((x) => x.id === "p2")!;
    Object.assign(p, { quantityOnHand: 6, unitCost: 0.75, stockOpenedAt: null });
    await ensureSaleCounter(ctx.db.direct, C);
    const result = await ctx.run((tx) =>
      recordShopSale(tx, sale({ lines: [{ productId: "p2", quantity: 2 }] })),
    );
    expect(result.lines[0]).toMatchObject({ totalCost: 1.5, costMissing: false });
    expect(ctx.db.all("stockBatch")[0]).toMatchObject({ source: "OPENING", costPerUnit: 0.75, quantityLeft: 4 });
  });

  it("a legacy product without a cost sells from a cost-missing batch, re-costed when set", async () => {
    const ctx = setup();
    const p = ctx.db.all("saleProduct").find((x) => x.id === "p2")!;
    Object.assign(p, { quantityOnHand: 6, unitCost: null, stockOpenedAt: null });
    await ensureSaleCounter(ctx.db.direct, C);
    await ctx.run((tx) => recordShopSale(tx, sale({ lines: [{ productId: "p2", quantity: 2 }] })));
    expect(ctx.db.all("posSaleLineItem")[0]).toMatchObject({ totalCost: 0, costMissing: true });

    const batchId = ctx.db.all("stockBatch")[0].id as string;
    await ctx.run((tx) =>
      setMissingBatchCost(tx, { companyId: C, kind: "SHOP_PRODUCT", itemId: "p2", batchId, costPerUnit: 0.9 }),
    );
    expect(ctx.db.all("posSaleLineItem")[0]).toMatchObject({ totalCost: 1.8, costMissing: false });
  });
});

describe("sale numbers", () => {
  it("carry on after the Company's existing sales and skip numbers already taken", async () => {
    const ctx = setup();
    ctx.db.seed("posSale", { companyId: C, saleNumber: "POS-00001" });
    ctx.db.seed("posSale", { companyId: C, saleNumber: "POS-00003" });
    await ensureSaleCounter(ctx.db.direct, C);
    await ensureSaleCounter(ctx.db.direct, C);
    expect(ctx.db.all("posSaleCounter")).toHaveLength(1);
    expect(await ctx.run((tx) => allocateSaleNumber(tx, C))).toBe("POS-00004");
    expect(await ctx.run((tx) => allocateSaleNumber(tx, C))).toBe("POS-00005");
  });

  it("concurrent allocations never share a number", async () => {
    const ctx = setup();
    await ensureSaleCounter(ctx.db.direct, C);
    const numbers = await Promise.all(
      [0, 1, 2, 3, 4].map(() =>
        ctx.run(async (tx) => {
          const n = await allocateSaleNumber(tx, C);
          await tx.posSale.create({ data: { companyId: C, saleNumber: n } as never });
          return n;
        }),
      ),
    );
    expect(new Set(numbers).size).toBe(5);
  });
});
