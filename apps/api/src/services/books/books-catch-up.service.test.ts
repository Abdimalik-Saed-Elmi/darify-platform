import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import {
  postCashAndBank,
  withCashAndBankTransaction,
} from "@/services/financial/cash-and-bank-posting.service";
import { planPaymentEntries } from "@/services/financial/cash-and-bank-rules";
import { emptyCharges, type ChargeAmounts } from "@/services/financial/charges";
import { isOwnerLedgerCredit } from "@/services/owner-ledger-rules";
import { ensureChartOfAccounts, getLedgerTotals } from "./books.service";
import { previewBooksCatchUp, runBooksCatchUp } from "./books-catch-up.service";
import { tenantBalances, tenantReceivableByTenant } from "./books-subledgers.service";
import { changeBooksStartDate } from "./books-start-change.service";
import { createManualJournal } from "./accounting.service";
import { syncExpenseMoney } from "@/services/financial/expense-money.service";
import { confirmOpeningBalances, gatherOpeningLines } from "./opening-balances.service";
import { recordPaymentInBooks, syncInvoiceBooks } from "@/services/financial/rent-postings.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

// The books read stock and shop through their module ports (P2-1); plug them in as the app does.
registerBooksModulePorts();

const C = "c1";
const start = new Date("2026-10-01T00:00:00Z");
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const r2 = (n: number) => Math.round(n * 100) / 100;
const alloc = (c: Partial<ChargeAmounts>): ChargeAmounts => ({ ...emptyCharges(), ...c });

/**
 * A Company that recorded Invoices, Payments and an Expense before its books
 * were switched on, then set a Books Start Date in the past.
 */
async function setup() {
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
  // Phase 0 step 8: the fee comes from the Unit's open Management Mandate.
  db.seed("managementMandate", { id: "m1", companyId: C, unitId: "u1", ownershipId: null, startDate: day("2025-01-01"), endDate: null, isActive: true, isDeleted: false, origin: "RECORDED", feesAreAssumed: false, periodApportionment: "WHOLE_PERIOD" });
  db.seed("unitFeeSettings", { companyId: C, unitId: "u1", mandateId: "m1", serviceFeeType: "PERCENTAGE", serviceFeeValue: 10, additionalFees: [], isDeleted: false });
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

async function issueInvoice(ctx: Ctx, inv: { id: string; unitId: string; rent: number; deposit?: number; invoiceDate: Date }) {
  const deposit = inv.deposit ?? 0;
  const total = r2(inv.rent + deposit);
  ctx.db.seed("invoice", {
    id: inv.id,
    companyId: C,
    invoiceNumber: `INV-${inv.id}`,
    tenantId: "t1",
    unitId: inv.unitId,
    buildingId: "b1",
    leaseId: `lease-${inv.unitId}`,
    totalAmount: total,
    rentAmount: inv.rent,
    securityDepositAmount: deposit || null,
    includesSecurityDeposit: deposit > 0,
    waterAmount: null,
    electricityAmount: null,
    wasteAmount: null,
    paidAmount: 0,
    balance: total,
    status: "PENDING",
    dueDate: inv.invoiceDate,
    invoiceDate: inv.invoiceDate,
    isDeleted: false,
  });
  await ctx.run((tx) => syncInvoiceBooks(tx, { companyId: C, invoiceId: inv.id }));
}

async function pay(
  ctx: Ctx,
  p: { id: string; invoiceId: string; unitId: string; amount: number; allocation: ChargeAmounts; accountId: string; paidAt: Date },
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
        accountId: p.accountId,
        paidAt: p.paidAt,
        receiptNumber: `RCT-${p.id}`,
        fromSecurityDeposit: false,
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

/** Everything recorded while the books were off; the start date is then set to 1 October. */
async function recordBeforeBooksWereOn(ctx: Ctx) {
  await issueInvoice(ctx, { id: "i1", unitId: "u1", rent: 500, deposit: 500, invoiceDate: day("2026-10-02") });
  await issueInvoice(ctx, { id: "i2", unitId: "u2", rent: 300, invoiceDate: day("2026-10-02") });
  await pay(ctx, { id: "p1", invoiceId: "i1", unitId: "u1", amount: 600, allocation: alloc({ SECURITY_DEPOSIT: 500, RENT: 100 }), accountId: "cash", paidAt: day("2026-10-03") });
  await pay(ctx, { id: "p2", invoiceId: "i2", unitId: "u2", amount: 300, allocation: alloc({ RENT: 300 }), accountId: "bank", paidAt: day("2026-10-03") });
  // Paid in advance: before the start, for an Invoice dated after it.
  await issueInvoice(ctx, { id: "i3", unitId: "u1", rent: 200, invoiceDate: day("2026-10-10") });
  await pay(ctx, { id: "p3", invoiceId: "i3", unitId: "u1", amount: 200, allocation: alloc({ RENT: 200 }), accountId: "cash", paidAt: day("2026-09-28") });
  await ctx.run((tx) =>
    syncExpenseMoney(tx, {
      companyId: C,
      expenseId: "e1",
      before: null,
      after: {
        id: "e1",
        title: "Leak repair",
        amount: 40,
        accountId: "cash",
        categoryId: "repairs",
        expenseDate: day("2026-10-04"),
        createdAt: day("2026-10-04"),
        buildingId: "b1",
        unitId: "u2",
        isOwnerChargeable: false,
      },
    }),
  );
  ctx.db.seed("expense", {
    id: "e1",
    companyId: C,
    title: "Leak repair",
    amount: 40,
    accountId: "cash",
    categoryId: "repairs",
    expenseDate: day("2026-10-04"),
    createdAt: day("2026-10-04"),
    buildingId: "b1",
    unitId: "u2",
    isOwnerChargeable: false,
  });
  await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: start } });
}

