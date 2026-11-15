import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { postCashAndBank, withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { planPaymentEntries } from "@/services/financial/cash-and-bank-rules";
import { emptyCharges, type ChargeAmounts } from "@/services/financial/charges";
import { recordSupplierPayoutTx, supplierLedgerBalances } from "@/services/supplier/supplier-bill.service";
import { ensureChartOfAccounts, getLedgerTotals } from "@/services/books/books.service";
import { supplierUtilityBalances } from "@/services/books/books-subledgers.service";
import { recordPaymentInBooks, syncInvoiceBooks } from "./rent-postings.service";
import { invoiceSupplierShares, paymentSupplierCollections } from "@/services/books/supplier-utility-rules";
import { repostSupplierUtilities } from "./supplier-utility-repost.service";
import { isBooksCatchUpRunning, startBackgroundCatchUp } from "@/services/books/books-catch-up.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { markSupplierUtilitiesStale, stampSupplierUtilityVersion, supplierUtilityRepostDue } from "@/services/books/supplier-utility-version";

// The books read stock and shop through their module ports (P2-1); plug them in as the app does.
registerBooksModulePorts();

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const r2 = (n: number) => Math.round(n * 100) / 100;
const ch = (c: Partial<ChargeAmounts>): ChargeAmounts => ({ ...emptyCharges(), ...c });

describe("supplier utility rules", () => {
  it("the Supplier's share is units × buying rate, never more than the charge; flat fees and no-Supplier stay Company income", () => {
    expect(
      invoiceSupplierShares([
        { type: "ELECTRICITY", amount: 40, unitsUsed: 100, supplierId: "s1", buyingRate: 0.33 },
        { type: "WATER", amount: 3, unitsUsed: 10, supplierId: "s2", buyingRate: 1 },
        { type: "WASTE", amount: 5, unitsUsed: null, supplierId: "s3", buyingRate: 40 },
        { type: "ELECTRICITY", amount: 10, unitsUsed: 25, supplierId: null, buyingRate: 0.33 },
      ]),
    ).toEqual([
      { type: "ELECTRICITY", supplierId: "s1", amount: 33 },
      { type: "WATER", supplierId: "s2", amount: 3 },
    ]);
  });

  it("payments move the share in proportion, and exactly all of it once the utility is paid", () => {
    const shares = [{ type: "ELECTRICITY" as const, supplierId: "s1", amount: 33 }];
    const charges = ch({ ELECTRICITY: 40 });
    const first = paymentSupplierCollections({ shares, charges, paidBefore: ch({}), paidNow: ch({ ELECTRICITY: 13.33 }) });
    const second = paymentSupplierCollections({ shares, charges, paidBefore: ch({ ELECTRICITY: 13.33 }), paidNow: ch({ ELECTRICITY: 26.67 }) });
    expect(first).toEqual([{ supplierId: "s1", amount: 11 }]);
    expect(r2(first[0].amount + second[0].amount)).toBe(33);
  });
});

async function setup() {
  const db = new FakePrisma();
  db.defaults.financialPayment = { isDeleted: false, status: "PAID" };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.seed("company", { id: C, currency: "USD" });
  db.seed("account", { id: "bank", companyId: C, name: "Salaam Bank", balance: 1000, isDeleted: false, isActive: true });
  db.seed("supplier", { id: "blue", companyId: C, name: "Blue Sky Energy", isActive: true });
  db.seed("utilityCompany", {
    id: "power",
    parentCompanyId: C,
    name: "ST-Power supply",
    type: "ELECTRICITY",
    isOwnCompanyUtility: true,
    ratePerUnit: 0.4,
    buyingRate: 0.33,
    supplierId: "blue",
    isDeleted: false,
  });
  db.seed("booksSettings", { companyId: C, booksStartDate: day("2026-09-01"), chartVersion: 0, lastManualJournalNumber: 0, utilitySupplierVersion: 1 });
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

async function balance(ctx: Ctx, systemKey: string) {
  const a = ctx.db.all("ledgerAccount").find((x) => x.systemKey === systemKey)!;
  const t = (await getLedgerTotals(ctx.db.asGlobalClient, C)).get(a.id as string);
  return t ? r2(t.credit - t.debit) : 0;
}

/** Rent 300 on the Company's Unit + 100 kWh of electricity at $0.40 (Blue Sky's share 100 × 0.33 = 33). */
async function issue(ctx: Ctx) {
  ctx.db.seed("invoice", {
    id: "i1",
    companyId: C,
    invoiceNumber: "INV-1",
    tenantId: "t1",
    unitId: "u1",
    buildingId: "b1",
    totalAmount: 340,
    rentAmount: 300,
    securityDepositAmount: null,
    includesSecurityDeposit: false,
    electricityAmount: 40,
    waterAmount: null,
    wasteAmount: null,
    paidAmount: 0,
    balance: 340,
    status: "PENDING",
    dueDate: day("2026-09-05"),
    invoiceDate: day("2026-09-02"),
    isDeleted: false,
  });
  ctx.db.seed("utilityCharge", {
    id: "uc1",
    companyId: C,
    type: "ELECTRICITY",
    utilityCompanyId: "power",
    invoiceId: "i1",
    unitId: "u1",
    leaseId: "l1",
    tenantId: "t1",
    unitsUsed: 100,
    amount: 40,
    periodStart: day("2026-08-01"),
    periodEnd: day("2026-08-31"),
    isDeleted: false,
  });
  await ctx.run((tx) => syncInvoiceBooks(tx, { companyId: C, invoiceId: "i1" }));
}

async function pay(ctx: Ctx, id: string, amount: number, allocation: ChargeAmounts, paidAt: string) {
  await ctx.run(async (tx) => {
    const payment = await tx.financialPayment.create({
      data: {
        id,
        companyId: C,
        invoiceId: "i1",
        unitId: "u1",
        tenantId: "t1",
        amount,
        accountId: "bank",
        paidAt: day(paidAt),
        receiptNumber: `RCT-${id}`,
        allocatedRent: allocation.RENT,
        allocatedDeposit: 0,
        allocatedElectricity: allocation.ELECTRICITY,
        allocatedWater: 0,
        allocatedWaste: 0,
      } as never,
    });
    await postCashAndBank(tx, { companyId: C, entries: planPaymentEntries(payment), referenceType: "PAYMENT", referenceId: payment.id, requireActive: true });
    return recordPaymentInBooks(tx, { companyId: C, payment, allocation });
  });
}

describe("a Supplier's utility, like an Owner's rent", () => {
  it("invoice holds the share, payments make it owed, a payout clears it — books always match the records", async () => {
    const ctx = await setup();
    await issue(ctx);
    expect(await balance(ctx, "UNCOLLECTED_SUPPLIER_UTILITY")).toBe(33);
    expect(await balance(ctx, "UTILITY_INCOME")).toBe(7);

    await pay(ctx, "p1", 320, ch({ RENT: 300, ELECTRICITY: 20 }), "2026-09-03");
    expect(await balance(ctx, "UNCOLLECTED_SUPPLIER_UTILITY")).toBe(16.5);
    expect(await balance(ctx, "OWED_TO_UTILITY_PROVIDERS")).toBe(16.5);

    await pay(ctx, "p2", 20, ch({ ELECTRICITY: 20 }), "2026-09-10");
    expect(await balance(ctx, "UNCOLLECTED_SUPPLIER_UTILITY")).toBe(0);
    expect(await balance(ctx, "OWED_TO_UTILITY_PROVIDERS")).toBe(33);

    const before = await supplierLedgerBalances(ctx.db.asGlobalClient, C, "blue");
    expect(before).toMatchObject({ uncollected: 0, owed: 33, utilityPayable: 33 });
    await expect(
      ctx.run((tx) => recordSupplierPayoutTx(tx, { companyId: C, supplierId: "blue", amount: 40, accountId: "bank", paidAt: day("2026-09-15") })),
    ).rejects.toThrow(/more than the balance/);
    await ctx.run((tx) => recordSupplierPayoutTx(tx, { companyId: C, supplierId: "blue", amount: 33, accountId: "bank", paidAt: day("2026-09-15") }));
    expect(await balance(ctx, "OWED_TO_UTILITY_PROVIDERS")).toBe(0);
    expect(ctx.db.all("account")[0].balance).toBe(1000 + 340 - 33);

    const records = (await supplierUtilityBalances(ctx.db.asGlobalClient, C)).get("blue");
    expect(records).toEqual({ uncollected: 0, collected: 33, paidOut: 33 });
  });

  it("invoices posted the old way are re-posted with the share, on their own dates", async () => {
    const ctx = await setup();
    // Posted before the Provider had a Supplier: all utility was Company income.
    await ctx.db.direct.utilityCompany.update({ where: { id: "power" }, data: { supplierId: null } });
    await issue(ctx);
    await pay(ctx, "p1", 340, ch({ RENT: 300, ELECTRICITY: 40 }), "2026-09-03");
    expect(await balance(ctx, "UTILITY_INCOME")).toBe(40);

    await ctx.db.direct.utilityCompany.update({ where: { id: "power" }, data: { supplierId: "blue" } });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { utilitySupplierVersion: 0 } });
    const out = await repostSupplierUtilities(C, { db: ctx.db.asGlobalClient, run: ctx.run });
    expect(out).toEqual({ invoices: 1, payments: 1, failed: 0, contended: 0 });
    expect(await balance(ctx, "UTILITY_INCOME")).toBe(7);
    expect(await balance(ctx, "OWED_TO_UTILITY_PROVIDERS")).toBe(33);
    expect(await balance(ctx, "UNCOLLECTED_SUPPLIER_UTILITY")).toBe(0);
    // Reversals carry the original's date: nothing moved on the day of the re-post.
    const reversals = ctx.db.all("journalEntry").filter((e) => e.reversalOfId);
    expect(reversals.map((e) => (e.date as Date).toISOString().slice(0, 10)).sort()).toEqual(["2026-09-02", "2026-09-03"]);
    // Once done, it does not run again.
    expect(await repostSupplierUtilities(C, { db: ctx.db.asGlobalClient, run: ctx.run })).toEqual({ invoices: 0, payments: 0, failed: 0, contended: 0 });
  });

  it("S6-F1: the books' background catch-up runs the re-post through the catch-up port's beforeCatchUp, stamps the version and re-posts the Invoice", async () => {
    const ctx = await setup();
    await ctx.db.direct.utilityCompany.update({ where: { id: "power" }, data: { supplierId: null } });
    await issue(ctx);
    expect(await balance(ctx, "UTILITY_INCOME")).toBe(40);
    await ctx.db.direct.utilityCompany.update({ where: { id: "power" }, data: { supplierId: "blue" } });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { utilitySupplierVersion: 0 } });

    // Not called directly: the books' job asks each provider to re-post first (pm's hook), then catches up.
    expect(startBackgroundCatchUp(C, ctx.db.asGlobalClient, { run: ctx.run })).toBe(true);
    for (let i = 0; i < 200 && isBooksCatchUpRunning(C); i++) await new Promise((r) => setTimeout(r, 25));
    expect(isBooksCatchUpRunning(C)).toBe(false);

    expect((await ctx.db.direct.booksSettings.findFirst({ where: { companyId: C } }))?.utilitySupplierVersion).toBe(1);
    expect(await balance(ctx, "UTILITY_INCOME")).toBe(7);
    expect(await balance(ctx, "UNCOLLECTED_SUPPLIER_UTILITY")).toBe(33);
    expect(ctx.db.all("journalEntry").filter((e) => e.reversalOfId)).toHaveLength(1);
  });
});

