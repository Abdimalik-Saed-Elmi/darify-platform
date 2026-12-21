import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import {
  postCashAndBank,
  withCashAndBankTransaction,
} from "@/services/financial/cash-and-bank-posting.service";
import {
  planOwnerInvoicePaymentEntries,
  planPaymentEntries,
  planSecurityDepositRefundEntries,
} from "@/services/financial/cash-and-bank-rules";
import { emptyCharges, type ChargeAmounts } from "@/services/financial/charges";
import { postOwnerLedgerEntry } from "@/services/owner-ledger.service";
import { isOwnerLedgerCredit } from "@/services/owner-ledger-rules";
import { ensureChartOfAccounts, getLedgerTotals } from "@/services/books/books.service";
import { syncExpenseMoney, type ExpenseBooksState } from "@/services/financial/expense-money.service";
import { recordOwnerPayout, recordOwnerTopUp } from "@/services/financial/owner-money.service";
import {
  postOwnerInvoiceIssued,
  postOwnerInvoicePaymentBooks,
  reverseOwnerInvoiceIssued,
  reverseOwnerInvoicePaymentBooks,
} from "@/services/books/owner-postings.service";
import {
  assertInvoiceCancellable,
  cancelPaymentInBooks,
  postDepositSettlement,
  postSecurityDepositRefund,
  recordPaymentInBooks,
  refundPaymentInBooks,
  syncInvoiceBooks,
} from "./rent-postings.service";

const C = "c1";
const start = new Date("2026-10-01T00:00:00Z");
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const r2 = (n: number) => Math.round(n * 100) / 100;

