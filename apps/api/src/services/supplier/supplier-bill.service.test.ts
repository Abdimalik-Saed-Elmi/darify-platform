import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { ensureChartOfAccounts, getLedgerTotals } from "@/services/books/books.service";
import { previewBooksCatchUp, runBooksCatchUp } from "@/services/books/books-catch-up.service";
import {
  cancelSupplierBillTx,
  cancelSupplierPaymentTx,
  createSupplierBillTx,
  getSupplierProfile,
  listSupplierAccounts,
  recordSupplierPaymentTx,
} from "./supplier-bill.service";
import { nextSupplierBillNumber, planSupplierBill, supplierTotals } from "./supplier-rules";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

// The books read stock and shop through their module ports (P2-1); plug them in as the app does.
registerBooksModulePorts();

const C = "c1";
const start = new Date("2026-10-01T00:00:00Z");
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const r2 = (n: number) => Math.round(n * 100) / 100;

async function setup(options: { started?: boolean } = {}) {
  const db = new FakePrisma();
  db.defaults.expenseCategory = { isActive: true, isDeleted: false };
  db.seed("company", { id: C, currency: "USD" });
  db.seed("account", { id: "bank", companyId: C, name: "Salaam Bank", balance: 5000, isDeleted: false, isActive: true });
  db.seed("expenseCategory", { id: "repairs", companyId: C, name: "Repairs" });
  db.seed("building", { id: "b1", companyId: C, name: "Tower A", isDeleted: false });
  db.seed("supplier", { id: "s1", companyId: C, name: "Hormuud Plumbing", isActive: true });
  await ensureChartOfAccounts(db.direct, C);
  if (options.started !== false) {
    await db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: start } });
  }
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

async function owedToSuppliers(ctx: Ctx) {
  const account = ctx.db.all("ledgerAccount").find((a) => a.systemKey === "OWED_TO_UTILITY_PROVIDERS")!;
  const t = (await getLedgerTotals(ctx.db.direct, C)).get(account.id as string);
  return t ? r2(t.credit - t.debit) : 0;
}
async function ledger(ctx: Ctx, where: Record<string, unknown>) {
  const account = ctx.db.all("ledgerAccount").find((a) => Object.entries(where).every(([k, v]) => a[k] === v));
  const t = account ? (await getLedgerTotals(ctx.db.direct, C)).get(account.id as string) : undefined;
  return t ? r2(t.debit - t.credit) : 0;
}
const openBalances = (ctx: Ctx) =>
  r2(ctx.db.all("supplierBill").filter((b) => b.status !== "CANCELLED").reduce((s, b) => s + (b.balance as number), 0));

const newBill = (ctx: Ctx, over: Record<string, unknown> = {}) =>
  ctx.run((tx) =>
    createSupplierBillTx(tx, {
      companyId: C,
      supplierId: "s1",
      bill: { description: "Pipe repairs, 3rd floor", amount: 900, categoryId: "repairs", billDate: "2026-10-05", dueDate: "2026-10-20", buildingId: "b1", ...over },
      now: day("2026-10-10"),
    }),
  );

describe("Supplier rules", () => {
  it("numbers bills SB-0001 onwards", () => {
    expect(nextSupplierBillNumber([])).toBe("SB-0001");
    expect(nextSupplierBillNumber(["SB-0009", "SB-0002"])).toBe("SB-0010");
  });
  it("needs a description, a positive amount and an Expense Category", () => {
    expect(() => planSupplierBill({ amount: 10, categoryId: "x" })).toThrow(/what the bill is for/);
    expect(() => planSupplierBill({ description: "x", amount: 0, categoryId: "x" })).toThrow(/amount/);
    expect(() => planSupplierBill({ description: "x", amount: 5 })).toThrow(/Expense Category/);
  });
  it("totals: billed, paid, outstanding and overdue", () => {
    const t = supplierTotals({
      bills: [
        { totalAmount: 900, balance: 400, status: "PART_PAID", dueDate: day("2026-10-01") },
        { totalAmount: 100, balance: 0, status: "CANCELLED", dueDate: null },
      ],
      payments: [{ amount: 500 }],
      paidAtPurchase: 50,
      now: day("2026-10-15"),
    });
    expect(t).toMatchObject({ billed: 900, paid: 500, outstanding: 400, overdue: 400, openBills: 1, totalBought: 950 });
  });
});

