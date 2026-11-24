import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { ensureChartOfAccounts, getLedgerTotals } from "@/services/books/books.service";
import {
  cancelBulkUtilityBillPaymentTx,
  cancelBulkUtilityBillTx,
  createBulkUtilityBillTx,
  recordBulkUtilityBillPaymentTx,
} from "./bulk-utility-bill.service";

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const r2 = (n: number) => Math.round(n * 100) / 100;
const september = { periodStart: day("2026-09-01"), periodEnd: day("2026-09-30"), billDate: day("2026-10-03") };

async function setup() {
  const db = new FakePrisma();
  db.seed("company", { id: C, currency: "USD" });
  db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 5000, isDeleted: false, isActive: true });
  db.seed("account", { id: "poor", companyId: C, name: "Petty cash", balance: 100, isDeleted: false, isActive: true });
  db.seed("building", { id: "b1", companyId: C, name: "Hodan Towers", isDeleted: false });
  db.seed("building", { id: "b2", companyId: C, name: "Bakara Plaza", isDeleted: false });
  db.seed("supplier", { id: "beco", companyId: C, name: "BECO", isActive: true });
  db.seed("utilityCompany", {
    id: "elec",
    parentCompanyId: C,
    name: "Our Electricity",
    type: "ELECTRICITY",
    isOwnCompanyUtility: true,
    isDeleted: false,
    isActive: true,
    ratePerUnit: 0.4,
    buyingRate: 0.3,
    unitLabel: "kWh",
    supplierId: "beco",
    assignedBuildingIds: [],
  });
  db.seed("utilityCompany", {
    id: "waste",
    parentCompanyId: C,
    name: "Our Waste",
    type: "WASTE",
    isOwnCompanyUtility: true,
    isDeleted: false,
    isActive: true,
    fixedAmount: 10,
    buyingRate: 120,
    unitLabel: "",
    supplierId: null,
    assignedBuildingIds: ["b1"],
  });
  db.seed("utilityCompany", {
    id: "external",
    parentCompanyId: C,
    name: "City Water",
    type: "WATER",
    isOwnCompanyUtility: false,
    isDeleted: false,
    assignedBuildingIds: [],
  });
  db.seed("booksSettings", { companyId: C, booksStartDate: day("2026-09-01"), chartVersion: 0, lastManualJournalNumber: 0 });
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withCashAndBankTransaction(work, { client: db.runner });
  const opening = Object.fromEntries(db.all("account").map((a) => [a.id, a.balance as number]));
  return { db, run, opening };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

async function ledger(ctx: Ctx, where: Record<string, unknown>, side: "debit" | "credit") {
  const account = ctx.db.all("ledgerAccount").find((a) => Object.entries(where).every(([k, v]) => a[k] === v));
  if (!account) return 0;
  const t = (await getLedgerTotals(ctx.db.direct, C)).get(account.id as string);
  if (!t) return 0;
  return r2(side === "debit" ? t.debit - t.credit : t.credit - t.debit);
}

/** Owed to Suppliers == Σ unpaid bill balances; every entry balanced; cash == ledger. */
async function expectInvariants(ctx: Ctx) {
  const unpaid = r2(
    ctx.db
      .all("bulkUtilityBill")
      .filter((b) => b.status !== "CANCELLED")
      .reduce((s, b) => s + (b.balance as number), 0),
  );
  expect({ owed: await ledger(ctx, { systemKey: "OWED_TO_UTILITY_PROVIDERS" }, "credit") }).toEqual({ owed: unpaid });
  const perEntry = new Map<string, number>();
  for (const l of ctx.db.all("journalLine")) {
    const k = l.journalEntryId as string;
    perEntry.set(k, (perEntry.get(k) ?? 0) + Math.round(((l.debit as number) - (l.credit as number)) * 100));
  }
  expect([...perEntry.values()].filter((v) => v !== 0)).toEqual([]);
  for (const a of ctx.db.all("account")) {
    const moved = r2((a.balance as number) - ctx.opening[a.id as string]);
    expect({ id: a.id, ledger: await ledger(ctx, { cashAndBankAccountId: a.id }, "debit") }).toEqual({ id: a.id, ledger: moved });
  }
}

const newBill = (ctx: Ctx, over: Partial<{ utilityCompanyId: string; buildingId: string; usage: unknown; totalAmount: unknown; periodStart: Date; periodEnd: Date }> = {}) =>
  ctx.run((tx) =>
    createBulkUtilityBillTx(tx, {
      companyId: C,
      utilityCompanyId: over.utilityCompanyId ?? "elec",
      buildingId: over.buildingId ?? "b1",
      bill: {
        ...september,
        ...(over.periodStart ? { periodStart: over.periodStart } : {}),
        ...(over.periodEnd ? { periodEnd: over.periodEnd } : {}),
        usage: "usage" in over ? over.usage : 10000,
        totalAmount: over.totalAmount,
      },
      createdById: "admin",
    }),
  );