async function setup(options: { started?: boolean } = {}) {
  const db = new FakePrisma();
  db.defaults.expenseCategory = { isActive: true, isDeleted: false };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.defaults.financialPayment = { isDeleted: false, status: "PAID" };
  db.seed("company", { id: C, currency: "USD" });
  for (const [id, name, balance] of [
    ["cash", "Cash box", 1000],
    ["bank", "Salaam Bank", 5000],
  ] as const) {
    db.seed("account", { id, companyId: C, name, balance, isDeleted: false, isActive: true });
  }
  db.seed("expenseCategory", { id: "repairs", companyId: C, name: "Repairs" });
  // u1 belongs to Owner o1 (10% Service Fee); u2 is the Company's own.
  db.seed("ownership", { companyId: C, unitId: "u1", ownerId: "o1", isDeleted: false, isActive: true, startDate: day("2025-01-01") });
  // Owner o1's login row: a payout claims it inside its transaction.
  db.seed("user", { id: "o1", companyId: C, name: "Faadumo", role: "PROPERTY_OWNER", isDeleted: false, updatedAt: day("2025-01-01") });
  // Phase 0 step 8: the fee comes from the Unit's open Management Mandate.
  db.seed("managementMandate", { id: "m1", companyId: C, unitId: "u1", ownershipId: null, startDate: day("2025-01-01"), endDate: null, isActive: true, isDeleted: false, origin: "RECORDED", feesAreAssumed: false, periodApportionment: "WHOLE_PERIOD" });
  db.seed("unitFeeSettings", { companyId: C, unitId: "u1", mandateId: "m1", serviceFeeType: "PERCENTAGE", serviceFeeValue: 10, additionalFees: [], isDeleted: false });
  if (options.started !== false) {
    db.seed("booksSettings", { companyId: C, booksStartDate: start, chartVersion: 0, lastManualJournalNumber: 0 });
  }
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withCashAndBankTransaction(work, { client: db.runner });
  const openingCash = Object.fromEntries(db.all("account").map((a) => [a.id, a.balance as number]));
  return { db, run, openingCash };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

async function balanceOf(ctx: Ctx, where: Record<string, unknown>, side: "debit" | "credit" = "debit") {
  const account = ctx.db.all("ledgerAccount").find((a) => Object.entries(where).every(([k, v]) => a[k] === v));
  if (!account) return 0;
  const t = (await getLedgerTotals(ctx.db.direct, C)).get(account.id as string);
  if (!t) return 0;
  return r2(side === "debit" ? t.debit - t.credit : t.credit - t.debit);
}
const key = (ctx: Ctx, systemKey: string, side: "debit" | "credit" = "debit") => balanceOf(ctx, { systemKey }, side);

function ownerLedgerTotal(db: FakePrisma) {
  return r2(
    db
      .all("ownerLedgerTransaction")
      .filter((t) => !t.isDeleted)
      .reduce((s, t) => s + (isOwnerLedgerCredit(t.type as string) ? 1 : -1) * (t.amount as number), 0),
  );
}

/** The invariants ticket 12 promises, checked after every step. */
async function expectInvariants(ctx: Ctx) {
  const { db } = ctx;
  expect({ ownerFundsPayable: await key(ctx, "OWNER_FUNDS_PAYABLE", "credit") }).toEqual({
    ownerFundsPayable: ownerLedgerTotal(db),
  });
  const unpaidInvoices = r2(
    db
      .all("invoice")
      .filter((i) => !i.isDeleted && i.status !== "CANCELLED" && (i.invoiceDate as Date) >= start)
      .reduce((s, i) => s + (i.balance as number), 0),
  );
  expect({ rentReceivable: await key(ctx, "RENT_RECEIVABLE") }).toEqual({ rentReceivable: unpaidInvoices });
  const unpaidOwnerInvoices = r2(
    db
      .all("ownerInvoice")
      .filter((i) => i.status !== "CANCELLED")
      .reduce((s, i) => s + (i.balance as number), 0),
  );
  expect({ ownerReceivable: await key(ctx, "OWNER_RECEIVABLE") }).toEqual({ ownerReceivable: unpaidOwnerInvoices });
  // Books balance: every entry, and so the whole Trial Balance.
  const perEntry = new Map<string, number>();
  for (const l of db.all("journalLine")) {
    const k = l.journalEntryId as string;
    perEntry.set(k, (perEntry.get(k) ?? 0) + Math.round(((l.debit as number) - (l.credit as number)) * 100));
  }
  expect([...perEntry.values()].filter((v) => v !== 0)).toEqual([]);
  // Each Cash & Bank Account's movement since the books started equals its Ledger Account.
  for (const a of db.all("account")) {
    const moved = r2((a.balance as number) - ctx.openingCash[a.id as string]);
    expect({ id: a.id, ledger: await balanceOf(ctx, { cashAndBankAccountId: a.id }) }).toEqual({ id: a.id, ledger: moved });
  }
}

type InvoiceSeed = {
  id: string;
  unitId: string;
  rent?: number;
  deposit?: number;
  water?: number;
  invoiceDate?: Date;
};

async function issueInvoice(ctx: Ctx, inv: InvoiceSeed) {
  const rent = inv.rent ?? 0;
  const deposit = inv.deposit ?? 0;
  const water = inv.water ?? 0;
  const total = r2(rent + deposit + water);
  ctx.db.seed("invoice", {
    id: inv.id,
    companyId: C,
    invoiceNumber: `INV-${inv.id}`,
    tenantId: "t1",
    unitId: inv.unitId,
    buildingId: "b1",
    leaseId: `lease-${inv.unitId}`,
    totalAmount: total,
    rentAmount: rent,
    securityDepositAmount: deposit || null,
    includesSecurityDeposit: deposit > 0,
    waterAmount: water || null,
    electricityAmount: null,
    wasteAmount: null,
    paidAmount: 0,
    balance: total,
    status: "PENDING",
    dueDate: day("2026-10-05"),
    invoiceDate: inv.invoiceDate ?? day("2026-10-02"),
    isDeleted: false,
  });
  await ctx.run((tx) => syncInvoiceBooks(tx, { companyId: C, invoiceId: inv.id }));
}

const alloc = (c: Partial<ChargeAmounts>): ChargeAmounts => ({ ...emptyCharges(), ...c });

async function pay(
  ctx: Ctx,
  p: {
    id: string;
    invoiceId: string;
    unitId: string;
    amount: number;
    allocation: ChargeAmounts;
    accountId?: string;
    fromSecurityDeposit?: boolean;
    paidAt?: Date;
  },
) {
  return ctx.run(async (tx) => {
    const payment = await tx.financialPayment.create({
      data: {
        id: p.id,
        companyId: C,
        invoiceId: p.invoiceId,
        unitId: p.unitId,
        tenantId: "t1",
        amount: p.amount,
        accountId: p.accountId ?? "cash",
        paidAt: p.paidAt ?? day("2026-10-03"),
        receiptNumber: `RCT-${p.id}`,
        fromSecurityDeposit: p.fromSecurityDeposit ?? false,
        allocatedRent: p.allocation.RENT,
        allocatedDeposit: p.allocation.SECURITY_DEPOSIT,
      } as never,
    });
    await postCashAndBank(tx, {
      companyId: C,
      entries: planPaymentEntries(payment),
      referenceType: "PAYMENT",
      referenceId: payment.id,
      requireActive: true,
    });
    return recordPaymentInBooks(tx, { companyId: C, payment, allocation: p.allocation });
  });
}

async function cancelPay(ctx: Ctx, id: string, reason = "Recorded twice") {
  const payment = ctx.db.all("financialPayment").find((p) => p.id === id)!;
  return ctx.run((tx) => cancelPaymentInBooks(tx, { companyId: C, payment: payment as never, reason }));
}

const expense = (over: Partial<ExpenseBooksState> = {}): ExpenseBooksState => ({
  id: "e1",
  title: "Leak repair",
  amount: 40,
  accountId: "cash",
  categoryId: "repairs",
  expenseDate: day("2026-10-04"),
  createdAt: day("2026-10-04"),
  buildingId: "b1",
  unitId: "u1",
  isOwnerChargeable: true,
  ...over,
});

describe("Invoice postings", () => {
  it("Owner's Unit: rent held as Uncollected Owner Rent, deposit Security Deposits Held, utilities Utility Income", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "i1", unitId: "u1", rent: 500, deposit: 500, water: 20 });
    expect(await key(ctx, "RENT_RECEIVABLE")).toBe(1020);
    expect(await key(ctx, "UNCOLLECTED_OWNER_RENT", "credit")).toBe(500);
    expect(await key(ctx, "SECURITY_DEPOSITS_HELD", "credit")).toBe(500);
    expect(await key(ctx, "UTILITY_INCOME", "credit")).toBe(20);
    expect(await key(ctx, "RENT_INCOME", "credit")).toBe(0);
    await expectInvariants(ctx);
  });

  it("Company-owned Unit: rent is Rent Income on the Invoice date", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "i2", unitId: "u2", rent: 400 });
    expect(await key(ctx, "RENT_INCOME", "credit")).toBe(400);
    expect(ctx.db.all("journalEntry")[0].date).toEqual(day("2026-10-02"));
  });

  it("edit re-posts, cancel reverses; the Invoice keeps the side it was issued on", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "i1", unitId: "u1", rent: 500 });
    // Ownership ends, then the Invoice is edited: still the Owner's rent.
    ctx.db.all("ownership")[0].isActive = false;
    const inv = ctx.db.all("invoice")[0];
    Object.assign(inv, { rentAmount: 450, totalAmount: 450, balance: 450 });
    await ctx.run((tx) => syncInvoiceBooks(tx, { companyId: C, invoiceId: "i1" }));
    expect(await key(ctx, "UNCOLLECTED_OWNER_RENT", "credit")).toBe(450);
    expect(await key(ctx, "RENT_INCOME", "credit")).toBe(0);
    // Unchanged → nothing new.
    const entries = ctx.db.all("journalEntry").length;
    await ctx.run((tx) => syncInvoiceBooks(tx, { companyId: C, invoiceId: "i1" }));
    expect(ctx.db.all("journalEntry")).toHaveLength(entries);
    Object.assign(ctx.db.all("invoice")[0], { status: "CANCELLED", balance: 0 });
    await ctx.run((tx) => syncInvoiceBooks(tx, { companyId: C, invoiceId: "i1" }));
    expect(await key(ctx, "RENT_RECEIVABLE")).toBe(0);
    expect(ctx.db.all("journalEntry").filter((e) => e.reversalOfId)).toHaveLength(2);
    await expectInvariants(ctx);
  });

  it("an Invoice dated before the Books Start Date does not post", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "old", unitId: "u2", rent: 300, invoiceDate: day("2026-09-01") });
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
  });

  it("an Invoice with Payments cannot be cancelled", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "i2", unitId: "u2", rent: 400 });
    await pay(ctx, { id: "p1", invoiceId: "i2", unitId: "u2", amount: 100, allocation: alloc({ RENT: 100 }) });
    await expect(ctx.run((tx) => assertInvoiceCancellable(tx, C, "i2"))).rejects.toThrow(/Cancel its Payments first/);
  });
});