async function balance(ctx: Ctx, where: Record<string, unknown>, side: "debit" | "credit" = "debit") {
  const account = ctx.db.all("ledgerAccount").find((a) => Object.entries(where).every(([k, v]) => a[k] === v));
  if (!account) return 0;
  const t = (await getLedgerTotals(ctx.db.direct, C)).get(account.id as string);
  if (!t) return 0;
  return r2(side === "debit" ? t.debit - t.credit : t.credit - t.debit);
}

/** Tenant Receivable, Owner Funds Payable and each Cash & Bank Account agree with their records; every entry balances. */
async function expectBooksAgree(ctx: Ctx) {
  const owed = r2(ctx.db.all("invoice").filter((i) => !i.isDeleted).reduce((s, i) => s + (i.balance as number), 0));
  expect({ receivable: await balance(ctx, { systemKey: "RENT_RECEIVABLE" }) }).toEqual({ receivable: owed });
  const ledger = r2(
    ctx.db
      .all("ownerLedgerTransaction")
      .filter((t) => !t.isDeleted)
      .reduce((s, t) => s + (isOwnerLedgerCredit(t.type as string) ? 1 : -1) * (t.amount as number), 0),
  );
  expect({ ownerFunds: await balance(ctx, { systemKey: "OWNER_FUNDS_PAYABLE" }, "credit") }).toEqual({ ownerFunds: ledger });
  for (const a of ctx.db.all("account")) {
    expect({ id: a.id, ledger: await balance(ctx, { cashAndBankAccountId: a.id }) }).toEqual({ id: a.id, ledger: a.balance });
  }
  const perEntry = new Map<string, number>();
  for (const l of ctx.db.all("journalLine")) {
    const k = l.journalEntryId as string;
    perEntry.set(k, (perEntry.get(k) ?? 0) + Math.round(((l.debit as number) - (l.credit as number)) * 100));
  }
  expect([...perEntry.values()].filter((v) => v !== 0)).toEqual([]);
}

