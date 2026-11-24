import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { ensureChartOfAccounts, getLedgerTotals } from "@/services/books/books.service";
import { previewBooksCatchUp, runBooksCatchUp } from "@/services/books/books-catch-up.service";
import { recoverSalaryAdvances } from "@/services/hrm/payroll-money.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

/**
 * AN ADVANCE RECOVERED THROUGH PAYROLL - the fifth and last of the five paths, and the one whose
 * answer changed when I measured it again.
 *
 * The owner, 18 November 2026, 03:10: "Five paths declare a catch-up kind or refuse."
 *
 * I first wrote that this one had to REFUSE, because nothing durable records the recovery. Half of
 * that was wrong, and the half that was right is what shaped the fix:
 *
 *   - the AMOUNT survived: `remainingBalance` is written at creation and then only ever to 0, so a
 *     LUMP_SUM advance's recovered figure was its own `amount`;
 *   - the DATE did not. A payroll line going PROCESSED stores no date at all - `paidAt` belongs to
 *     the later PAID step - so the day of the recovery was kept nowhere;
 *   - the ATTRIBUTION did not. One line recovers every outstanding advance for the employee at once.
 *
 * So the recovery writes itself down, rather than the payroll being refused: a company with no
 * System Start Date is every company in its first week, and refusing to process payroll because a
 * staff member has an advance would meet a real person on day three.
 *
 * And the rows written before those fields existed are NAMED, not inferred. Their amount could be
 * guessed; their day could not, and a figure posted on a guessed day is worse than one nobody posted.
 */
registerBooksModulePorts();

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const r2 = (n: number) => Math.round(n * 100) / 100;

async function setup() {
  const db = new FakePrisma({ schema: true });
  db.seed("company", { id: C, currency: "USD", timezone: "Africa/Mogadishu" });
  db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 5000, isDeleted: false, isActive: true });
  db.seed("employee", { id: "e1", companyId: C, fullName: "Staff Invented", isDeleted: false });
  db.seed("employee", { id: "e2", companyId: C, fullName: "Other Invented", isDeleted: false });
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

function advance(ctx: Ctx, id: string, amount: number, employeeId = "e1") {
  ctx.db.seed("salaryAdvance", {
    id,
    companyId: C,
    employeeId,
    accountId: "cash",
    amount,
    remainingBalance: amount,
    requestDate: day("2026-10-02"),
    repaymentType: "LUMP_SUM",
    status: "PAID",
    isDeleted: false,
  });
}

/**
 * Processing a payroll line recovers the staff member's outstanding advances.
 *
 * `date` is for the cases that need a fixed day; THE ROUTES PASS NONE, so a case that passes one is
 * not the production path. The first version of this file called that "as the route does" in every
 * case, which was false - caught by the review, and the case below with no date is the fix.
 */
const recover = (ctx: Ctx, payrollLineId: string, employeeId = "e1", date?: Date) =>
  ctx.run((tx) => recoverSalaryAdvances(tx, { companyId: C, employeeId, payrollLineId, date }));

async function balance(ctx: Ctx, where: Record<string, unknown>, side: "debit" | "credit" = "debit") {
  const account = ctx.db.all("ledgerAccount").find((a) => Object.entries(where).every(([k, v]) => a[k] === v));
  if (!account) return 0;
  const t = (await getLedgerTotals(ctx.db.direct, C)).get(account.id as string);
  if (!t) return 0;
  return r2(side === "debit" ? t.debit - t.credit : t.credit - t.debit);
}

const rows = (ctx: Ctx) => ctx.db.all("salaryAdvance") as Array<Record<string, unknown>>;
const entriesOf = (ctx: Ctx, type: string) => ctx.db.all("journalEntry").filter((e) => e.sourceType === type);