describe("Payment postings", () => {
  it("Owner's Unit: cash in, Tenant Receivable cleared, Owner share to Owner Funds Payable, fee to Service Fee Income", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "i1", unitId: "u1", rent: 500, water: 20 });
    await pay(ctx, { id: "p1", invoiceId: "i1", unitId: "u1", amount: 320, allocation: alloc({ RENT: 300, WATER: 20 }) });
    expect(await key(ctx, "RENT_RECEIVABLE")).toBe(200);
    expect(await key(ctx, "UNCOLLECTED_OWNER_RENT", "credit")).toBe(200);
    expect(await key(ctx, "OWNER_FUNDS_PAYABLE", "credit")).toBe(270);
    expect(await key(ctx, "SERVICE_FEE_INCOME", "credit")).toBe(30);
    // Invoice refreshed inside the same transaction.
    expect(ctx.db.all("invoice")[0]).toMatchObject({ paidAmount: 320, balance: 200, status: "PARTIALLY_PAID" });
    await expectInvariants(ctx);
  });

  it("record + cash + Owner Ledger + invoice + journal roll back together", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "i1", unitId: "u1", rent: 500 });
    const entries = ctx.db.all("journalEntry").length;
    ctx.db.failOn.add("journalLine");
    await expect(
      pay(ctx, { id: "p1", invoiceId: "i1", unitId: "u1", amount: 300, allocation: alloc({ RENT: 300 }) }),
    ).rejects.toThrow();
    expect(ctx.db.all("financialPayment")).toHaveLength(0);
    expect(ctx.db.all("ownerLedgerTransaction")).toHaveLength(0);
    expect(ctx.db.all("accountTransaction")).toHaveLength(0);
    expect(ctx.db.all("journalEntry")).toHaveLength(entries);
    expect(ctx.db.all("account").find((a) => a.id === "cash")!.balance).toBe(1000);
    expect(ctx.db.all("invoice")[0]).toMatchObject({ paidAmount: 0, balance: 500 });
  });

  it("refuses a Payment dated before the Books Start Date", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "i2", unitId: "u2", rent: 400 });
    await expect(
      pay(ctx, { id: "p1", invoiceId: "i2", unitId: "u2", amount: 100, allocation: alloc({ RENT: 100 }), paidAt: day("2026-09-20") }),
    ).rejects.toThrow(/before the Books Start Date/);
    expect(ctx.db.all("financialPayment")).toHaveLength(0);
  });

  it("an Invoice that never posted is healed by its first Payment", async () => {
    const ctx = await setup();
    ctx.db.seed("invoice", {
      id: "i9", companyId: C, invoiceNumber: "INV-9", tenantId: "t1", unitId: "u2", buildingId: "b1",
      totalAmount: 400, rentAmount: 400, includesSecurityDeposit: false, paidAmount: 0, balance: 400,
      status: "PENDING", dueDate: day("2026-10-05"), invoiceDate: day("2026-10-02"), isDeleted: false,
    });
    await pay(ctx, { id: "p1", invoiceId: "i9", unitId: "u2", amount: 400, allocation: alloc({ RENT: 400 }) });
    expect(await key(ctx, "RENT_INCOME", "credit")).toBe(400);
    await expectInvariants(ctx);
  });

  it("cancel: Reversal keeps it listed as Cancelled, undoes cash and Owner Ledger, reopens the Invoice", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "i1", unitId: "u1", rent: 500 });
    await pay(ctx, { id: "p1", invoiceId: "i1", unitId: "u1", amount: 500, allocation: alloc({ RENT: 500 }) });
    await cancelPay(ctx, "p1");
    const p = ctx.db.all("financialPayment")[0];
    expect(p).toMatchObject({ isDeleted: true, cancelReason: "Recorded twice" });
    expect(p.cancelledAt).toBeInstanceOf(Date);
    expect(ownerLedgerTotal(ctx.db)).toBe(0);
    expect(ctx.db.all("account").find((a) => a.id === "cash")!.balance).toBe(1000);
    expect(ctx.db.all("invoice")[0]).toMatchObject({ paidAmount: 0, balance: 500 });
    expect(ctx.db.all("journalEntry").find((e) => e.reversalOfId)!.reason).toBe("Recorded twice");
    await expectInvariants(ctx);
    await expect(cancelPay(ctx, "p1")).rejects.toThrow(/already cancelled/);
  });

  it("a reason is required to cancel", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "i2", unitId: "u2", rent: 400 });
    await pay(ctx, { id: "p1", invoiceId: "i2", unitId: "u2", amount: 400, allocation: alloc({ RENT: 400 }) });
    await expect(cancelPay(ctx, "p1", "  ")).rejects.toThrow(/reason/);
  });

  it("PLANTED: a Payment dated before the Books Start Date cannot be refunded, and no cash moves", async () => {
    /*
     * From the postJournalEntry audit (17 November 2026). `cancelPaymentInBooks` has always asserted
     * the books are open before it touches anything; `refundPaymentInBooks` did not. So refunding a
     * Payment dated before the Books Start Date set `status: "REFUNDED"` and called `postCashAndBank`,
     * taking money out of a Cash & Bank account **with no journal entry behind it and nothing
     * refusing**. The same fault one route over, with the answer already written next door.
     *
     * The Payment is SEEDED rather than made through `pay()`, because `pay()` asserts too and would
     * refuse to create it - which is the point: a pre-start Payment is one that already existed, from
     * before the books were started or from an import, and the refund is what comes along later.
     */
    const ctx = await setup();
    const before = day("2026-09-15"); // the books start 2026-10-01
    ctx.db.seed("financialPayment", {
      id: "pOld",
      companyId: C,
      unitId: "u1",
      amount: 500,
      paidAt: before,
      accountId: "bank",
      // PAID, not "COMPLETED" - that is the WaafiPayTransaction status, and FinancialPaymentStatus
      // is PAID | PARTIAL | REFUNDED. The old value was one the schema cannot hold, so the
      // assertion below was comparing against a fiction.
      status: "PAID",
      tenantId: "t1",
      paymentMonth: "2026-09",
      paymentMethodId: "pm1",
      receiptNumber: "R-OLD",
      isDeleted: false,
    });
    const payment = ctx.db.all("financialPayment").find((p) => p.id === "pOld")!;
    const bankBefore = ctx.db.all("account").find((a) => a.id === "bank")!.balance;
    const entriesBefore = ctx.db.all("journalEntry").length;
    const cashRowsBefore = ctx.db.all("accountTransaction").length;

    await expect(
      ctx.run((tx) =>
        refundPaymentInBooks(tx, {
          companyId: C,
          payment: payment as never,
          refundAmount: 500,
          notes: "Refunded",
          cashDescription: "WaafiPay refund",
        }),
      ),
    ).rejects.toThrow(/Books Start Date/);

    expect(ctx.db.all("account").find((a) => a.id === "bank")!.balance, "no cash moved").toBe(bankBefore);
    expect(ctx.db.all("accountTransaction").length, "no Cash & Bank row").toBe(cashRowsBefore);
    expect(ctx.db.all("journalEntry").length, "and no entry").toBe(entriesBefore);
    expect(
      ctx.db.all("financialPayment").find((p) => p.id === "pOld")!.status,
      "and the Payment is not marked refunded",
    ).toBe("PAID");
  });

  it("and its sibling refuses the same case, which is where the answer came from", async () => {
    // `cancelPaymentInBooks` already did this. Keeping it beside the new one means a change that
    // weakened either would have to explain why the two routes disagree.
    const ctx = await setup();
    ctx.db.seed("financialPayment", {
      id: "pOld2",
      companyId: C,
      unitId: "u1",
      amount: 300,
      paidAt: day("2026-09-20"),
      accountId: "bank",
      // PAID, not "COMPLETED" - that is the WaafiPayTransaction status, and FinancialPaymentStatus
      // is PAID | PARTIAL | REFUNDED. The old value was one the schema cannot hold, so the
      // assertion below was comparing against a fiction.
      status: "PAID",
      tenantId: "t1",
      paymentMonth: "2026-09",
      paymentMethodId: "pm1",
      receiptNumber: "R-OLD2",
      isDeleted: false,
    });
    const payment = ctx.db.all("financialPayment").find((p) => p.id === "pOld2")!;
    await expect(
      ctx.run((tx) =>
        cancelPaymentInBooks(tx, { companyId: C, payment: payment as never, reason: "Recorded twice" }),
      ),
    ).rejects.toThrow(/Books Start Date/);
  });

  /**
   * CHANGED DELIBERATELY on 18 November 2026. Its name and its assertions used to read "what was
   * kept is Other Income", with OTHER_INCOME 50 and an Owner Ledger total of 0 - the answer the
   * owner overruled at 10:00:
   *
   *   "The 700 that stays is rent collected on somebody else's behalf... The owner is owed the 700,
   *    less the fee on it. The fee is the company's income... Crediting the whole 700 to Other
   *    Income overstates the company's profit and - worse - the owner never sees money that is
   *    theirs."
   *
   * Recorded rather than quietly re-expected, for the reason he gave about the golden master's
   * intent line: a declared expectation that encodes a defect is the most expensive kind, because
   * it defends it.
   */
  it("partial refund: entry reversed, refund leaves cash, and what was kept is the Owner's less the fee", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "i1", unitId: "u1", rent: 500 });
    await pay(ctx, { id: "p1", invoiceId: "i1", unitId: "u1", amount: 500, allocation: alloc({ RENT: 500 }), accountId: "bank" });
    const payment = ctx.db.all("financialPayment")[0];
    await ctx.run((tx) =>
      refundPaymentInBooks(tx, {
        companyId: C,
        payment: payment as never,
        refundAmount: 450,
        notes: "Refunded",
        cashDescription: "WaafiPay refund",
      }),
    );
    expect(ctx.db.all("account").find((a) => a.id === "bank")!.balance).toBe(5050);
    /*
     * 50 kept of a 500 payment is a tenth, and the collection was rent 500 with a 10% fee - so the
     * kept tenth is rent 50 and fee 5. The Owner is owed 45; the Company earns the 5 it managed for.
     */
    expect(await key(ctx, "OWNER_FUNDS_PAYABLE", "credit")).toBe(45);
    expect(await key(ctx, "SERVICE_FEE_INCOME", "credit")).toBe(5);
    expect(await key(ctx, "OTHER_INCOME", "credit"), "not the Company's income any more").toBe(0);
    // And the Owner SEES it, which is the half of his ruling his own words are about.
    expect(ownerLedgerTotal(ctx.db), "the Owner is owed the kept rent less the fee").toBe(45);
    await expectInvariants(ctx);
  });

  it("PLANTED: cancelling an already-refunded Payment leaves the kept part alone, books and statement together", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "i1", unitId: "u1", rent: 500 });
    await pay(ctx, { id: "p1", invoiceId: "i1", unitId: "u1", amount: 500, allocation: alloc({ RENT: 500 }), accountId: "bank" });
    const payment = ctx.db.all("financialPayment")[0];
    await ctx.run((tx) =>
      refundPaymentInBooks(tx, {
        companyId: C,
        payment: payment as never,
        refundAmount: 450,
        notes: "Refunded",
        cashDescription: "WaafiPay refund",
      }),
    );
    /*
     * A gateway Payment may be cancelled once it has been refunded - `payment-delete.service.ts`
     * refuses it only WHILE it is not refunded. The cancel reverses only JOURNAL_SOURCE.PAYMENT, so
     * the kept entry stands; its Owner Ledger rows must stand with it or the books owe the Owner
     * money the statement does not show. Measured by the review at 630 against 0 before this fix.
     */
    await ctx.run((tx) =>
      cancelPaymentInBooks(tx, {
        companyId: C,
        payment: { ...payment, status: "REFUNDED" } as never,
        reason: "Cancelled after the refund",
      }),
    );
    expect(await key(ctx, "OWNER_FUNDS_PAYABLE", "credit"), "the Owner is still owed the kept rent").toBe(45);
    expect(ownerLedgerTotal(ctx.db), "and the statement still says so").toBe(45);
    expect(await key(ctx, "SERVICE_FEE_INCOME", "credit")).toBe(5);
    await expectInvariants(ctx);
  });

  it("PLANTED: a stored split above the Payment cannot unbalance the kept entry", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "i1", unitId: "u1", rent: 500 });
    await pay(ctx, { id: "p1", invoiceId: "i1", unitId: "u1", amount: 500, allocation: alloc({ RENT: 500 }), accountId: "bank" });
    const payment = ctx.db.all("financialPayment")[0];
    /*
     * `resolveAllocation` accepts a stored split whose total differs from the Payment by up to 0.02,
     * so the Owner's recorded rent can exceed what a tiny refund keeps. Unclamped, the plan dropped
     * its OTHER_INCOME line (it only guards `remainder > 0`) and the credits stood above the debit:
     * "The Journal Entry does not balance", and the whole refund rolled back on a message the user
     * could do nothing with.
     */
    await ctx.db.direct.ownerLedgerTransaction.updateMany({
      where: { referenceId: payment.id as string, type: "RENT_INCOME" },
      data: { amount: 500.02 },
    });
    await ctx.run((tx) =>
      refundPaymentInBooks(tx, {
        companyId: C,
        payment: payment as never,
        // 250 kept of 500, with the Owner's recorded rent at 500.02: the scaled rent is 250.01,
        // a cent ABOVE what was kept. A smaller refund does not reach it - the ratio is 1.00004, so
        // the excess only crosses a cent when the kept amount is large. I had this wrong first time
        // and the plant caught it: the case passed either way.
        refundAmount: 250,
        notes: "Refunded",
        cashDescription: "WaafiPay refund",
      }),
    );
    await expectInvariants(ctx);
  });
});

