import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { planSecurityDepositRefundEntries } from "@/services/financial/cash-and-bank-rules";
import { ensureChartOfAccounts, getLedgerTotals } from "@/services/books/books.service";
import { previewBooksCatchUp, runBooksCatchUp } from "@/services/books/books-catch-up.service";
import { refundSecurityDepositInBooks } from "@/services/financial/rent-postings.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

/**
 * A SECURITY DEPOSIT REFUND REACHES THE BOOKS - the first of the five paths.
 *
 * The owner, 18 November 2026, 03:10:
 *
 *   "Five paths declare a catch-up kind or refuse. A day, not a project, and then the default flip
 *    has nothing left to catch. TWO OF THE FIVE ARE CASH LEAVING A BANK ACCOUNT, which is the whole
 *    argument."
 *
 * and, on this path, 17 November 2026, 20:40:
 *
 *   "cash leaves, no catch-up kind, and WHICH SIDE OF THE LINE IT FALLS ON IS DECIDED BY A DATE THE
 *    USER TYPES."
 *
 * Two things were wrong, and each has its own case below:
 *
 *   1. the typed refund date decided nothing - the entry was dated `new Date()`;
 *   2. nothing asserted the books were open, so a refund dated before the Books Start Date took
 *      money out of a Cash & Bank Account with no Journal Entry behind it;
 *
 * and the third is the reason this is one of the five:
 *
 *   3. a Company with no Books Start Date got no entry and NO CATCH-UP KIND, so nothing would ever
 *      post it.
 *
 * A THIRD CLAIM I MADE AND WITHDREW. I first wrote that the cash moving BEFORE the assertion was a
 * fault of its own, like the WaafiPay refund. I planted the old order and all seven cases stayed
 * green: `withCashAndBankTransaction` is a real `$transaction`, so a throw after the cash write
 * rolls it back. The case below checks the balance after a refusal, and it would pass with the
 * assertion in either place - it is there to pin the refusal, not an ordering claim.
 */
registerBooksModulePorts();

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const r2 = (n: number) => Math.round(n * 100) / 100;

async function setup() {
  const db = new FakePrisma();
  db.defaults.lease = { isDeleted: false };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.seed("company", { id: C, currency: "USD", timezone: "Africa/Mogadishu" });
  db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 2000, isDeleted: false, isActive: true });
  db.seed("unit", { id: "u1", companyId: C, buildingId: "b1", isDeleted: false });
  db.seed("lease", {
    id: "L1",
    companyId: C,
    unitId: "u1",
    securityDeposit: 500,
    refundStatus: "REFUNDED",
    refundAmount: 500,
    refundDate: day("2026-10-20"),
  });
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

