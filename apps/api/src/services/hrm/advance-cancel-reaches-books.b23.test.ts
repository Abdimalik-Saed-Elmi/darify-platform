import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { ensureChartOfAccounts, getLedgerTotals } from "@/services/books/books.service";
import { previewBooksCatchUp, runBooksCatchUp } from "@/services/books/books-catch-up.service";
import { cancelSalaryAdvance, disburseSalaryAdvance } from "@/services/hrm/payroll-money.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

/**
 * A CANCELLED SALARY ADVANCE, AND THE DISBURSEMENT IT TOOK WITH IT - the second of the five paths.
 *
 * The owner, 18 November 2026, 03:10: "Five paths declare a catch-up kind or refuse. TWO OF THE FIVE
 * ARE CASH LEAVING A BANK ACCOUNT, which is the whole argument."
 *
 * It loses TWO entries rather than one:
 *
 *   1. cancelling sets `isDeleted: true`, and the catch-up listed advances `where isDeleted: false` -
 *      so the DISBURSEMENT, money that left the bank earlier, dropped out with it. Deleting the
 *      record does not put the cash back.
 *   2. and the cancellation itself, money coming back, had no kind at all.
 *
 * WHAT THIS CORRECTS, EXACTLY - and the review of 18 November 2026 made me say it properly. It
 * corrects the AUDIT TRAIL, not a balance. Two cash movements had no Journal Entry; the FIGURES were
 * already right either way, because the Opening Balances line for Salary Advances is "outstanding
 * now less what the books recorded since the start" and absorbed both legs into equity. The
 * reviewer measured old against new in three scenarios and the trial balance was identical in all
 * three. So the defect is the one the owner's rule of 17 November names - cash leaving a bank
 * account must have a document - and not a wrong number.
 *
 * A CLAIM I WITHDREW. I also wrote that `cashTransactionsByReference`, keeping "the first row per
 * referenceId" from an unordered findMany, could hand a caller the CREDIT when it asked for the
 * DEBIT and lose the candidate in silence. It could not: the only writer of a second movement under
 * one reference is the cancellation, which sets `isDeleted: true` in the same transaction, and the
 * old listing filtered those rows out, so the map was never consulted for a two-movement reference.
 * The ordering is hardening and the comments say so.
 */
registerBooksModulePorts();

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const r2 = (n: number) => Math.round(n * 100) / 100;

async function setup() {
  const db = new FakePrisma();
  db.defaults.salaryAdvance = { isDeleted: false };
  db.seed("company", { id: C, currency: "USD", timezone: "Africa/Mogadishu" });
  db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 3000, isDeleted: false, isActive: true });
  db.seed("employee", { id: "e1", companyId: C, fullName: "Staff Invented", isDeleted: false });
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

/** An advance of 400 paid out, as the Advance route pays it. */
async function payOut(ctx: Ctx, id = "a1", amount = 400) {
  ctx.db.seed("salaryAdvance", {
    id,
    companyId: C,
    employeeId: "e1",
    accountId: "cash",
    amount,
    remainingBalance: amount,
    requestDate: day("2026-10-05"),
    repaymentType: "LUMP_SUM",
    status: "PAID",
    isDeleted: false,
  });
  await ctx.run((tx) =>
    disburseSalaryAdvance(tx, { companyId: C, advance: { id, accountId: "cash", amount }, staffName: "Staff Invented" }),
  );
}

/** And cancelled, as the Advance route cancels it: the unrecovered part comes back. */
async function cancel(ctx: Ctx, id = "a1") {
  const row = (ctx.db.all("salaryAdvance") as Array<Record<string, unknown>>).find((a) => a.id === id)!;
  await ctx.run((tx) =>
    cancelSalaryAdvance(tx, {
      companyId: C,
      advance: { id, accountId: "cash", remainingBalance: row.remainingBalance as number },
    }),
  );
}

async function balance(ctx: Ctx, where: Record<string, unknown>, side: "debit" | "credit" = "debit") {
  const account = ctx.db.all("ledgerAccount").find((a) => Object.entries(where).every(([k, v]) => a[k] === v));
  if (!account) return 0;
  const t = (await getLedgerTotals(ctx.db.direct, C)).get(account.id as string);
  if (!t) return 0;
  return r2(side === "debit" ? t.debit - t.credit : t.credit - t.debit);
}