describe("Owner money, Owner Invoices, deposits", () => {
  const owner = { companyId: C, ownerId: "o1", ownerName: "Faadumo", note: "n" };

  it("Payout refuses to overdraw, rolls back the Owner Ledger with it", async () => {
    const ctx = await setup();
    await expect(
      ctx.run((tx) => recordOwnerPayout(tx, { ...owner, accountId: "cash", amount: 5000 })),
    ).rejects.toThrow(/Insufficient/);
    expect(ctx.db.all("ownerLedgerTransaction")).toHaveLength(0);
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
  });

  it("Owner Invoice: issue → Owner Receivable; cancel → reversed", async () => {
    const ctx = await setup();
    ctx.db.seed("ownerInvoice", { id: "oi1", companyId: C, ownerId: "o1", totalAmount: 25, balance: 25, status: "PENDING" });
    await ctx.run((tx) =>
      postOwnerInvoiceIssued(tx, {
        companyId: C,
        invoice: { id: "oi1", invoiceNumber: "OSC-1", ownerId: "o1", invoiceDate: day("2026-10-02") },
        lines: [{ amount: 25, unitId: "u1", buildingId: "b1" }],
      }),
    );
    expect(await key(ctx, "OWNER_RECEIVABLE")).toBe(25);
    expect(await key(ctx, "OWNER_SERVICE_CHARGE_INCOME", "credit")).toBe(25);
    await expectInvariants(ctx);
    Object.assign(ctx.db.all("ownerInvoice")[0], { status: "CANCELLED", balance: 0 });
    await ctx.run((tx) => reverseOwnerInvoiceIssued(tx, { companyId: C, invoiceId: "oi1", reason: "Wrong month" }));
    expect(await key(ctx, "OWNER_RECEIVABLE")).toBe(0);
    await expectInvariants(ctx);
  });

  it("mixed sequence keeps every invariant: Owner Funds Payable = Σ Owner Ledger, receivables = unpaid invoices, books balance", async () => {
    const ctx = await setup();
    const { db, run } = ctx;

    // 1. Invoices: Owner's Unit (rent + deposit + water) and the Company's Unit.
    await issueInvoice(ctx, { id: "i1", unitId: "u1", rent: 500, deposit: 500, water: 20 });
    await issueInvoice(ctx, { id: "i2", unitId: "u2", rent: 400 });
    await expectInvariants(ctx);

    // 2. Partial payment on the Owner's Unit (fee 10%), full payment on the Company's.
    await pay(ctx, { id: "p1", invoiceId: "i1", unitId: "u1", amount: 300, allocation: alloc({ RENT: 300 }) });
    await pay(ctx, { id: "p2", invoiceId: "i2", unitId: "u2", amount: 400, allocation: alloc({ RENT: 400 }), accountId: "bank" });
    await pay(ctx, { id: "p3", invoiceId: "i1", unitId: "u1", amount: 520, allocation: alloc({ SECURITY_DEPOSIT: 500, WATER: 20 }), accountId: "bank" });
    await expectInvariants(ctx);
    expect(ownerLedgerTotal(db)).toBe(270);

    // 3. Owner Payout and Top-up.
    await run((tx) => recordOwnerPayout(tx, { ...owner, accountId: "bank", amount: 100 }));
    await run((tx) => recordOwnerTopUp(tx, { ...owner, accountId: "cash", amount: 50 }));
    await expectInvariants(ctx);

    // 4. Owner Charge (Owner-chargeable Expense).
    await run(async (tx) => {
      await tx.expense.create({ data: { ...expense(), companyId: C } });
      await syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: null, after: expense() });
    });
    await expectInvariants(ctx);
    expect(ownerLedgerTotal(db)).toBe(180);

    // 5. Owner Invoices: one paid from the Owner's balance, one into a Cash & Bank Account.
    for (const [id, source] of [["oi1", "OWNER_BALANCE"], ["oi2", "ACCOUNT"]] as const) {
      db.seed("ownerInvoice", { id, companyId: C, ownerId: "o1", totalAmount: 25, balance: 25, status: "PENDING" });
      await run((tx) =>
        postOwnerInvoiceIssued(tx, {
          companyId: C,
          invoice: { id, invoiceNumber: `OSC-${id}`, ownerId: "o1", invoiceDate: day("2026-10-05") },
          lines: [{ amount: 25, unitId: "u1", buildingId: "b1" }],
        }),
      );
      await expectInvariants(ctx);
      await run(async (tx) => {
        const payment = await tx.ownerInvoicePayment.create({
          data: { id: `${id}-pay`, companyId: C, ownerInvoiceId: id, ownerId: "o1", amount: 25, source, accountId: source === "ACCOUNT" ? "bank" : null } as never,
        });
        if (source === "OWNER_BALANCE") {
          await postOwnerLedgerEntry(
            { companyId: C, ownerId: "o1", type: "OWNER_INVOICE_PAYMENT", amount: 25, referenceType: "OWNER_INVOICE_PAYMENT", referenceId: payment.id },
            tx,
          );
        } else {
          await postCashAndBank(tx, {
            companyId: C,
            entries: planOwnerInvoicePaymentEntries({ source, accountId: "bank", amount: 25 }),
            referenceType: "OWNER_INVOICE_PAYMENT",
            referenceId: payment.id,
          });
        }
        await postOwnerInvoicePaymentBooks(tx, {
          companyId: C,
          payment: { id: payment.id, receiptNumber: "OSR-1", source, accountId: source === "ACCOUNT" ? "bank" : null, ownerId: "o1", amount: 25, paidAt: day("2026-10-06") },
          invoiceNumber: `OSC-${id}`,
        });
        await tx.ownerInvoice.update({ where: { id }, data: { balance: 0, paidAmount: 25, status: "PAID" } });
      });
      await expectInvariants(ctx);
    }
    expect(ownerLedgerTotal(db)).toBe(155);

    // 6. Move-out: deposit applied to the rest of the rent, damages to the Owner, cleaning kept, refund.
    await pay(ctx, { id: "p4", invoiceId: "i1", unitId: "u1", amount: 200, allocation: alloc({ RENT: 200 }), fromSecurityDeposit: true });
    await run((tx) =>
      postDepositSettlement(tx, { companyId: C, leaseId: "lease-u1", unitId: "u1", damages: 60, retainedByCompany: 10 }),
    );
    await run(async (tx) => {
      const entries = planSecurityDepositRefundEntries({ refundStatus: "REFUNDED", refundAmount: 230, accountId: "cash" });
      await postCashAndBank(tx, { companyId: C, entries, referenceType: "SECURITY_DEPOSIT_REFUND", referenceId: "lease-u1" });
      await postSecurityDepositRefund(tx, { companyId: C, leaseId: "lease-u1", entries });
    });
    await expectInvariants(ctx);
    expect(await key(ctx, "SECURITY_DEPOSITS_HELD", "credit")).toBe(0);
    expect(await key(ctx, "UNCOLLECTED_OWNER_RENT", "credit")).toBe(0);

    // 7. Reversals: the first rent Payment, the Owner Charge, and the balance-paid Owner Invoice payment.
    await cancelPay(ctx, "p1");
    await expectInvariants(ctx);
    await run((tx) =>
      syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: expense(), after: null, reason: "Duplicate" }),
    );
    await expectInvariants(ctx);
    await run(async (tx) => {
      await tx.ownerLedgerTransaction.updateMany({ where: { referenceId: "oi1-pay" }, data: { isDeleted: true } });
      await reverseOwnerInvoicePaymentBooks(tx, { companyId: C, paymentId: "oi1-pay", reason: "Wrong source" });
      await tx.ownerInvoice.update({ where: { id: "oi1" }, data: { balance: 25, paidAmount: 0, status: "PENDING" } });
    });
    await expectInvariants(ctx);

    // Where the money ended up.
    expect(await key(ctx, "UNCOLLECTED_OWNER_RENT", "credit")).toBe(300); // p1's rent is owed again
    expect(await key(ctx, "SERVICE_FEE_INCOME", "credit")).toBe(20); // 10% of p4's 200
    expect(await key(ctx, "RENT_INCOME", "credit")).toBe(400);
    expect(await key(ctx, "UTILITY_INCOME", "credit")).toBe(20);
    expect(await key(ctx, "OTHER_INCOME", "credit")).toBe(10);
  });

  it("nothing posts before the Books Start Date is set, but the money still moves", async () => {
    const ctx = await setup({ started: false });
    await issueInvoice(ctx, { id: "i1", unitId: "u1", rent: 500 });
    await pay(ctx, { id: "p1", invoiceId: "i1", unitId: "u1", amount: 500, allocation: alloc({ RENT: 500 }) });
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
    expect(ownerLedgerTotal(ctx.db)).toBe(450);
    expect(ctx.db.all("account").find((a) => a.id === "cash")!.balance).toBe(1500);
  });
});