describe("Books catch-up", () => {
  it("nothing posts while the books are off", async () => {
    const ctx = await setup();
    await recordBeforeBooksWereOn(ctx);
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
  });

  it("previews, then posts every record dated on or after the start — once", async () => {
    const ctx = await setup();
    await recordBeforeBooksWereOn(ctx);

    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts).toEqual({ INVOICE: 3, PAYMENT: 2, EXPENSE: 1 });
    expect(ctx.db.all("journalEntry")).toHaveLength(0);

    const first = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(first.failed).toEqual([]);
    expect(first.counts).toEqual({ INVOICE: 3, PAYMENT: 2, EXPENSE: 1 });

    const again = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(again.total).toBe(0);
    expect(ctx.db.all("journalEntry")).toHaveLength(6);

    // Owner rent on i1: 500 invoiced, 100 collected → 400 still held; the fee is income.
    expect(await balance(ctx, { systemKey: "UNCOLLECTED_OWNER_RENT" }, "credit")).toBe(r2(400 + 200));
    expect(await balance(ctx, { systemKey: "SERVICE_FEE_INCOME" }, "credit")).toBe(10);
    expect(await balance(ctx, { systemKey: "SECURITY_DEPOSITS_HELD" }, "credit")).toBe(500);
    expect(await balance(ctx, { systemKey: "RENT_INCOME" }, "credit")).toBe(300);
  });

  it("the System Start Date can be moved later and back earlier; the books always agree with the records", async () => {
    const ctx = await setup();
    await recordBeforeBooksWereOn(ctx);
    await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    const confirm = async (on: Date) => {
      const { lines } = await gatherOpeningLines(ctx.db.direct, C, on);
      await ctx.run((tx) => confirmOpeningBalances(tx, C, {}, { drafts: lines }));
    };
    await confirm(start);
    await expectBooksAgree(ctx);

    // Later: the 2 Oct Invoices become balances brought forward.
    await expect(changeBooksStartDate(C, { date: "2026-10-03" }, { db: ctx.db.asGlobalClient, run: ctx.run })).rejects.toThrow(/reason/);
    const later = await changeBooksStartDate(C, { date: "2026-10-03", reason: "Started counting from the 3rd" }, { db: ctx.db.asGlobalClient, run: ctx.run });
    expect(later.reversed).toBe(2);
    expect(later.posted.total).toBe(0);
    await confirm(day("2026-10-03"));
    await expectBooksAgree(ctx);

    // Back earlier: the two Invoices post again, and nothing is posted twice.
    const earlier = await changeBooksStartDate(C, { date: "2026-10-01", reason: "Back to the 1st" }, { db: ctx.db.asGlobalClient, run: ctx.run });
    expect(earlier.posted.counts).toEqual({ INVOICE: 2 });
    await confirm(start);
    await expectBooksAgree(ctx);
    expect((await previewBooksCatchUp(ctx.db.direct, C)).total).toBe(0);
  });

  it("Manual Journals dated before a later date block the change", async () => {
    const ctx = await setup();
    await recordBeforeBooksWereOn(ctx);
    await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    const capital = ctx.db.all("ledgerAccount").find((a) => a.systemKey === "CAPITAL")!;
    const loans = ctx.db.all("ledgerAccount").find((a) => a.systemKey === "LOANS")!;
    await ctx.run((tx) =>
      createManualJournal(tx, C, {
        date: "2026-10-02",
        memo: "Loan moved to capital",
        lines: [
          { ledgerAccountId: loans.id as string, debit: 50 },
          { ledgerAccountId: capital.id as string, credit: 50 },
        ],
      }),
    );
    await expect(
      changeBooksStartDate(C, { date: "2026-10-05", reason: "Later" }, { db: ctx.db.asGlobalClient, run: ctx.run }),
    ).rejects.toThrow(/Manual Journal/);
  });

  it("with the Opening Balances, the books agree with every record", async () => {
    const ctx = await setup();
    await recordBeforeBooksWereOn(ctx);
    await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    const { lines } = await gatherOpeningLines(ctx.db.direct, C, start);
    await ctx.run((tx) => confirmOpeningBalances(tx, C, {}, { drafts: lines }));

    // Tenant Receivable = what Invoices still owe (i1 400; i2 and i3 paid).
    const owed = r2(
      ctx.db
        .all("invoice")
        .filter((i) => !i.isDeleted)
        .reduce((s, i) => s + (i.balance as number), 0),
    );
    expect(owed).toBe(400);
    expect(await balance(ctx, { systemKey: "RENT_RECEIVABLE" })).toBe(owed);
    // Its detail by charge: i1's rent 400 (the deposit was paid first).
    const detail = await tenantBalances(ctx.db.direct, C);
    expect(detail.owed).toMatchObject({ total: 400, RENT: 400, SECURITY_DEPOSIT: 0 });
    expect(detail.deposits).toEqual({ invoiced: 500, received: 500, notYetReceived: 0 });
    // Tenant by Tenant, by charge: adds up to the account.
    const rows = await tenantReceivableByTenant(ctx.db.direct, C, day("2026-10-20"));
    expect(rows.map((r) => [r.tenantId, r.owed.RENT, r.owed.total, r.openInvoices])).toEqual([["t1", 400, 400, 1]]);
    expect(rows[0].aging).toEqual({ current: 0, d1_30: 400, d31_60: 0, d60plus: 0 });
    // i3's rent was collected before the start: nothing still held for it.
    expect(await balance(ctx, { systemKey: "UNCOLLECTED_OWNER_RENT" }, "credit")).toBe(400);
    // Owner Funds Payable = the Owner Ledger.
    const ledger = r2(
      ctx.db
        .all("ownerLedgerTransaction")
        .filter((t) => !t.isDeleted)
        .reduce((s, t) => s + (isOwnerLedgerCredit(t.type as string) ? 1 : -1) * (t.amount as number), 0),
    );
    expect(await balance(ctx, { systemKey: "OWNER_FUNDS_PAYABLE" }, "credit")).toBe(ledger);
    // Each Cash & Bank Account = its Ledger Account.
    for (const a of ctx.db.all("account")) {
      expect({ id: a.id, ledger: await balance(ctx, { cashAndBankAccountId: a.id }) }).toEqual({ id: a.id, ledger: a.balance });
    }
    // Every entry balances.
    const perEntry = new Map<string, number>();
    for (const l of ctx.db.all("journalLine")) {
      const k = l.journalEntryId as string;
      perEntry.set(k, (perEntry.get(k) ?? 0) + Math.round(((l.debit as number) - (l.credit as number)) * 100));
    }
    expect([...perEntry.values()].filter((v) => v !== 0)).toEqual([]);
  });
});
