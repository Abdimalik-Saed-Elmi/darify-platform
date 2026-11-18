import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { ensureChartOfAccounts, getLedgerTotals } from "@/services/books/books.service";
import { previewBooksCatchUp, runBooksCatchUp } from "@/services/books/books-catch-up.service";
import { refundPaymentInBooks } from "@/services/financial/rent-postings.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

/**
 * THE KEPT PART OF A PARTLY REFUNDED PAYMENT - the third of the five paths, and a warning that had
 * been telling people something untrue.
 *
 * The owner, 18 November 2026, 03:10: "Five paths declare a catch-up kind or refuse."
 *
 * A Payment of 1000 is taken and 300 refunded. The live path reverses the Payment's entry in full -
 * the Invoice stops counting it - and posts the 700 kept: as the OWNER'S money less the fee on an
 * owner's unit, and as the Company's income only where there is no Owner (the owner's ruling of
 * 18 November 2026, 10:00; this said "as Other Income" until then). With no Books Start Date
 * none of it posts, and the catch-up then skipped the Payment altogether, because it listed
 * `status: { not: "REFUNDED" }`. So 700 sat in the bank with nothing behind it and no kind would
 * ever post it.
 *
 * AND THE REASON IT GAVE WAS FALSE:
 *
 *   "N refunded Payment(s) dated after the start were not posted: they moved money in and back out."
 *
 * True of a full refund. Untrue of a partial one, on every catch-up run, to everybody.
 */
registerBooksModulePorts();

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const r2 = (n: number) => Math.round(n * 100) / 100;

async function setup() {
  const db = new FakePrisma();
  db.defaults.financialPayment = { isDeleted: false, status: "PAID" };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.seed("company", { id: C, currency: "USD", timezone: "Africa/Mogadishu" });
  db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 0, isDeleted: false, isActive: true });
  db.seed("unit", { id: "u1", companyId: C, buildingId: "b1", isDeleted: false });
  // u2 belongs to Owner o1 on a 10% Service Fee, so the kept part has an Owner and a fee to split
  // (the owner's ruling of 18 November 2026, 10:00). u1 stays the Company's own, as the control.
  db.seed("unit", { id: "u2", companyId: C, buildingId: "b1", isDeleted: false });
  db.seed("ownership", { companyId: C, unitId: "u2", ownerId: "o1", isDeleted: false, isActive: true, startDate: day("2025-01-01") });
  db.seed("managementMandate", { id: "m1", companyId: C, unitId: "u2", ownershipId: null, startDate: day("2025-01-01"), endDate: null, isActive: true, isDeleted: false, origin: "RECORDED", feesAreAssumed: false, periodApportionment: "WHOLE_PERIOD" });
  db.seed("unitFeeSettings", { companyId: C, unitId: "u2", mandateId: "m1", serviceFeeType: "PERCENTAGE", serviceFeeValue: 10, additionalFees: [], isDeleted: false });
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

/** A Payment with no Invoice, taken and sitting in the Cash box. */
function takePayment(ctx: Ctx, id: string, amount: number, paidAt: Date, invoiceId: string | null = null, unitId = "u1") {
  ctx.db.seed("financialPayment", {
    id,
    companyId: C,
    receiptNumber: `RCP-${id}`,
    tenantId: "t1",
    unitId,
    invoiceId,
    amount,
    paidAt,
    accountId: "cash",
    status: "PAID",
    isDeleted: false,
    fromSecurityDeposit: false,
    paymentMonth: "2026-10",
  });
  /*
   * The cash the Payment brought in, under the reference type the Payment route really writes:
   * CASH_AND_BANK_REFERENCE.PAYMENT = "PAYMENT". The first version of this seeded
   * "FINANCIAL_PAYMENT" and called it "as the Payment route brings it in" - that string is the OWNER
   * LEDGER's reference type, used by no cash writer, so a plant that read the kept amount off the
   * Payment's own movement would have been measured against data no route produces.
   */
  ctx.db.seed("accountTransaction", {
    companyId: C,
    accountId: "cash",
    amount,
    type: "CREDIT",
    balanceAfter: amount,
    referenceType: "PAYMENT",
    referenceId: id,
    createdAt: paidAt,
  });
  const account = ctx.db.all("account").find((a) => a.id === "cash")!;
  account.balance = r2((account.balance as number) + amount);
}