describe("Supplier Bills and payments", () => {
  it("a bill posts the expense against Owed to Suppliers; payments clear it from Cash & Bank", async () => {
    const ctx = await setup();
    const bill = await newBill(ctx);
    expect(bill.billNumber).toBe("SB-0001");
    expect(await owedToSuppliers(ctx)).toBe(900);
    expect(await ledger(ctx, { systemKey: "REPAIRS_MAINTENANCE" })).toBe(900);

    const p1 = await ctx.run((tx) =>
      recordSupplierPaymentTx(tx, { companyId: C, billId: bill.id, amount: 500, accountId: "bank", paidAt: day("2026-10-12") }),
    );
    expect(await owedToSuppliers(ctx)).toBe(400);
    expect(openBalances(ctx)).toBe(400);
    expect(ctx.db.all("account")[0].balance).toBe(4500);
    expect(await ledger(ctx, { cashAndBankAccountId: "bank" })).toBe(-500);
    expect(ctx.db.all("supplierBill")[0].status).toBe("PART_PAID");

    await expect(
      ctx.run((tx) => recordSupplierPaymentTx(tx, { companyId: C, billId: bill.id, amount: 401, accountId: "bank", paidAt: day("2026-10-12") })),
    ).rejects.toThrow(/more than the balance/);
    await expect(ctx.run((tx) => cancelSupplierBillTx(tx, { companyId: C, billId: bill.id, reason: "x" }))).rejects.toThrow(/payments first/);

    await ctx.run((tx) => cancelSupplierPaymentTx(tx, { companyId: C, paymentId: p1.id, reason: "Wrong account" }));
    expect(await owedToSuppliers(ctx)).toBe(900);
    expect(ctx.db.all("account")[0].balance).toBe(5000);

    await ctx.run((tx) => cancelSupplierBillTx(tx, { companyId: C, billId: bill.id, reason: "Duplicate" }));
    expect(await owedToSuppliers(ctx)).toBe(0);
    expect(await ledger(ctx, { systemKey: "REPAIRS_MAINTENANCE" })).toBe(0);
  });

  it("the profile shows totals, bills, payments and a running statement", async () => {
    const ctx = await setup();
    const bill = await newBill(ctx);
    await newBill(ctx, { description: "Tap replacement", amount: 100, billDate: "2026-10-08", dueDate: null });
    await ctx.run((tx) => recordSupplierPaymentTx(tx, { companyId: C, billId: bill.id, amount: 900, accountId: "bank", paidAt: day("2026-10-12") }));

    const profile = await getSupplierProfile(C, "s1", day("2026-10-25"), ctx.db.direct);
    expect(profile.totals).toMatchObject({ billed: 1000, paid: 900, outstanding: 100, overdue: 0, openBills: 1 });
    expect(profile.bills.map((b) => b.number)).toEqual(["SB-0002", "SB-0001"]);
    expect(profile.statement.map((s) => [s.label, s.balance])).toEqual([
      ["SB-0001", 900],
      ["SB-0002", 1000],
      ["Payment · SB-0001", 100],
    ]);
    const list = await listSupplierAccounts(C, {}, day("2026-10-25"), ctx.db.direct);
    expect(list.summary).toMatchObject({ suppliers: 1, billed: 1000, paid: 900, outstanding: 100, owingSuppliers: 1 });
  });

  it("bills and payments saved before the books started are posted by the catch-up", async () => {
    const ctx = await setup({ started: false });
    const bill = await newBill(ctx);
    await ctx.run((tx) => recordSupplierPaymentTx(tx, { companyId: C, billId: bill.id, amount: 300, accountId: "bank", paidAt: day("2026-10-12") }));
    expect(ctx.db.all("journalEntry")).toHaveLength(0);

    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: start } });
    expect((await previewBooksCatchUp(ctx.db.direct, C)).counts).toEqual({ SUPPLIER_BILL: 1, SUPPLIER_PAYMENT: 1 });
    await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(await owedToSuppliers(ctx)).toBe(600);
    expect(openBalances(ctx)).toBe(600);
  });
});