const cashBalance = (ctx: Ctx) => (ctx.db.all("account").find((a) => a.id === "cash")?.balance as number) ?? 0;
const kinds = (counts: Record<string, number | undefined>) => ({
  advance: counts.SALARY_ADVANCE ?? 0,
  cancelled: counts.SALARY_ADVANCE_CANCEL ?? 0,
});

describe("a salary advance paid out then cancelled, with no Books Start Date", () => {
  it("PLANTED: both legs are waiting, and the catch-up posts both", async () => {
    const ctx = await setup();
    await payOut(ctx);
    await cancel(ctx);
    expect(cashBalance(ctx), "out 400 and back 400").toBe(3000);
    expect(ctx.db.all("journalEntry"), "two cash movements, and not one document between them").toHaveLength(0);
    expect((ctx.db.all("salaryAdvance")[0] as Record<string, unknown>).isDeleted, "cancelling soft-deletes it").toBe(true);

    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });

    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(kinds(preview.counts), "the disbursement is NOT lost with the deleted row").toEqual({ advance: 1, cancelled: 1 });

    const out = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(out.failed).toEqual([]);
    expect(kinds(out.counts)).toEqual({ advance: 1, cancelled: 1 });

    // Out and back: Salary Advances nets to nothing, and so does the Cash & Bank side.
    expect(await balance(ctx, { systemKey: "SALARY_ADVANCES" })).toBe(0);
    expect(await balance(ctx, { cashAndBankAccountId: "cash" })).toBe(0);

    // AND EACH LEG'S OWN FIGURE, because a net of zero hides an error made identically on both
    // (the review of 18 November). 400 out, 400 back, named per entry.
    const legs = ctx.db
      .all("journalEntry")
      .filter((e) => String(e.sourceType).startsWith("SALARY_ADVANCE"))
      .map((e) => ({
        kind: e.sourceType as string,
        debit: r2(
          ctx.db
            .all("journalLine")
            .filter((l) => l.journalEntryId === e.id)
            .reduce((n, l) => n + (l.debit as number), 0),
        ),
      }))
      .sort((a, b) => a.kind.localeCompare(b.kind));
    expect(legs).toEqual([
      { kind: "SALARY_ADVANCE", debit: 400 },
      { kind: "SALARY_ADVANCE_CANCEL", debit: 400 },
    ]);

    const again = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(again.total, "idempotent").toBe(0);
  });

  it("PLANTED: a live advance still posts only its disbursement", async () => {
    const ctx = await setup();
    await payOut(ctx);
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const out = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(kinds(out.counts)).toEqual({ advance: 1, cancelled: 0 });
    expect(await balance(ctx, { systemKey: "SALARY_ADVANCES" }), "the asset is on the books").toBe(400);
    expect(cashBalance(ctx)).toBe(2600);
  });

  it("PLANTED: the catch-up WRITES the payment out first, by sorting on date - not by the order listed", async () => {
    const ctx = await setup();
    await payOut(ctx);
    await cancel(ctx);
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    /*
     * The review caught the first version of this case being a tautology: it sorted the entries by
     * their own `date` and asserted that order, which holds however they were posted. This version
     * sorts by `createdAt` - the order they were WRITTEN - which is a real question.
     *
     * AND WHOSE GUARANTEE IT IS, measured rather than assumed. I planted the provider pushing the
     * two legs in reverse and NOTHING reddened: `findPending` sorts every candidate by date before
     * posting (books-catch-up.service.ts:174), so this provider cannot get the order wrong however
     * it lists them. So this case guards the CATCH-UP's ordering, not the provider's - and planting
     * that sort does redden it, which is the only honest reason to keep the case.
     */
    const written = ctx.db
      .all("journalEntry")
      .filter((e) => String(e.sourceType).startsWith("SALARY_ADVANCE"))
      .sort((a, b) => (a.createdAt as Date).getTime() - (b.createdAt as Date).getTime())
      .map((e) => e.sourceType);
    expect(written).toEqual(["SALARY_ADVANCE", "SALARY_ADVANCE_CANCEL"]);
  });

  it("PLANTED: a cancellation after the start whose payment out is before it is posted, and SAID", async () => {
    const ctx = await setup();
    await payOut(ctx);
    // Move the payment out to before the start; the cancellation stays after it.
    await ctx.db.direct.accountTransaction.updateMany({
      where: { referenceId: "a1", type: "DEBIT" },
      data: { createdAt: day("2026-09-20") },
    });
    await cancel(ctx);
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });

    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(kinds(preview.counts), "only the cancellation is on this side of the line").toEqual({ advance: 0, cancelled: 1 });
    /*
     * Salary Advances is then credited with nothing debited, because the payment out belongs to the
     * Opening Balances. The end state is right once those are confirmed and wrong until then - and
     * the pm provider warns by name on exactly this shape, so this one does too. It used to be
     * silent, because the provider dropped the port's `warn` altogether.
     */
    expect(preview.warnings.join(" ")).toMatch(/was cancelled on 2026-10-\d\d, after the start/);
    expect(preview.warnings.join(" ")).toMatch(/belongs to the Opening Balances/);
  });

  it("PLANTED: recovered through payroll and then cancelled - the payment out still posts, and is SAID", async () => {
    const ctx = await setup();
    await payOut(ctx);
    /*
     * `deleteAdvance` guards only `isDeleted`, so an advance already REPAID can be cancelled - and
     * then min(remainingBalance 0, disbursed) = 0, so nothing comes back and no CREDIT is written.
     * The review found that the payment out then posts with no recovery against it, and the Opening
     * Balances show the difference as an unnamed negative line.
     *
     * The payment out still posts: the cash left and owes a document, and suppressing it to keep a
     * screen tidy is hiding. What it must not be is silent.
     */
    await ctx.db.direct.salaryAdvance.updateMany({ where: { id: "a1" }, data: { remainingBalance: 0, status: "REPAID" } });
    // The route now refuses this (an advance taken back by payroll is not cancellable), so the shape is written as rows
    // already holding it would carry it: what a cancellation of a REPAID advance used to leave, and nothing else.
    await expect(cancel(ctx)).rejects.toThrow(/repaid through payroll and cannot be cancelled/);
    await ctx.db.direct.salaryAdvance.updateMany({ where: { id: "a1" }, data: { isDeleted: true, status: "CANCELLED" } });
    expect(ctx.db.all("accountTransaction").filter((t) => t.type === "CREDIT"), "nothing came back").toHaveLength(0);
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });

    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(kinds(preview.counts)).toEqual({ advance: 1, cancelled: 0 });
    expect(preview.warnings.join(" ")).toMatch(/cancelled with nothing to return/);
    expect(preview.warnings.join(" ")).toMatch(/already been recovered through payroll/);
    expect(preview.warnings.join(" "), "and it names where the difference will show").toMatch(/Opening Balances/);
  });

  it("PLANTED: a cash movement whose advance record is gone is named, not skipped", async () => {
    const ctx = await setup();
    // Not reachable through any route today - nothing hard-deletes an advance outside the purge
    // script - but a cash movement with no record is real money with nothing to describe it, and
    // the one thing it must not be is silent.
    ctx.db.seed("accountTransaction", {
      companyId: C,
      accountId: "cash",
      amount: 250,
      type: "DEBIT",
      balanceAfter: 2750,
      referenceType: "SALARY_ADVANCE",
      referenceId: "vanished",
      createdAt: day("2026-10-08"),
    });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(kinds(preview.counts)).toEqual({ advance: 0, cancelled: 0 });
    expect(preview.warnings.join(" ")).toMatch(/has no advance record \(vanished\)/);
  });

  it("a legacy advance that never moved cash is listed by neither kind", async () => {
    const ctx = await setup();
    // Recorded before the system wrote AccountTransactions for advances: no movement, nothing owed.
    ctx.db.seed("salaryAdvance", {
      id: "old",
      companyId: C,
      employeeId: "e1",
      accountId: "cash",
      amount: 250,
      remainingBalance: 250,
      requestDate: day("2026-10-02"),
      repaymentType: "LUMP_SUM",
      status: "PAID",
      isDeleted: false,
    });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(kinds(preview.counts)).toEqual({ advance: 0, cancelled: 0 });
  });
});