const refund = (ctx: Ctx, id: string, amount: number, refundAmount: number, paidAt: Date, invoiceId: string | null = null) =>
  ctx.run((tx) =>
    refundPaymentInBooks(tx, {
      companyId: C,
      payment: {
        id,
        amount,
        accountId: "cash",
        receiptNumber: `RCP-${id}`,
        paidAt,
        invoiceId,
        unitId: (ctx.db.all("financialPayment").find((p) => p.id === id)?.unitId as string) ?? "u1",
        fromSecurityDeposit: ((ctx.db.all("financialPayment").find((p) => p.id === id)?.fromSecurityDeposit as boolean) ?? false),
        tenantId: "t1",
      } as never,
      refundAmount,
      cashDescription: `Refund of RCP-${id}`,
    }),
  );

async function balance(ctx: Ctx, where: Record<string, unknown>, side: "debit" | "credit" = "debit") {
  const account = ctx.db.all("ledgerAccount").find((a) => Object.entries(where).every(([k, v]) => a[k] === v));
  if (!account) return 0;
  const t = (await getLedgerTotals(ctx.db.direct, C)).get(account.id as string);
  if (!t) return 0;
  return r2(side === "debit" ? t.debit - t.credit : t.credit - t.debit);
}

const cashBalance = (ctx: Ctx) => (ctx.db.all("account").find((a) => a.id === "cash")?.balance as number) ?? 0;

