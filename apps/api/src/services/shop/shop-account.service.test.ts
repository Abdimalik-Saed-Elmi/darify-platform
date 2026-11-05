import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { openStock, receiveStock, returnDrawnStock, withStockTransaction } from "@/services/stock/stock.service";
import { buildStockValuation } from "@/services/stock/stock-valuation-rules";
import { ensureSaleCounter } from "./sale-number.service";
import { recordShopSale, type RecordShopSaleInput } from "./shop-sale.service";
import {
  getShopAccountBalance,
  listShopAccounts,
  recordShopAccountPayment,
  voidShopSale,
  type RecordShopAccountPaymentInput,
} from "./shop-account.service";

const C = "c1";
const soldAt = new Date("2026-10-02T09:00:00Z");
const voidAt = new Date("2026-10-05T09:00:00Z");

async function setup() {
  const db = new FakePrisma();
  db.defaults.stockBatch = { expiresAt: null, reference: null, notes: null, recordedById: null };
  db.defaults.posSale = { status: "COMPLETED", isDeleted: false };
  db.defaults.posTenantPayment = { isDeleted: false };
  db.seed("saleProductCategory", { id: "cat1", companyId: C, name: "Drinks" });
  for (const [id, name, sellingPrice] of [
    ["p1", "Water", 1],
    ["p2", "Juice", 2.5],
  ] as const) {
    db.seed("saleProduct", {
      id,
      companyId: C,
      categoryId: "cat1",
      name,
      sellingPrice,
      unitCost: null,
      isDeleted: false,
      isActive: true,
      quantityOnHand: 0,
      stockOpenedAt: null,
    });
  }
  const tenant = { companyId: C, isDeleted: false, contactEmail: null, contactPhone: null };
  db.seed("tenant", { ...tenant, id: "t1", displayName: "Amina" });
  db.seed("tenant", { ...tenant, id: "t2", displayName: "Bilan" });
  db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 0, isDeleted: false, isActive: true });
  db.seed("account", { id: "old", companyId: C, name: "Closed", balance: 0, isDeleted: false, isActive: false });
  db.seed("paymentMethod", { id: "evc", companyId: C, name: "EVC", isDeleted: false, isActive: true });
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withStockTransaction(work, { client: db.runner });

  // Water: 5 at $0.40 (opening) then 10 at $0.60. Juice: 3 at $1.
  const ref = (itemId: string) => ({ companyId: C, kind: "SHOP_PRODUCT" as const, itemId });
  await run((tx) =>
    openStock(tx, {
      ...ref("p1"),
      plan: { quantity: 5, costPerUnit: 0.4, receivedAt: new Date("2026-09-01"), costMissing: false },
    }),
  );
  await run((tx) =>
    receiveStock(tx, { ...ref("p1"), quantity: 10, costPerUnit: 0.6, receivedAt: new Date("2026-09-10") }),
  );
  await run((tx) =>
    openStock(tx, {
      ...ref("p2"),
      plan: { quantity: 3, costPerUnit: 1, receivedAt: new Date("2026-09-01"), costMissing: false },
    }),
  );
  await ensureSaleCounter(db.direct, C);
  return { db, run };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

const saleInput = (
  over: Partial<RecordShopSaleInput["sale"]> = {},
  extra: Partial<RecordShopSaleInput> = {},
): RecordShopSaleInput => ({
  companyId: C,
  tenantId: "t1",
  unitId: "u1",
  cashierId: "cashier1",
  soldAt,
  sale: {
    lines: [
      { productId: "p1", quantity: 7 },
      { productId: "p2", quantity: 1 },
    ],
    paymentStatus: "PAID",
    paidIntoAccountId: "cash",
    paymentMethodId: "evc",
    ...over,
  },
  ...extra,
});
const onAccount = { paymentStatus: "CUSTOMER_ACCOUNT", paidIntoAccountId: undefined, paymentMethodId: undefined };

const payment = (over: Partial<RecordShopAccountPaymentInput> = {}): RecordShopAccountPaymentInput => ({
  companyId: C,
  tenantId: "t1",
  amount: 5,
  paidIntoAccountId: "cash",
  paymentMethodId: "evc",
  recordedById: "admin1",
  ...over,
});