/**
 * Brief 18 (ledger review of P2-1 slice 7, F3): the re-post's stamp was a lost update.
 *
 * The race, as it was:
 *   1. the re-post reads BooksSettings (utilitySupplierVersion 0: due) and starts walking the Invoices;
 *   2. it re-posts Invoice A with the Provider's Supplier and buying rate as they are then;
 *   3. a user changes the Provider's buying rate (or Supplier); the controller marks the settings
 *      stale, which wrote 0, the very number the re-post had read;
 *   4. the re-post finishes with nothing failed and wrote 1, with no condition.
 * The mark of step 3 is lost. Invoice A keeps the old share for good: Owed to Utility Providers is
 * wrong on the trial balance, nothing is due, nothing alarms.
 *
 * The interleaving is forced here through the re-post's own `run` option (the transaction runner it
 * is handed): the wrapper makes the concurrent change, exactly as UtilityCompanyController does it
 * (the Provider's row, then markSupplierUtilitiesStale), between two steps of the re-post.
 */
describe("Brief 18 (P21S7-F3): a Supplier or buying rate changed while the re-post runs is not lost", () => {
  const version = async (ctx: Ctx) => (await ctx.db.direct.booksSettings.findFirst({ where: { companyId: C } }))!.utilitySupplierVersion;
  const settingsRow = async (ctx: Ctx) => (await ctx.db.direct.booksSettings.findFirst({ where: { companyId: C } }))!;

  /** Posted and paid before the Provider had a Supplier (all utility is Company income), then given Blue Sky at 0.33 and marked stale. */
  async function postedTheOldWayThenStale(ctx: Ctx) {
    await ctx.db.direct.utilityCompany.update({ where: { id: "power" }, data: { supplierId: null } });
    await issue(ctx);
    await pay(ctx, "p1", 340, ch({ RENT: 300, ELECTRICITY: 40 }), "2026-09-03");
    expect(await balance(ctx, "UTILITY_INCOME")).toBe(40);
    await ctx.db.direct.utilityCompany.update({ where: { id: "power" }, data: { supplierId: "blue" } });
    await markSupplierUtilitiesStale(ctx.db.direct, C);
    expect(await version(ctx)).toBe(0);
  }

  /** What UtilityCompanyController.updateUtilityCompany does when the buying rate changes: the row, then the stale mark. */
  async function userChangesBuyingRate(ctx: Ctx, buyingRate: number) {
    await ctx.db.direct.utilityCompany.update({ where: { id: "power" }, data: { buyingRate } });
    await markSupplierUtilitiesStale(ctx.db.direct, C);
  }

  it("the change lands after the Invoice was re-posted and before the stamp: the stamp is refused, the next run re-posts with the new rate, and the Supplier's balance is right", async () => {
    const ctx = await setup();
    await postedTheOldWayThenStale(ctx);

    let changed = false;
    const run = async <T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> => {
      const out = await ctx.run(work);
      if (!changed) {
        changed = true;
        // The re-post has read the settings and re-posted the Invoice at 0.33. Now the rate changes: 100 kWh × 0.20 = 20.
        await userChangesBuyingRate(ctx, 0.2);
      }
      return out;
    };

    const first = await repostSupplierUtilities(C, { db: ctx.db.asGlobalClient, run });
    expect(changed).toBe(true);
    expect(first).toEqual({ invoices: 1, payments: 1, failed: 0, contended: 0 });
    // The first run posted the share as it was when it walked the Invoice: 33, which is now out of date.
    expect(await balance(ctx, "OWED_TO_UTILITY_PROVIDERS")).toBe(33);
    // The user's mark survives: the settings are NOT stamped done (before the fix this was 1, and nothing ran again).
    expect(await version(ctx)).toBeLessThan(1);
    expect(supplierUtilityRepostDue(await settingsRow(ctx))).toBe(true);

    // So the next sync runs the re-post again, and the books carry the new rate.
    const second = await repostSupplierUtilities(C, { db: ctx.db.asGlobalClient, run: ctx.run });
    expect(second).toEqual({ invoices: 1, payments: 1, failed: 0, contended: 0 });
    expect(await balance(ctx, "OWED_TO_UTILITY_PROVIDERS")).toBe(20);
    expect(await balance(ctx, "UTILITY_INCOME")).toBe(20);
    expect(await balance(ctx, "UNCOLLECTED_SUPPLIER_UTILITY")).toBe(0);
    expect(await version(ctx)).toBe(1);
    expect(supplierUtilityRepostDue(await settingsRow(ctx))).toBe(false);

    // Done: a third run does nothing.
    expect(await repostSupplierUtilities(C, { db: ctx.db.asGlobalClient, run: ctx.run })).toEqual({ invoices: 0, payments: 0, failed: 0, contended: 0 });
    expect(await balance(ctx, "OWED_TO_UTILITY_PROVIDERS")).toBe(20);
  });

  it("the change lands after the re-post read the settings and before it re-posts the Invoice: the Invoice takes the new rate, the stamp is still refused, and the extra run changes nothing", async () => {
    const ctx = await setup();
    await postedTheOldWayThenStale(ctx);

    let changed = false;
    const run = async <T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> => {
      if (!changed) {
        changed = true;
        await userChangesBuyingRate(ctx, 0.2);
      }
      return ctx.run(work);
    };

    expect(await repostSupplierUtilities(C, { db: ctx.db.asGlobalClient, run })).toEqual({ invoices: 1, payments: 1, failed: 0, contended: 0 });
    expect(await balance(ctx, "OWED_TO_UTILITY_PROVIDERS")).toBe(20);
    // The re-post cannot know whether it walked the Invoice before or after the change: it stays due.
    expect(supplierUtilityRepostDue(await settingsRow(ctx))).toBe(true);

    const entries = ctx.db.all("journalEntry").length;
    expect(await repostSupplierUtilities(C, { db: ctx.db.asGlobalClient, run: ctx.run })).toEqual({ invoices: 0, payments: 0, failed: 0, contended: 0 });
    expect(ctx.db.all("journalEntry")).toHaveLength(entries);
    expect(await balance(ctx, "OWED_TO_UTILITY_PROVIDERS")).toBe(20);
    expect(await balance(ctx, "UTILITY_INCOME")).toBe(20);
    expect(await version(ctx)).toBe(1);
  });

  // Ledger review R4. The stamp's check and its write may be two commands on MongoDB, so the stamp runs
  // in the re-post's transaction runner. Here the mark commits while the stamp's transaction is open
  // (after its conditional write, before its commit). The fake aborts the later writer with a write
  // conflict, as MongoDB does; the runner runs the stamp again and it refuses. The concurrent change is
  // made in its own transaction because that is how the fake sees a competing write; on MongoDB the
  // controller's plain `$inc` conflicts with the open transaction in the same way.
  it("R4: the change lands while the stamp itself is being written: a write conflict, the stamp is run again and refused", async () => {
    const ctx = await setup();
    await postedTheOldWayThenStale(ctx);

    let calls = 0;
    let stampAttempts = 0;
    const run = async <T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> => {
      calls += 1;
      // One Invoice, so the re-post's second call of the runner is the stamp.
      if (calls !== 2) return ctx.run(work);
      return ctx.run(async (tx) => {
        stampAttempts += 1;
        const out = await work(tx);
        if (stampAttempts === 1) {
          await ctx.run(async (other) => {
            await other.utilityCompany.update({ where: { id: "power" }, data: { buyingRate: 0.2 } });
            await markSupplierUtilitiesStale(other, C);
          });
        }
        return out;
      });
    };

    expect(await repostSupplierUtilities(C, { db: ctx.db.asGlobalClient, run })).toEqual({ invoices: 1, payments: 1, failed: 0, contended: 0 });
    expect(calls).toBe(2);
    // The first attempt's write of 1 never committed; the second attempt found the number changed.
    expect(stampAttempts).toBe(2);
    expect(await version(ctx)).toBe(-1);
    expect(supplierUtilityRepostDue(await settingsRow(ctx))).toBe(true);
    expect(await balance(ctx, "OWED_TO_UTILITY_PROVIDERS")).toBe(33);

    expect(await repostSupplierUtilities(C, { db: ctx.db.asGlobalClient, run: ctx.run })).toEqual({ invoices: 1, payments: 1, failed: 0, contended: 0 });
    expect(await balance(ctx, "OWED_TO_UTILITY_PROVIDERS")).toBe(20);
    expect(await version(ctx)).toBe(1);
  });

  it("with no change in between, the re-post stamps the settings done exactly as before", async () => {
    const ctx = await setup();
    await postedTheOldWayThenStale(ctx);
    expect(await repostSupplierUtilities(C, { db: ctx.db.asGlobalClient, run: ctx.run })).toEqual({ invoices: 1, payments: 1, failed: 0, contended: 0 });
    expect(await version(ctx)).toBe(1);
    expect(await balance(ctx, "OWED_TO_UTILITY_PROVIDERS")).toBe(33);
  });

  it("every stale mark leaves a number no earlier mark left, and always one that is due", async () => {
    const ctx = await setup();
    expect(await version(ctx)).toBe(1);
    const seen: number[] = [];
    for (let i = 0; i < 3; i++) {
      await markSupplierUtilitiesStale(ctx.db.direct, C);
      seen.push(await version(ctx));
      expect(supplierUtilityRepostDue(await settingsRow(ctx))).toBe(true);
    }
    expect(seen).toEqual([0, -1, -2]);
  });

  it("the stamp is written only while the settings still hold the version that was read", async () => {
    const ctx = await setup();
    await markSupplierUtilitiesStale(ctx.db.direct, C);
    const read = await settingsRow(ctx);
    await markSupplierUtilitiesStale(ctx.db.direct, C);

    // The row moved on since `read`: refused, nothing written.
    expect(await stampSupplierUtilityVersion(ctx.db.direct, read.id, read.utilitySupplierVersion)).toBe(false);
    expect(await version(ctx)).toBe(-1);

    // Read again and stamp: accepted. A second stamp with the same reading is refused and changes nothing.
    const again = await settingsRow(ctx);
    expect(await stampSupplierUtilityVersion(ctx.db.direct, again.id, again.utilitySupplierVersion)).toBe(true);
    expect(await version(ctx)).toBe(1);
    expect(await stampSupplierUtilityVersion(ctx.db.direct, again.id, again.utilitySupplierVersion)).toBe(false);
    expect(await version(ctx)).toBe(1);
  });
});