describe("a partly refunded Payment, with no Books Start Date", () => {
  it("PLANTED: the kept part is waiting, and the catch-up posts it", async () => {
    const ctx = await setup();
    takePayment(ctx, "p1", 1000, day("2026-10-10"));
    await refund(ctx, "p1", 1000, 300, day("2026-10-10"));
    // The refund movement a day after the Payment, so the entry's date cannot pass by accidentally
    // equalling `paidAt` - which is what let a `date: payment.paidAt` plant through before.
    await ctx.db.direct.accountTransaction.updateMany({
      where: { referenceType: "PAYMENT_REFUND", referenceId: "p1" },
      data: { createdAt: day("2026-10-11") },
    });
    expect(cashBalance(ctx), "1000 in, 300 back out").toBe(700);
    expect(ctx.db.all("journalEntry"), "the books were off").toHaveLength(0);

    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });

    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.PAYMENT_REFUND_KEPT, "the 700 kept is waiting").toBe(1);
    expect(preview.counts.PAYMENT ?? 0, "the Payment itself is not posted: its entry was reversed").toBe(0);

    const out = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(out.failed).toEqual([]);
    expect(out.counts.PAYMENT_REFUND_KEPT).toBe(1);

    // What is actually in the bank is what the books now say - and on THIS unit, which has no
    // Owner, it is the Company's income. The owner's unit is the case further down.
    expect(await balance(ctx, { cashAndBankAccountId: "cash" })).toBe(700);
    expect(await balance(ctx, { systemKey: "OTHER_INCOME" }, "credit")).toBe(700);

    /*
     * AND THE CLAIM THIS CHANGE IS NAMED AFTER, which my first version asserted nowhere: a company
     * whose only refund is a PARTIAL one is told nothing, because there is nothing to tell. The old
     * code printed "they moved money in and back out" here, which was false.
     */
    expect(preview.warnings, "a partial refund is posted, so there is nothing to warn about").toEqual([]);

    /*
     * AND THE DATE, which was load-bearing and untested: the review showed that a plant of
     * `date: payment.paidAt` passed all five cases. The entry takes the REFUND's own day, which is
     * also what the start filter runs on.
     */
    const [kept] = ctx.db.all("journalEntry").filter((e) => e.sourceType === "PAYMENT_REFUND_KEPT");
    expect((kept.date as Date).toISOString().slice(0, 10), "the day the refund went out").toBe("2026-10-11");
  });

  it("PLANTED: a FULLY refunded Payment posts nothing, and the warning about it is true", async () => {
    const ctx = await setup();
    takePayment(ctx, "p2", 500, day("2026-10-12"));
    await refund(ctx, "p2", 500, 500, day("2026-10-12"));
    expect(cashBalance(ctx), "in and all of it back out").toBe(0);
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.PAYMENT_REFUND_KEPT ?? 0, "nothing is left to record").toBe(0);
    expect(preview.warnings.join(" ")).toMatch(/fully refunded Payment\(s\) were not posted/);
    expect(preview.warnings.join(" "), "and it no longer says this of a PARTIAL refund").toMatch(/all of it back out/);
  });

  it("PLANTED: the kept amount is read from the refund's own movement, not assumed", async () => {
    const ctx = await setup();
    takePayment(ctx, "p3", 900, day("2026-10-14"));
    await refund(ctx, "p3", 900, 250, day("2026-10-14"));
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(await balance(ctx, { systemKey: "OTHER_INCOME" }, "credit"), "900 less 250").toBe(650);
    expect(await balance(ctx, { cashAndBankAccountId: "cash" })).toBe(650);
  });

  it("a refunded Payment with no refund movement is said out loud, not guessed", async () => {
    const ctx = await setup();
    takePayment(ctx, "p4", 400, day("2026-10-16"));
    // REFUNDED with no PAYMENT_REFUND movement: cancelled under an older path, or pre-movement data.
    await ctx.db.direct.financialPayment.updateMany({ where: { id: "p4" }, data: { status: "REFUNDED" } });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.PAYMENT_REFUND_KEPT ?? 0).toBe(0);
    expect(preview.warnings.join(" ")).toMatch(/no refund movement to read/);
    expect(preview.warnings.join(" ")).toMatch(/RCP-p4/);
  });

  it("PLANTED: an invoice-linked partial refund - the receivable stands and the kept part is income", async () => {
    const ctx = await setup();
    // The case a reader actually cares about, and the one the first version of this file never ran.
    ctx.db.seed("invoice", {
      id: "i1",
      companyId: C,
      invoiceNumber: "INV-i1",
      tenantId: "t1",
      unitId: "u1",
      invoiceDate: day("2026-10-05"),
      dueDate: day("2026-10-05"),
      totalAmount: 1000,
      rentAmount: 1000,
      balance: 1000,
      status: "SENT",
      isDeleted: false,
    });
    takePayment(ctx, "p6", 1000, day("2026-10-10"), "i1");
    await refund(ctx, "p6", 1000, 300, day("2026-10-10"), "i1");
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const out = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(out.failed).toEqual([]);
    /*
     * The Invoice posts in full and the Payment does not (its entry was reversed), so the receivable
     * stands at 1000 - and the 700 the Tenant did not get back is the Company's, this Unit having no
     * Owner. That is exactly what
     * the live path produces with the books open the whole time.
     */
    expect(await balance(ctx, { systemKey: "RENT_RECEIVABLE" })).toBe(1000);
    expect(await balance(ctx, { systemKey: "OTHER_INCOME" }, "credit")).toBe(700);
    expect(out.counts.PAYMENT ?? 0, "the refunded Payment is not posted as a Payment").toBe(0);
  });

  it("PLANTED: two refund payments are summed, and the fact of them is named", async () => {
    const ctx = await setup();
    takePayment(ctx, "p7", 1000, day("2026-10-10"));
    await refund(ctx, "p7", 1000, 100, day("2026-10-10"));
    // A second refund is route-guarded today, so this is the legacy shape: another movement.
    ctx.db.seed("accountTransaction", {
      companyId: C,
      accountId: "cash",
      amount: 600,
      type: "DEBIT",
      balanceAfter: 300,
      referenceType: "PAYMENT_REFUND",
      referenceId: "p7",
      createdAt: day("2026-10-14"),
    });
    const account = ctx.db.all("account").find((a) => a.id === "cash")!;
    account.balance = r2((account.balance as number) - 600);
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });

    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.warnings.join(" ")).toMatch(/more than one refund payment/);
    await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    /*
     * 1000 less 700 refunded is 300 - and the bank holds 300. The first version read ONE movement
     * and posted 900 of income for 300 of cash, inventing 600 of each, silently. That is the loss
     * path 1 closed in this very file, reintroduced by me one path later.
     */
    expect(cashBalance(ctx)).toBe(300);
    expect(await balance(ctx, { systemKey: "OTHER_INCOME" }, "credit")).toBe(300);
    expect(await balance(ctx, { cashAndBankAccountId: "cash" })).toBe(300);
  });

  it("PLANTED: a refund before the start is posted nowhere, and that is SAID", async () => {
    const ctx = await setup();
    takePayment(ctx, "p8", 1000, day("2026-09-10"));
    await refund(ctx, "p8", 1000, 300, day("2026-09-10"));
    await ctx.db.direct.accountTransaction.updateMany({
      where: { referenceType: "PAYMENT_REFUND", referenceId: "p8" },
      data: { createdAt: day("2026-09-15") },
    });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.PAYMENT_REFUND_KEPT ?? 0, "dated before the start, so the books do not take it").toBe(0);
    // The cash is not lost - the Opening Balances carry it as equity - but the period is, and
    // nobody would have been told. Path 1 warns on the mirror of this.
    expect(preview.warnings.join(" ")).toMatch(/counted in the Opening Balances rather than as income/);
  });

  it("PLANTED: refunding more than was paid is refused at the root", async () => {
    const ctx = await setup();
    takePayment(ctx, "p9", 1000, day("2026-10-10"));
    await expect(refund(ctx, "p9", 1000, 1200, day("2026-10-10"))).rejects.toThrow(/more than the Payment/);
    expect(cashBalance(ctx), "and nothing left the account").toBe(1000);
  });

  it("PLANTED: a Payment whose money came from a deposit cannot be refunded as cash", async () => {
    const ctx = await setup();
    takePayment(ctx, "p10", 1000, day("2026-10-10"));
    await ctx.db.direct.financialPayment.updateMany({ where: { id: "p10" }, data: { fromSecurityDeposit: true } });
    /*
     * Not reachable through the refund routes today, and unguarded until now: the reversal debits a
     * Cash & Bank Account for money that account never received, which took the bank negative and
     * then had the catch-up post a kept part on top of it.
     */
    await expect(refund(ctx, "p10", 1000, 300, day("2026-10-10"))).rejects.toThrow(/came from a deposit/);
    expect(cashBalance(ctx)).toBe(1000);
  });

  it("PLANTED: refunded and then cancelled - the kept part is still waiting", async () => {
    const ctx = await setup();
    takePayment(ctx, "p11", 1000, day("2026-10-10"));
    await refund(ctx, "p11", 1000, 300, day("2026-10-10"));
    /*
     * `cancelPaymentInBooks` cancels an already-refunded Payment by setting `isDeleted: true`, posts
     * no cash movement for it and reverses only JOURNAL_SOURCE.PAYMENT - so the kept 700 stays in
     * the bank and the kept entry stands. The first version of this scan filtered `isDeleted: false`
     * and lost it, exactly as filtering a cancelled advance lost its payment out.
     */
    await ctx.db.direct.financialPayment.updateMany({ where: { id: "p11" }, data: { isDeleted: true } });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.PAYMENT_REFUND_KEPT, "deleting the record does not put the cash back").toBe(1);
  });

  it("PLANTED: a full refund from BEFORE the start is not something the reader is asked to check", async () => {
    const ctx = await setup();
    takePayment(ctx, "p12", 500, day("2026-05-01"));
    await refund(ctx, "p12", 500, 500, day("2026-05-01"));
    await ctx.db.direct.accountTransaction.updateMany({
      where: { referenceType: "PAYMENT_REFUND", referenceId: "p12" },
      data: { createdAt: day("2026-05-02") },
    });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    /*
     * The first version counted EVERY full refund in the company's history, including ones correctly
     * inside the Opening Balances - and this preview runs on every System Start page load, polling
     * every four seconds, telling the reader to go and check records that were never their problem.
     * The old code filtered by date and I dropped the filter; it is back, on the refund's own day,
     * which is the basis the candidate is filtered by.
     */
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.warnings, "nothing after the start, so nothing to say").toEqual([]);
  });

  it("PLANTED: a LEGACY deposit-sourced refund is skipped by the catch-up, and said", async () => {
    const ctx = await setup();
    /*
     * The root now refuses this, so it can only arrive as data written before the guard: a REFUNDED
     * Payment whose money came from a deposit, with a refund movement beside it. Posting a kept part
     * would debit a Cash & Bank Account for money that account never received. Seeded directly,
     * because the service will no longer produce it - which is the point of having both.
     */
    takePayment(ctx, "p13", 1000, day("2026-10-10"));
    await ctx.db.direct.financialPayment.updateMany({
      where: { id: "p13" },
      data: { status: "REFUNDED", fromSecurityDeposit: true },
    });
    ctx.db.seed("accountTransaction", {
      companyId: C,
      accountId: "cash",
      amount: 300,
      type: "DEBIT",
      balanceAfter: 700,
      referenceType: "PAYMENT_REFUND",
      referenceId: "p13",
      createdAt: day("2026-10-12"),
    });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.PAYMENT_REFUND_KEPT ?? 0, "no cash came in, so none is posted out").toBe(0);
    expect(preview.warnings.join(" ")).toMatch(/never arrived as cash/);
  });

  it("PLANTED: on an OWNER'S unit the kept part is the Owner's money, less the fee - through the catch-up", async () => {
    const ctx = await setup();
    /*
     * The owner, 18 November 2026, 10:00: "The 700 that stays is rent collected on somebody else's
     * behalf... The owner is owed the 700, less the fee on it. The fee is the company's income."
     *
     * And why this case and not the live one: "the third path will replay it over every historical
     * partial refund the moment one does." The catch-up is the path that would replay it, so the
     * catch-up is where it has to be proved.
     */
    takePayment(ctx, "p20", 1000, day("2026-10-10"), null, "u2");
    // The Owner's collection for the payment, as the live Payment path writes it: rent 1000, fee 100.
    for (const [type, amount] of [["RENT_INCOME", 1000], ["SERVICE_FEE", 100]] as const) {
      ctx.db.seed("ownerLedgerTransaction", {
        companyId: C,
        ownerId: "o1",
        unitId: "u2",
        type,
        amount,
        referenceType: "FINANCIAL_PAYMENT",
        referenceId: "p20",
        isDeleted: false,
      });
    }
    await refund(ctx, "p20", 1000, 300, day("2026-10-10"));
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });

    const out = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(out.failed).toEqual([]);
    expect(out.counts.PAYMENT_REFUND_KEPT).toBe(1);

    // 700 kept of 1000 is seven tenths: rent 700, fee 70. The Owner is owed 630; the fee is ours.
    expect(await balance(ctx, { systemKey: "OWNER_FUNDS_PAYABLE" }, "credit")).toBe(630);
    expect(await balance(ctx, { systemKey: "SERVICE_FEE_INCOME" }, "credit")).toBe(70);
    expect(await balance(ctx, { systemKey: "OTHER_INCOME" }, "credit"), "not the Company's income").toBe(0);
    expect(await balance(ctx, { cashAndBankAccountId: "cash" })).toBe(700);
    /*
     * AND THE LINES CARRY THEIR UNIT. Owner money is dimensioned everywhere else in the plans, and
     * the old single OTHER_INCOME line had no dimensions - so these two were invisible to a per-unit
     * or per-building ledger read until the review pointed it out.
     */
    const [entry] = ctx.db.all("journalEntry").filter((e) => e.sourceType === "PAYMENT_REFUND_KEPT");
    const dims = ctx.db
      .all("journalLine")
      .filter((l) => l.journalEntryId === entry.id)
      .map((l) => ({ owner: l.ownerId ?? null, unit: l.unitId ?? null }));
    expect(dims.every((l) => l.unit === "u2"), "every line names the Unit").toBe(true);
    expect(dims.filter((l) => l.owner === "o1"), "the Owner's two lines name the Owner").toHaveLength(2);
  });

  it("PLANTED: and the Owner SEES it - the kept rent and its fee are on their statement", async () => {
    const ctx = await setup();
    takePayment(ctx, "p21", 1000, day("2026-10-10"), null, "u2");
    for (const [type, amount] of [["RENT_INCOME", 1000], ["SERVICE_FEE", 100]] as const) {
      ctx.db.seed("ownerLedgerTransaction", {
        companyId: C,
        ownerId: "o1",
        unitId: "u2",
        type,
        amount,
        referenceType: "FINANCIAL_PAYMENT",
        referenceId: "p21",
        isDeleted: false,
      });
    }
    await refund(ctx, "p21", 1000, 300, day("2026-10-10"));
    /*
     * "The owner never sees money that is theirs" is a statement about the STATEMENT, so the books
     * alone do not answer it. The kept collection is appended under its own reference type.
     */
    const kept = ctx.db
      .all("ownerLedgerTransaction")
      .filter((r) => r.referenceType === "FINANCIAL_PAYMENT_REFUND_KEPT" && !r.isDeleted)
      .map((r) => ({ type: r.type, amount: r.amount }))
      .sort((a, b) => String(a.type).localeCompare(String(b.type)));
    expect(kept).toEqual([
      { type: "RENT_INCOME", amount: 700 },
      { type: "SERVICE_FEE", amount: 70 },
    ]);
  });

  it("on the Company's OWN unit the kept part is still the Company's income", async () => {
    const ctx = await setup();
    // The control: no Owner, so there is nobody else it could belong to.
    takePayment(ctx, "p22", 1000, day("2026-10-10"));
    await refund(ctx, "p22", 1000, 300, day("2026-10-10"));
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(await balance(ctx, { systemKey: "OTHER_INCOME" }, "credit")).toBe(700);
    expect(await balance(ctx, { systemKey: "OWNER_FUNDS_PAYABLE" }, "credit")).toBe(0);
  });

  it("and it is idempotent: a second run has nothing to do", async () => {
    const ctx = await setup();
    takePayment(ctx, "p5", 1000, day("2026-10-18"));
    await refund(ctx, "p5", 1000, 400, day("2026-10-18"));
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    const again = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(again.total).toBe(0);
  });
});