/** What the two Lease routes now do, in one call: assert, cash, books. */
const refund = (ctx: Ctx, over: { date: Date | null; amount?: number }) =>
  ctx.run((tx) =>
    refundSecurityDepositInBooks(tx, {
      companyId: C,
      leaseId: "L1",
      entries: planSecurityDepositRefundEntries({ refundStatus: "REFUNDED", refundAmount: over.amount ?? 500, accountId: "cash" }),
      unitId: "u1",
      buildingId: "b1",
      date: over.date,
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
const entriesOf = (ctx: Ctx, type: string) => ctx.db.all("journalEntry").filter((e) => e.sourceType === type);

describe("a Security Deposit refund and the Books Start Date", () => {
  it("PLANTED: with no Books Start Date the cash leaves, nothing posts - and the catch-up brings it back", async () => {
    const ctx = await setup();
    // A company in its first week: no Books Start Date at all, which is not an error state.
    await refund(ctx, { date: day("2026-10-20") });
    expect(cashBalance(ctx), "the Tenant has their deposit back").toBe(1500);
    expect(ctx.db.all("journalEntry"), "and the books are off, so nothing posted").toHaveLength(0);

    // Now the books start, on a day before the refund.
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });

    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.SECURITY_DEPOSIT_REFUND, "the refund is waiting, and the books can see it").toBe(1);

    const out = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(out.failed).toEqual([]);
    expect(out.counts.SECURITY_DEPOSIT_REFUND).toBe(1);

    // Security Deposits Held comes down by 500, and the Cash & Bank side agrees with the account.
    expect(await balance(ctx, { systemKey: "SECURITY_DEPOSITS_HELD" }, "credit")).toBe(-500);
    expect(await balance(ctx, { cashAndBankAccountId: "cash" })).toBe(-500);

    // Idempotent: a second run finds nothing.
    const again = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(again.total).toBe(0);
  });

  it("PLANTED: the date the user types is the date of the entry, not the day the button was pressed", async () => {
    const ctx = await setup();
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    await refund(ctx, { date: day("2026-10-20") });
    const [entry] = entriesOf(ctx, "SECURITY_DEPOSIT_REFUND");
    expect(entry, "the refund posted").toBeTruthy();
    expect((entry.date as Date).toISOString().slice(0, 10), "the typed refund date, not today").toBe("2026-10-20");
  });

  it("PLANTED: a refund typed before the Books Start Date is refused, and the cash does not move", async () => {
    const ctx = await setup();
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-15") } });
    const before = cashBalance(ctx);
    await expect(refund(ctx, { date: day("2026-10-02") })).rejects.toThrow(/before the Books Start Date/);
    expect(cashBalance(ctx), "the refusal rolls the transaction back: nothing left the account").toBe(before);
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
  });

  it("PLANTED: the refusal names actions that exist - the refund date, and the System Start Date page", async () => {
    const ctx = await setup();
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-15") } });
    const err = await refund(ctx, { date: day("2026-10-02") }).catch((e: unknown) => e as Error);
    /*
     * The owner, 18 November 2026: "A refusal may only name an action that exists. If the message
     * says to do something, there is a route that does it, and a test proves the route is there."
     * Both routes are proved in the second describe block.
     */
    expect(err.message).toMatch(/Change the refund date/);
    expect(err.message).toMatch(/System Start Date on Accounting/);
  });

  it("a refund on or after the start posts as it always did", async () => {
    const ctx = await setup();
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    await refund(ctx, { date: day("2026-10-20") });
    expect(entriesOf(ctx, "SECURITY_DEPOSIT_REFUND")).toHaveLength(1);
    expect(cashBalance(ctx)).toBe(1500);
    const out = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(out.counts.SECURITY_DEPOSIT_REFUND ?? 0, "already posted: the catch-up has nothing to do").toBe(0);
  });

  it("a Lease with no typed refund date behaves exactly as it did before: today", async () => {
    const ctx = await setup();
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    await refund(ctx, { date: null });
    const [entry] = entriesOf(ctx, "SECURITY_DEPOSIT_REFUND");
    expect(Math.abs((entry.date as Date).getTime() - Date.now()) < 60_000).toBe(true);
  });
});

describe("the refusals the review found, each with its own case", () => {
  it("PLANTED: a second refund on the same Lease is refused, because one Lease can hold one entry", async () => {
    const ctx = await setup();
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    await refund(ctx, { date: day("2026-10-20") });
    expect(cashBalance(ctx)).toBe(1500);
    /*
     * The reviewer paid out a second refund of 300 on the same Lease and watched it leave the bank
     * with no entry and nothing reported: the journal source is (SECURITY_DEPOSIT_REFUND, leaseId),
     * so the second one can never be posted. It is refused now.
     */
    await expect(refund(ctx, { date: day("2026-10-25"), amount: 300 })).rejects.toThrow(/has already been refunded/);
    expect(cashBalance(ctx), "and the second 300 stays in the bank").toBe(1500);
    expect(entriesOf(ctx, "SECURITY_DEPOSIT_REFUND")).toHaveLength(1);
  });

  it("PLANTED: a refund dated in the future is refused, and the refusal names the field", async () => {
    const ctx = await setup();
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const future = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000);
    const err = await refund(ctx, { date: future }).catch((e: unknown) => e as Error);
    // An exposure this change created: before it, the entry was always dated `new Date()`.
    expect(err.message).toMatch(/cannot be dated in the future/);
    expect(err.message, "the refund date is the field the user can change").toMatch(/Change the refund date/);
    expect(cashBalance(ctx)).toBe(2000);
  });

  it("the second refund is refused by the CASH, not by refundStatus, which is a free string", async () => {
    const ctx = await setup();
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    await refund(ctx, { date: day("2026-10-20") });
    // REFUNDED -> PENDING -> REFUNDED is what re-arms the route; the AccountTransaction does not care.
    await ctx.db.direct.lease.updateMany({ where: { id: "L1" }, data: { refundStatus: "PENDING" } });
    await expect(refund(ctx, { date: day("2026-10-25"), amount: 300 })).rejects.toThrow(/has already been refunded/);
  });
});