describe("criterion 7 (P2-1 slice 6): the Payment's own record changes with its posting, in one transaction", () => {
  // The two writes the books used to make on FinancialPayment (void, refund) and the two indirect paths
  // (the Invoice's totals, the Owner Ledger rows) are pm's now, in the same transaction as the Reversal.
  const state = (ctx: Ctx) => ({
    payment: (({ id, isDeleted, status, cancelledAt, cancelReason, cancelledById, notes }) => ({ id, isDeleted, status, cancelledAt, cancelReason, cancelledById, notes }))(
      ctx.db.all("financialPayment")[0] as Record<string, unknown>,
    ),
    invoice: (({ paidAmount, balance, status }) => ({ paidAmount, balance, status }))(ctx.db.all("invoice")[0] as Record<string, unknown>),
    ownerRows: ctx.db.all("ownerLedgerTransaction").map((r) => ({ type: r.type, amount: r.amount, isDeleted: r.isDeleted })),
    cash: ctx.db.all("account").map((a) => [a.id, a.balance]),
    entries: ctx.db.all("journalEntry").length,
  });

  it("voided: cancelled with the reason and who, rent share off the Owner Ledger, Invoice reopened, entry reversed", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "i1", unitId: "u1", rent: 500 });
    await pay(ctx, { id: "p1", invoiceId: "i1", unitId: "u1", amount: 500, allocation: alloc({ RENT: 500 }) });
    const payment = ctx.db.all("financialPayment")[0];
    await ctx.run((tx) => cancelPaymentInBooks(tx, { companyId: C, payment: payment as never, reason: "Recorded twice", cancelledById: "staff1" }));
    const after = state(ctx);
    expect(after.payment).toMatchObject({ isDeleted: true, cancelReason: "Recorded twice", cancelledById: "staff1" });
    expect(after.payment.cancelledAt).toBeInstanceOf(Date);
    expect(after.invoice).toMatchObject({ paidAmount: 0, balance: 500 });
    expect(after.ownerRows.length).toBeGreaterThan(0);
    expect(after.ownerRows.every((r) => r.isDeleted)).toBe(true);
    expect(ctx.db.all("journalEntry").filter((e) => e.reversalOfId)).toHaveLength(1);
    await expectInvariants(ctx);
  });

  it("a failed Reversal posting leaves the Payment PAID, the Invoice paid, the Owner Ledger rows and the cash exactly as they were", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "i1", unitId: "u1", rent: 500 });
    await pay(ctx, { id: "p1", invoiceId: "i1", unitId: "u1", amount: 500, allocation: alloc({ RENT: 500 }) });
    const before = state(ctx);
    ctx.db.failOn.add("journalEntry");
    await expect(cancelPay(ctx, "p1")).rejects.toThrow(/journalEntry/);
    ctx.db.failOn.delete("journalEntry");
    expect(state(ctx)).toEqual(before);
    expect(before.payment).toMatchObject({ isDeleted: false, status: "PAID" });
  });

  it("refunded: REFUNDED with the notes, rent share off the Owner Ledger, Invoice reopened, entry reversed; a failed posting leaves it PAID", async () => {
    const ctx = await setup();
    await issueInvoice(ctx, { id: "i1", unitId: "u1", rent: 500 });
    await pay(ctx, { id: "p1", invoiceId: "i1", unitId: "u1", amount: 500, allocation: alloc({ RENT: 500 }), accountId: "bank" });
    const payment = ctx.db.all("financialPayment")[0];
    const before = state(ctx);
    const refund = () =>
      ctx.run((tx) =>
        refundPaymentInBooks(tx, { companyId: C, payment: payment as never, refundAmount: 500, notes: "Refunded in full", cashDescription: "WaafiPay refund" }),
      );
    ctx.db.failOn.add("journalEntry");
    await expect(refund()).rejects.toThrow(/journalEntry/);
    ctx.db.failOn.delete("journalEntry");
    expect(state(ctx)).toEqual(before);
    await refund();
    const after = state(ctx);
    expect(after.payment).toMatchObject({ status: "REFUNDED", notes: "Refunded in full" });
    expect(after.invoice).toMatchObject({ paidAmount: 0, balance: 500 });
    expect(after.ownerRows.every((r) => r.isDeleted)).toBe(true);
    expect(ctx.db.all("account").find((a) => a.id === "bank")!.balance).toBe(5000);
    expect(ctx.db.all("journalEntry").filter((e) => e.reversalOfId)).toHaveLength(1);
    await expectInvariants(ctx);
  });
});