const cash = (ctx: Ctx) => ctx.db.all("account").find((a) => a.id === "cash")!.balance;
const onHand = (ctx: Ctx, id: string) => ctx.db.all("saleProduct").find((p) => p.id === id)!.quantityOnHand;
const batchLeft = (ctx: Ctx) => ctx.db.all("stockBatch").map((b) => b.quantityLeft);
const balance = (ctx: Ctx, tenantId = "t1") => ctx.run((tx) => getShopAccountBalance(tx, C, tenantId));
const voidInput = (saleId: string, over: Record<string, unknown> = {}) => ({
  companyId: C,
  saleId,
  reason: "Mistake",
  voidedById: "admin1",
  now: voidAt,
  ...over,
});

describe("Shop Account payments", () => {
  it("posts the payment to Cash & Bank and saves it in one transaction", async () => {
    const ctx = await setup();
    await ctx.run((tx) => recordShopSale(tx, saleInput(onAccount))); // owes 9.50
    expect(await balance(ctx)).toBe(9.5);

    const { payment: p } = await ctx.run((tx) =>
      recordShopAccountPayment(tx, payment({ amount: "4", notes: "first" })),
    );
    expect(p).toMatchObject({
      amount: 4,
      balanceAfter: 5.5,
      paidIntoAccountId: "cash",
      paymentMethodId: "evc",
      tenantId: "t1",
      notes: "first",
    });
    const [row] = ctx.db.all("accountTransaction");
    expect(row).toMatchObject({
      accountId: "cash",
      type: "CREDIT",
      amount: 4,
      referenceType: "SHOP_ACCOUNT_PAYMENT",
      referenceId: p.id,
    });
    expect(p.cashAndBankTransactionId).toBe(row.id);
    expect(cash(ctx)).toBe(4);
    expect(await balance(ctx)).toBe(5.5);
  });

  it("refuses more than is owed, an inactive account, or an unknown method, writing nothing", async () => {
    const ctx = await setup();
    await ctx.run((tx) => recordShopSale(tx, saleInput(onAccount)));
    await expect(ctx.run((tx) => recordShopAccountPayment(tx, payment({ amount: 9.51 })))).rejects.toThrow(
      "Payment cannot be more than the $9.50 owed",
    );
    await expect(
      ctx.run((tx) => recordShopAccountPayment(tx, payment({ paidIntoAccountId: "old" }))),
    ).rejects.toThrow("Cash & Bank Account not found or inactive");
    await expect(
      ctx.run((tx) => recordShopAccountPayment(tx, payment({ paymentMethodId: "nope" }))),
    ).rejects.toThrow("Payment method not found or inactive");
    expect(ctx.db.all("posTenantPayment")).toHaveLength(0);
    expect(ctx.db.all("accountTransaction")).toHaveLength(0);
  });

  it("rolls back the cash when saving the payment fails", async () => {
    const ctx = await setup();
    await ctx.run((tx) => recordShopSale(tx, saleInput(onAccount)));
    ctx.db.failOn.add("posTenantPayment");
    await expect(ctx.run((tx) => recordShopAccountPayment(tx, payment()))).rejects.toThrow();
    expect(cash(ctx)).toBe(0);
    expect(ctx.db.all("accountTransaction")).toHaveLength(0);
  });

  it("two payments at once can never pay more than is owed", async () => {
    const ctx = await setup();
    await ctx.run((tx) => recordShopSale(tx, saleInput(onAccount))); // 9.50
    const results = await Promise.allSettled([
      ctx.run((tx) => recordShopAccountPayment(tx, payment({ amount: 6 }))),
      ctx.run((tx) => recordShopAccountPayment(tx, payment({ amount: 6 }))),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(String(rejected.reason?.message)).toMatch(/cannot be more than the \$3\.50 owed/);
    expect(ctx.db.all("posTenantPayment")).toHaveLength(1);
    expect(await balance(ctx)).toBe(3.5);
    expect(cash(ctx)).toBe(6);
  });
});

describe("listShopAccounts", () => {
  it("lists every Tenant with sales and their balance; voided sales do not count", async () => {
    const ctx = await setup();
    await ctx.run((tx) => recordShopSale(tx, saleInput(onAccount))); // t1 owes 9.50
    await ctx.run((tx) =>
      recordShopSale(tx, saleInput({ lines: [{ productId: "p1", quantity: 2 }] }, { tenantId: "t2" })),
    ); // t2 paid 2
    const t2Owed = await ctx.run((tx) =>
      recordShopSale(
        tx,
        saleInput({ ...onAccount, lines: [{ productId: "p1", quantity: 1 }] }, { tenantId: "t2" }),
      ),
    );
    await ctx.run((tx) => recordShopAccountPayment(tx, payment({ amount: 2.5 })));
    await ctx.run((tx) => voidShopSale(tx, voidInput(t2Owed.sale.id)));

    const rows = await ctx.run((tx) => listShopAccounts(tx, C));
    expect(
      rows.map((r) => [r.tenant.displayName, r.saleCount, r.totalSales, r.totalPayments, r.outstandingBalance]),
    ).toEqual([
      ["Amina", 1, 9.5, 2.5, 7],
      ["Bilan", 1, 2, 0, 0],
    ]);
    const withBalance = await ctx.run((tx) => listShopAccounts(tx, C, { hasBalance: true }));
    expect(withBalance.map((r) => r.tenant.id)).toEqual(["t1"]);
    const searched = await ctx.run((tx) => listShopAccounts(tx, C, { search: "bil" }));
    expect(searched.map((r) => r.tenant.id)).toEqual(["t2"]);
  });
});

describe("voidShopSale", () => {
  it("returns stock to the exact batches, reverses the cash, and marks the sale Voided", async () => {
    const ctx = await setup();
    const { sale } = await ctx.run((tx) => recordShopSale(tx, saleInput())); // 9.50 paid
    expect(batchLeft(ctx)).toEqual([0, 8, 2]);
    expect(cash(ctx)).toBe(9.5);

    const { sale: voided } = await ctx.run((tx) =>
      voidShopSale(tx, voidInput(sale.id, { reason: " Rang up twice " })),
    );
    expect(voided).toMatchObject({
      status: "VOIDED",
      voidedAt: voidAt,
      voidedById: "admin1",
      voidReason: "Rang up twice",
      grandTotal: 9.5,
      amountPaid: 9.5,
    });
    expect(batchLeft(ctx)).toEqual([5, 10, 3]);
    expect(onHand(ctx, "p1")).toBe(15);
    expect(onHand(ctx, "p2")).toBe(3);

    const returns = ctx.db.all("stockBatchDraw").filter((d) => d.sourceType === "SHOP_SALE_VOID");
    expect(returns.map((d) => [d.quantity, d.costPerUnit])).toEqual([
      [-5, 0.4],
      [-2, 0.6],
      [-1, 1],
    ]);

    const reversal = ctx.db.all("accountTransaction").find((t) => t.referenceType === "SHOP_SALE_VOID")!;
    expect(reversal).toMatchObject({ accountId: "cash", type: "DEBIT", amount: 9.5, referenceId: sale.id });
    expect(voided.voidCashAndBankTransactionId).toBe(reversal.id);
    expect(cash(ctx)).toBe(0);
    expect(ctx.db.all("posSale")).toHaveLength(1);
  });

  it("keeps the Stock valuation right for dates before and after the void", async () => {
    const ctx = await setup();
    const { sale } = await ctx.run((tx) => recordShopSale(tx, saleInput()));
    await ctx.run((tx) => voidShopSale(tx, voidInput(sale.id)));
    const value = (asOf: string) =>
      buildStockValuation({
        asOf: new Date(asOf),
        items: [],
        batches: ctx.db.all("stockBatch") as never,
        draws: ctx.db.all("stockBatchDraw") as never,
      }).totals.value;
    expect(value("2026-10-01T00:00:00Z")).toBe(11); // 2 + 6 + 3
    expect(value("2026-10-03T00:00:00Z")).toBe(6.8); // after the sale: 4.8 + 2
    expect(value("2026-10-06T00:00:00Z")).toBe(11); // back after the void
  });

  it("a Shop Account sale: its owed amount stops counting and no cash moves", async () => {
    const ctx = await setup();
    const { sale } = await ctx.run((tx) => recordShopSale(tx, saleInput(onAccount)));
    expect(await balance(ctx)).toBe(9.5);
    await ctx.run((tx) => voidShopSale(tx, voidInput(sale.id)));
    expect(await balance(ctx)).toBe(0);
    expect(ctx.db.all("accountTransaction")).toHaveLength(0);
    expect(ctx.db.all("posSale")[0].voidCashAndBankTransactionId).toBeNull();
  });

  it("refuses a second void, also when two run at once", async () => {
    const ctx = await setup();
    const { sale } = await ctx.run((tx) => recordShopSale(tx, saleInput()));
    const results = await Promise.allSettled([
      ctx.run((tx) => voidShopSale(tx, voidInput(sale.id))),
      ctx.run((tx) => voidShopSale(tx, voidInput(sale.id))),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await expect(ctx.run((tx) => voidShopSale(tx, voidInput(sale.id)))).rejects.toThrow(
      "This sale is already voided",
    );
    expect(batchLeft(ctx)).toEqual([5, 10, 3]);
    expect(cash(ctx)).toBe(0);
    expect(ctx.db.all("accountTransaction").filter((t) => t.referenceType === "SHOP_SALE_VOID")).toHaveLength(1);
  });

  it("needs a reason", async () => {
    const ctx = await setup();
    const { sale } = await ctx.run((tx) => recordShopSale(tx, saleInput()));
    await expect(ctx.run((tx) => voidShopSale(tx, voidInput(sale.id, { reason: "" })))).rejects.toThrow(
      "A reason is required to void a sale",
    );
  });

  it("refuses when the Tenant already paid off the owed amount", async () => {
    const ctx = await setup();
    const { sale } = await ctx.run((tx) =>
      recordShopSale(tx, saleInput({ paymentStatus: "PARTIAL_PAID", amountPaid: 4 })),
    ); // owes 5.50
    await ctx.run((tx) => recordShopAccountPayment(tx, payment({ amount: 5 })));
    await expect(ctx.run((tx) => voidShopSale(tx, voidInput(sale.id)))).rejects.toThrow(
      /already paid \$5\.00 of this sale's \$5\.50/,
    );
    expect(batchLeft(ctx)).toEqual([0, 8, 2]);
    expect(ctx.db.all("posSale")[0].status).toBe("COMPLETED");
  });

  it("refuses a sale from before Stock Batches", async () => {
    const ctx = await setup();
    const legacy = ctx.db.seed("posSale", {
      companyId: C,
      tenantId: "t1",
      saleNumber: "POS-00099",
      amountPaid: 1,
      amountOwed: 0,
      grandTotal: 1,
      status: undefined,
    });
    ctx.db.seed("posSaleLineItem", { companyId: C, saleId: legacy.id, productId: "p1", quantity: 1 });
    await expect(ctx.run((tx) => voidShopSale(tx, voidInput(legacy.id as string)))).rejects.toThrow(
      "recorded before Stock Batches",
    );
  });
});

describe("returnDrawnStock", () => {
  it("refuses to return the same stock twice", async () => {
    const ctx = await setup();
    const { lines } = await ctx.run((tx) => recordShopSale(tx, saleInput()));
    const args = {
      companyId: C,
      kind: "SHOP_PRODUCT" as const,
      itemId: "p1",
      source: { type: "SHOP_SALE_LINE" as const, id: lines[0].id },
      returnAs: { type: "SHOP_SALE_VOID" as const, id: lines[0].id },
      returnedAt: voidAt,
    };
    await ctx.run((tx) => returnDrawnStock(tx, args));
    await expect(ctx.run((tx) => returnDrawnStock(tx, args))).rejects.toThrow("already been returned");
    expect(onHand(ctx, "p1")).toBe(15);
  });
});

describe("discount at the till", () => {
  it("is stored on the sale and taken off what is paid", async () => {
    const ctx = await setup();
    const { sale } = await ctx.run((tx) =>
      recordShopSale(tx, saleInput({ discount: 1.5 }, { canDiscount: true })),
    );
    expect(sale).toMatchObject({ subtotal: 9.5, discountAmount: 1.5, grandTotal: 8, amountPaid: 8 });
    expect(cash(ctx)).toBe(8);
  });

  it("is refused for a cashier without permission", async () => {
    const ctx = await setup();
    await expect(ctx.run((tx) => recordShopSale(tx, saleInput({ discount: 1 })))).rejects.toThrow(
      "You are not allowed to give a discount",
    );
  });
});