describe("legacy data: two refund payments on one Lease", () => {
  it("PLANTED: only the first can be posted, and the second is named rather than dropped", async () => {
    const ctx = await setup();
    /*
     * The one-refund-per-Lease guard landed on 18 November 2026, so rows written before it can hold
     * two refund DEBITs under one reference - and the journal source is
     * (SECURITY_DEPOSIT_REFUND, leaseId), so one Lease can hold exactly ONE entry. A helper that
     * kept "the first movement" would post that one and never mention the other. Found by the
     * review of the second path, looking at what the FIRST path left behind.
     */
    for (const [amount, day_] of [
      [300, "2026-10-20"],
      [200, "2026-10-25"],
    ] as const) {
      ctx.db.seed("accountTransaction", {
        companyId: C,
        accountId: "cash",
        amount,
        type: "DEBIT",
        balanceAfter: 0,
        referenceType: "SECURITY_DEPOSIT_REFUND",
        referenceId: "L1",
        createdAt: day(day_),
      });
    }
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });

    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.SECURITY_DEPOSIT_REFUND, "one entry, because one is all the source can hold").toBe(1);
    expect(preview.warnings.join(" ")).toMatch(/has 2 Security Deposit refund payment\(s\)/);
    expect(preview.warnings.join(" "), "and it says which one was posted").toMatch(/only the first \(300\) is posted/);
  });
});

describe("the action each refusal names, proved by importing the thing that does it", () => {
  /*
   * The owner, 18 November 2026: "A refusal may only name an action that exists. If the message
   * says to do something, there is a route that does it, and A TEST PROVES THE ROUTE IS THERE."
   *
   * My first version of this proved the WRONG route. It imported `putBooksSettings`, which sets a
   * System Start Date for the first time and refuses once Journal Entries exist - the very
   * situation the hint addresses. The route that moves a started date earlier is the system-start
   * CHANGE route. Caught by the review, and it is exactly the mistake the rule exists to stop.
   */
  it('"move the System Start Date on Accounting -> System Start" is the change route, and it moves EARLIER', async () => {
    const { postSystemStartChange } = await import("@/controller/admin/accounting/AccountingController");
    expect(typeof postSystemStartChange, "POST /accounting/system-start/change { date, reason }").toBe("function");
    const mod = await import("@/services/books/books-start-change.service");
    expect(typeof mod.changeBooksStartDate, "and the service behind it").toBe("function");
    // The direction the hint asks for has to be one the service supports, or the route is no use.
    const source = (await import("node:fs")).readFileSync("src/services/books/books-start-change.service.ts", "utf8");
    expect(source, 'the hint says "move it", so EARLIER must be a direction it takes').toMatch(/"EARLIER"/);
  });

  it('"change the refund date" is a field both Lease routes accept and write', async () => {
    const v = await import("@/validation/admin/lease/LeaseValidation");
    const shapes = Object.values(v).filter(
      (x): x is { shape: Record<string, unknown> } => !!x && typeof x === "object" && "shape" in (x as object),
    );
    const withRefundDate = shapes.filter((x) => "refundDate" in x.shape);
    expect(withRefundDate.length, "the lease update and the termination both take it").toBeGreaterThanOrEqual(2);
  });
});