const pay = (ctx: Ctx, billId: string, amount: number, accountId = "cash") =>
  ctx.run((tx) =>
    recordBulkUtilityBillPaymentTx(tx, {
      companyId: C,
      billId,
      amount,
      accountId,
      paidAt: day("2026-10-05"),
      recordedById: "admin",
    }),
  );

describe("Bulk Utility Bill service", () => {
  it("a bill posts Utility Purchases / Owed to Suppliers with the Building", async () => {
    const ctx = await setup();
    const bill = await newBill(ctx);
    expect(bill).toMatchObject({ totalAmount: 3000, suggestedTotal: 3000, balance: 3000, status: "UNPAID", supplierId: "beco" });
    expect(await ledger(ctx, { systemKey: "UTILITY_PURCHASES" }, "debit")).toBe(3000);
    expect(await ledger(ctx, { systemKey: "OWED_TO_UTILITY_PROVIDERS" }, "credit")).toBe(3000);
    const entry = ctx.db.all("journalEntry").find((e) => e.sourceType === "BULK_UTILITY_BILL");
    expect(entry?.sourceId).toBe(bill.id);
    expect(ctx.db.all("journalLine").every((l) => l.buildingId === "b1")).toBe(true);
    await expectInvariants(ctx);
  });

  it("a waste bill is an amount; external providers and unserved Buildings are refused", async () => {
    const ctx = await setup();
    const waste = await newBill(ctx, { utilityCompanyId: "waste", usage: undefined });
    expect(waste).toMatchObject({ usage: null, totalAmount: 120 });
    await expect(newBill(ctx, { utilityCompanyId: "waste", buildingId: "b2", usage: undefined })).rejects.toThrow(
      /does not serve Bakara Plaza/,
    );
    await expect(newBill(ctx, { utilityCompanyId: "external" })).rejects.toThrow(/in-house/);
    await expectInvariants(ctx);
  });

  it("one bill per Building, period and utility (a cancelled one frees it)", async () => {
    const ctx = await setup();
    const first = await newBill(ctx);
    await expect(newBill(ctx, { periodStart: day("2026-09-15"), periodEnd: day("2026-10-14") })).rejects.toThrow(
      /already has a Our Electricity bill/,
    );
    // Another Building or another month is fine.
    await newBill(ctx, { buildingId: "b2" });
    await newBill(ctx, { periodStart: day("2026-10-01"), periodEnd: day("2026-10-31") });
    await ctx.run((tx) => cancelBulkUtilityBillTx(tx, { companyId: C, billId: first.id as string, reason: "Typo" }));
    const again = await newBill(ctx, { totalAmount: 3100 });
    expect(again.totalAmount).toBe(3100);
    await expectInvariants(ctx);
  });

  it("part payments: cash, journal and status move together; Paid at the end", async () => {
    const ctx = await setup();
    const bill = await newBill(ctx);
    const p1 = await pay(ctx, bill.id as string, 1000);
    let row = ctx.db.all("bulkUtilityBill")[0];
    expect(row).toMatchObject({ paidAmount: 1000, balance: 2000, status: "PART_PAID" });
    expect(ctx.db.all("account").find((a) => a.id === "cash")?.balance).toBe(4000);
    const p1Row = ctx.db.all("bulkUtilityBillPayment").find((p) => p.id === p1.id)!;
    const txn = ctx.db.all("accountTransaction").find((t) => t.id === p1Row.cashAndBankTransactionId);
    expect(txn).toMatchObject({ referenceType: "BULK_UTILITY_BILL_PAYMENT", referenceId: p1.id, type: "DEBIT", amount: 1000 });
    await expectInvariants(ctx);

    await pay(ctx, bill.id as string, 2000);
    row = ctx.db.all("bulkUtilityBill")[0];
    expect(row).toMatchObject({ paidAmount: 3000, balance: 0, status: "PAID" });
    await expect(pay(ctx, bill.id as string, 1)).rejects.toThrow(/already paid/);
    await expectInvariants(ctx);
  });

  it("cannot overpay, nor overdraw the Cash & Bank Account", async () => {
    const ctx = await setup();
    const bill = await newBill(ctx);
    await pay(ctx, bill.id as string, 1000);
    await expect(pay(ctx, bill.id as string, 2000.01)).rejects.toThrow(/more than the balance of \$2,000.00/);
    await expect(pay(ctx, bill.id as string, 500, "poor")).rejects.toThrow(/Insufficient balance in Petty cash/);
    expect(ctx.db.all("bulkUtilityBillPayment")).toHaveLength(1);
    expect(ctx.db.all("account").find((a) => a.id === "poor")?.balance).toBe(100);
    await expectInvariants(ctx);
  });

  it("a failed journal write rolls back the payment and its cash", async () => {
    const ctx = await setup();
    const bill = await newBill(ctx);
    ctx.db.failOn.add("journalLine");
    await expect(pay(ctx, bill.id as string, 1000)).rejects.toThrow();
    ctx.db.failOn.clear();
    expect(ctx.db.all("bulkUtilityBillPayment")).toHaveLength(0);
    expect(ctx.db.all("account").find((a) => a.id === "cash")?.balance).toBe(5000);
    expect(ctx.db.all("bulkUtilityBill")[0]).toMatchObject({ balance: 3000, status: "UNPAID" });
    await expectInvariants(ctx);
  });

  it("refuses a payment dated before the Books Start Date", async () => {
    const ctx = await setup();
    const bill = await newBill(ctx);
    await expect(
      ctx.run((tx) =>
        recordBulkUtilityBillPaymentTx(tx, { companyId: C, billId: bill.id as string, amount: 10, accountId: "cash", paidAt: day("2026-08-01") }),
      ),
    ).rejects.toThrow(/before the Books Start Date/);
  });

  it("cancel rules: a bill with payments can't be cancelled; cancelling a payment is a Reversal", async () => {
    const ctx = await setup();
    const bill = await newBill(ctx);
    const p = await pay(ctx, bill.id as string, 1200);
    await expect(
      ctx.run((tx) => cancelBulkUtilityBillTx(tx, { companyId: C, billId: bill.id as string, reason: "Wrong" })),
    ).rejects.toThrow(/Cancel its payments first/);
    await expect(
      ctx.run((tx) => cancelBulkUtilityBillPaymentTx(tx, { companyId: C, paymentId: p.id as string, reason: " " })),
    ).rejects.toThrow(/reason/);

    await ctx.run((tx) => cancelBulkUtilityBillPaymentTx(tx, { companyId: C, paymentId: p.id as string, reason: "Bounced" }));
    expect(ctx.db.all("account").find((a) => a.id === "cash")?.balance).toBe(5000);
    expect(ctx.db.all("bulkUtilityBill")[0]).toMatchObject({ paidAmount: 0, balance: 3000, status: "UNPAID" });
    const paymentEntries = ctx.db.all("journalEntry").filter((e) => e.sourceId === p.id);
    expect(paymentEntries.length).toBe(2);
    await expectInvariants(ctx);
    await expect(
      ctx.run((tx) => cancelBulkUtilityBillPaymentTx(tx, { companyId: C, paymentId: p.id as string, reason: "Again" })),
    ).rejects.toThrow(/already cancelled/);

    await ctx.run((tx) => cancelBulkUtilityBillTx(tx, { companyId: C, billId: bill.id as string, reason: "Duplicate" }));
    const row = ctx.db.all("bulkUtilityBill")[0];
    expect(row).toMatchObject({ status: "CANCELLED", cancelReason: "Duplicate" });
    expect(row.periodKey).toMatch(/:cancelled:/);
    expect(await ledger(ctx, { systemKey: "UTILITY_PURCHASES" }, "debit")).toBe(0);
    await expectInvariants(ctx);
  });

  it("Owed to Suppliers stays equal to unpaid balances across a mixed sequence", async () => {
    const ctx = await setup();
    const a = await newBill(ctx);
    const b = await newBill(ctx, { buildingId: "b2", usage: 2000, totalAmount: 640.5 });
    const w = await newBill(ctx, { utilityCompanyId: "waste", usage: undefined });
    await expectInvariants(ctx);
    await pay(ctx, a.id as string, 999.99);
    await expectInvariants(ctx);
    const pb = await pay(ctx, b.id as string, 640.5);
    await pay(ctx, w.id as string, 20);
    await expectInvariants(ctx);
    await ctx.run((tx) => cancelBulkUtilityBillPaymentTx(tx, { companyId: C, paymentId: pb.id as string, reason: "Wrong bill" }));
    await ctx.run((tx) => cancelBulkUtilityBillTx(tx, { companyId: C, billId: b.id as string, reason: "Wrong bill" }));
    await expectInvariants(ctx);
    expect(await ledger(ctx, { systemKey: "OWED_TO_UTILITY_PROVIDERS" }, "credit")).toBe(r2(3000 - 999.99 + 120 - 20));
  });
});