describe("a salary advance recovered through payroll, with no Books Start Date", () => {
  it("PLANTED: the recovery writes down its day, its figure and the line that did it", async () => {
    const ctx = await setup();
    advance(ctx, "a1", 400);
    const recoveredOn = day("2026-10-25");
    const amount = await recover(ctx, "line-1", "e1", recoveredOn);
    expect(amount, "the figure the live path returned").toBe(400);
    const [row] = rows(ctx);
    expect(
      { at: (row.recoveredAt as Date)?.toISOString().slice(0, 10), amount: row.recoveredAmount, line: row.recoveredByPayrollLineId },
      "before this, a recovery left no trace of when or by which line",
    ).toEqual({ at: "2026-10-25", amount: 400, line: "line-1" });
    expect(row.remainingBalance).toBe(0);
    expect(row.status).toBe("REPAID");
  });

  it("PLANTED: with the books off nothing posts, and the catch-up brings the recovery back", async () => {
    const ctx = await setup();
    advance(ctx, "a1", 400);
    await recover(ctx, "line-1", "e1", day("2026-10-25"));
    expect(ctx.db.all("journalEntry"), "the books were off").toHaveLength(0);

    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.ADVANCE_RECOVERY, "the recovery is waiting").toBe(1);

    const out = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(out.failed).toEqual([]);
    expect(out.counts.ADVANCE_RECOVERY).toBe(1);
    // The advance becomes part of the salary cost: Salaries up, Salary Advances down.
    expect(await balance(ctx, { systemKey: "SALARIES" })).toBe(400);
    expect(await balance(ctx, { systemKey: "SALARY_ADVANCES" })).toBe(-400);
    const [entry] = entriesOf(ctx, "ADVANCE_RECOVERY");
    // The INSTANT the row recorded, not the day: the entry used to take a second reading of the wall
    // clock after N round trips, which differed from the row by a millisecond locally and can land on
    // another day on a slow connection.
    expect((entry.date as Date).getTime(), "the instant the recovery recorded").toBe(
      (rows(ctx)[0].recoveredAt as Date).getTime(),
    );
    expect((entry.date as Date).toISOString().slice(0, 10)).toBe("2026-10-25");

    const again = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(again.total, "idempotent").toBe(0);
  });

  it("PLANTED: two advances recovered by one line are ONE entry, for the total", async () => {
    const ctx = await setup();
    advance(ctx, "a1", 400);
    advance(ctx, "a2", 250);
    await recover(ctx, "line-1", "e1", day("2026-10-25"));
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const out = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    // One payroll line, one journal source, one entry - and the figure is the sum of what each
    // advance recorded, not an inference from either.
    // The COUNT alone does not prove it: without grouping both candidates carry the same source,
    // the second gets EXISTS from postJournalEntry, and the count is 1 either way. The entries are
    // what the name claims (the review of this change).
    expect(entriesOf(ctx, "ADVANCE_RECOVERY"), "one line, one source, one entry").toHaveLength(1);
    expect(out.counts.ADVANCE_RECOVERY).toBe(1);
    expect(await balance(ctx, { systemKey: "SALARIES" })).toBe(650);
  });

  it("PLANTED: two lines recovering different staff are two entries, each with its own figure", async () => {
    const ctx = await setup();
    advance(ctx, "a1", 400, "e1");
    advance(ctx, "a2", 100, "e2");
    await recover(ctx, "line-1", "e1", day("2026-10-20"));
    await recover(ctx, "line-2", "e2", day("2026-10-21"));
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const out = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(out.counts.ADVANCE_RECOVERY, "one per line, which is the attribution that used to be lost").toBe(2);
    const dated = entriesOf(ctx, "ADVANCE_RECOVERY")
      .map((e) => (e.date as Date).toISOString().slice(0, 10))
      .sort();
    expect(dated).toEqual(["2026-10-20", "2026-10-21"]);
    expect(await balance(ctx, { systemKey: "SALARIES" })).toBe(500);
  });

  it("PLANTED: a recovery from before the fields existed is named, not guessed", async () => {
    const ctx = await setup();
    // A row as it was written before this change: REPAID, balance zeroed, and no record of the day.
    ctx.db.seed("salaryAdvance", {
      id: "old",
      companyId: C,
      employeeId: "e1",
      accountId: "cash",
      amount: 300,
      remainingBalance: 0,
      requestDate: day("2026-10-02"),
      repaymentType: "LUMP_SUM",
      status: "REPAID",
      isDeleted: false,
    });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.ADVANCE_RECOVERY ?? 0, "its amount could be guessed; its day could not").toBe(0);
    expect(preview.warnings.join(" ")).toMatch(/recovered through payroll before the recovery was recorded/);
  });

  it("a recovery dated before the start is the Opening Balances' business, not the catch-up's", async () => {
    const ctx = await setup();
    advance(ctx, "a1", 400);
    await recover(ctx, "line-1", "e1", day("2026-09-20"));
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.ADVANCE_RECOVERY ?? 0).toBe(0);
  });

  it("an advance recovered and then cancelled keeps its recovery: deleting the row does not undo it", async () => {
    const ctx = await setup();
    advance(ctx, "a1", 400);
    await recover(ctx, "line-1", "e1", day("2026-10-25"));
    // `cancelSalaryAdvance` soft-deletes an already-recovered advance and returns nothing, because
    // min(remainingBalance 0, disbursed) is 0. The recovery still happened.
    await ctx.db.direct.salaryAdvance.updateMany({ where: { id: "a1" }, data: { isDeleted: true, status: "CANCELLED" } });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.ADVANCE_RECOVERY, "three paths of this run have needed that sentence").toBe(1);
  });

  it("PLANTED: the PRODUCTION path - no date passed, as both payroll routes call it", async () => {
    const ctx = await setup();
    advance(ctx, "a1", 400);
    const before = Date.now();
    await recover(ctx, "line-1");
    const after = Date.now();
    const [row] = rows(ctx);
    const at = (row.recoveredAt as Date).getTime();
    expect(at >= before && at <= after, "recorded at the moment it happened").toBe(true);
    await ctx.db.direct.booksSettings.updateMany({
      where: { companyId: C },
      data: { booksStartDate: day("2026-10-01") },
    });
    const out = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(out.counts.ADVANCE_RECOVERY).toBe(1);
    const [entry] = entriesOf(ctx, "ADVANCE_RECOVERY");
    expect((entry.date as Date).getTime(), "the entry takes the instant the row recorded").toBe(at);
  });

  it("PLANTED: a recovery dated before an existing start date is REFUSED, and nothing is written", async () => {
    const ctx = await setup();
    advance(ctx, "a1", 400);
    await ctx.db.direct.booksSettings.updateMany({
      where: { companyId: C },
      data: { booksStartDate: day("2026-10-01") },
    });
    /*
     * The fault path 4's review refused to land, in this path: the post is not `strict` and its
     * result is discarded, so a recovery before the start was SKIPPED in silence while the advance
     * was zeroed and marked REPAID - and the catch-up could not take it either, filtering on the
     * same date. Reachable because a start date may be set one day ahead.
     */
    await expect(recover(ctx, "line-1", "e1", day("2026-09-20"))).rejects.toThrow(/before the Books Start Date/);
    const [row] = rows(ctx);
    expect({ balance: row.remainingBalance, status: row.status }, "the advance was not zeroed").toEqual({
      balance: 400,
      status: "PAID",
    });
    expect(ctx.db.all("journalEntry")).toHaveLength(0);
  });

  it("PLANTED: and that refusal names an action that exists", async () => {
    const ctx = await setup();
    advance(ctx, "a1", 400);
    await ctx.db.direct.booksSettings.updateMany({
      where: { companyId: C },
      data: { booksStartDate: day("2026-10-01") },
    });
    const err = await recover(ctx, "line-1", "e1", day("2026-09-20")).catch((e: unknown) => e as Error);
    expect(err.message).toMatch(/Move the System Start Date to today or earlier/);
    expect(err.message).toMatch(/process the payroll again/);
  });

  it("a company with NO start date still runs its payroll - the assertion is a no-op there", async () => {
    const ctx = await setup();
    advance(ctx, "a1", 400);
    // The case the whole path exists to protect: his caution that a company with no System Start
    // Date is every company in its first week. `strict` would have refused exactly these companies.
    const amount = await recover(ctx, "line-1", "e1", day("2026-09-20"));
    expect(amount).toBe(400);
    expect(rows(ctx)[0].status).toBe("REPAID");
  });

  it("PLANTED: the catch-up and the live path compute the SAME cents", async () => {
    const ctx = await setup();
    /*
     * The advance schema is `z.coerce.number().positive()` with no two-decimal constraint, so three
     * decimals reach the database through the route. The live path rounds ONCE on the total; the
     * first version of the candidate rounded pairwise inside the accumulation, which is a different
     * function: 10.005 + 10.005 is 20.01 live and was 20.02 caught up. A wrong number, and the
     * failure ADR-010 predicts for a Float money field.
     */
    advance(ctx, "a1", 10.005);
    advance(ctx, "a2", 10.005);
    const live = await recover(ctx, "line-1", "e1", day("2026-10-25"));
    expect(live, "what the live path would have posted").toBe(20.01);
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(await balance(ctx, { systemKey: "SALARIES" }), "and the catch-up posts the same").toBe(20.01);
  });

  it("PLANTED: a legacy recovery whose advance was then CANCELLED is named too", async () => {
    const ctx = await setup();
    /*
     * Cancelling overwrites the status, so a legacy recovered-then-cancelled advance is CANCELLED
     * and not REPAID - and the first version of the count asked only for REPAID, so this row was
     * named by neither warning. `cancelSalaryAdvance` writes only `isDeleted` and `status`, so a
     * cancelled-but-never-recovered advance keeps a positive balance: a nil balance identifies this
     * row and nothing else.
     */
    ctx.db.seed("salaryAdvance", {
      id: "old-cancelled",
      companyId: C,
      employeeId: "e1",
      accountId: "cash",
      amount: 300,
      remainingBalance: 0,
      requestDate: day("2026-10-02"),
      repaymentType: "LUMP_SUM",
      status: "CANCELLED",
      isDeleted: true,
    });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.ADVANCE_RECOVERY ?? 0).toBe(0);
    expect(preview.warnings.join(" ")).toMatch(/before the recovery was recorded against them/);
  });

  it("PLANTED: once the recovery IS recorded, the old warning about it goes quiet", async () => {
    const ctx = await setup();
    advance(ctx, "a1", 400);
    /*
     * PAID OUT through the live path, because the warning under test needs a DEBIT cash movement and
     * no CREDIT. My first version of this case only seeded the row, so the condition was unreachable
     * whatever the code said and the plant left it green - a case that could not fail.
     */
    const { disburseSalaryAdvance } = await import("@/services/hrm/payroll-money.service");
    await ctx.run((tx) =>
      disburseSalaryAdvance(tx, { companyId: C, advance: { id: "a1", accountId: "cash", amount: 400 }, staffName: "Staff Invented" }),
    );
    await recover(ctx, "line-1", "e1", day("2026-10-25"));
    /*
     * The warning for a recovered-then-cancelled advance said "the recovery has no Journal Entry
     * yet" - written when the recovery had no kind. The fifth path gave it one, and the warning kept
     * firing in the same run output that posts the entry. It is silent now when the recovery was
     * recorded, which is the whole of that fix and was asserted by nothing.
     */
    await ctx.db.direct.salaryAdvance.updateMany({ where: { id: "a1" }, data: { isDeleted: true, status: "CANCELLED" } });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.ADVANCE_RECOVERY, "the recovery posts").toBe(1);
    expect(
      preview.warnings.filter((w) => w.includes("the recovery is not")),
      "and nobody is told to expect a difference this change removes",
    ).toEqual([]);
  });

  it("nothing recovered means nothing listed and nothing said", async () => {
    const ctx = await setup();
    advance(ctx, "a1", 400);
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.ADVANCE_RECOVERY ?? 0).toBe(0);
    expect(preview.warnings.filter((w) => w.includes("recovered through payroll"))).toEqual([]);
  });
});
