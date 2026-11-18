import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { ensureChartOfAccounts, getLedgerTotals } from "@/services/books/books.service";
import { previewBooksCatchUp, runBooksCatchUp } from "@/services/books/books-catch-up.service";
import { postDepositSettlement } from "@/services/financial/rent-postings.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

/**
 * THE MOVE-OUT SETTLEMENT REACHES THE BOOKS - the fourth of the five paths.
 *
 * The owner, 18 November 2026, 03:10: "Five paths declare a catch-up kind or refuse."
 *
 * Damages kept from a Security Deposit go to the Owner of the Unit; cleaning and anything else are
 * the Company's. With no Books Start Date none of it posted, and there was no kind - so an Owner was
 * credited on their ledger with nothing behind it in the books, and income was recognised nowhere.
 *
 * AND THE SAME CORRECTION THE REFUND NEEDED. The entry was dated `new Date()`, while
 * `opening-balances.service.ts` decides whether these deductions are pre-start by reading
 * `terminatedAt ?? moveOutDate` - the date the user types. The books and the Opening Balances
 * therefore disagreed about which side of the line a move-out fell on. The entry takes the typed
 * date now, and only the entry: the "from security deposit" Payments keep their own date, because
 * moving those would move where the allocation puts them, which is figures and not dates.
 */
registerBooksModulePorts();

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const r2 = (n: number) => Math.round(n * 100) / 100;

async function setup() {
  /*
   * WITH THE SCHEMA ON. Without it the fake ignores `select`/`include`, so `lease.unit?.buildingId`
   * was `undefined` in every case here and every line posted with `buildingId: null` - a dropped
   * dimension would have been invisible to this entire file (the review of 18 November 2026).
   */
  const db = new FakePrisma({ schema: true });
  db.defaults.lease = { isDeleted: false };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.seed("company", { id: C, currency: "USD", timezone: "Africa/Mogadishu" });
  db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 2000, isDeleted: false, isActive: true });
  db.seed("unit", { id: "u1", companyId: C, buildingId: "b1", isDeleted: false });
  db.seed("unit", { id: "u2", companyId: C, buildingId: "b1", isDeleted: false });
  // u1 belongs to Owner o1; u2 is the Company's own.
  db.seed("ownership", { companyId: C, unitId: "u1", ownerId: "o1", isDeleted: false, isActive: true, startDate: day("2025-01-01") });
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

/** A Lease moved out of, with its deductions recorded as the termination route records them. */
function movedOut(
  ctx: Ctx,
  over: { id: string; unitId: string; damages?: number; cleaning?: number; other?: number; moveOutDate: Date; terminatedAt?: Date | null },
) {
  ctx.db.seed("lease", {
    id: over.id,
    companyId: C,
    unitId: over.unitId,
    securityDeposit: 1000,
    status: "TERMINATED",
    moveOutDate: over.moveOutDate,
    terminatedAt: over.terminatedAt ?? null,
    depositDeductionDamages: over.damages ?? 0,
    depositDeductionCleaning: over.cleaning ?? 0,
    depositDeductionOther: over.other ?? 0,
    isDeleted: false,
  });
}

/** What the live path posts, through the one function the termination route reaches. */
const settle = (ctx: Ctx, over: { leaseId: string; unitId: string; damages: number; retained: number; settledAt?: Date }) =>
  ctx.run((tx) =>
    postDepositSettlement(tx, {
      companyId: C,
      leaseId: over.leaseId,
      unitId: over.unitId,
      buildingId: "b1",
      damages: over.damages,
      retainedByCompany: over.retained,
      date: over.settledAt,
    }),
  );

async function balance(ctx: Ctx, where: Record<string, unknown>, side: "debit" | "credit" = "debit") {
  const account = ctx.db.all("ledgerAccount").find((a) => Object.entries(where).every(([k, v]) => a[k] === v));
  if (!account) return 0;
  const t = (await getLedgerTotals(ctx.db.direct, C)).get(account.id as string);
  if (!t) return 0;
  return r2(side === "debit" ? t.debit - t.credit : t.credit - t.debit);
}

const entriesOf = (ctx: Ctx, type: string) => ctx.db.all("journalEntry").filter((e) => e.sourceType === type);

describe("move-out deductions and the Books Start Date", () => {
  it("PLANTED: with no Books Start Date nothing posts, and the catch-up brings the deductions back", async () => {
    const ctx = await setup();
    movedOut(ctx, { id: "L1", unitId: "u1", damages: 300, cleaning: 100, other: 50, moveOutDate: day("2026-10-20") });
    await settle(ctx, { leaseId: "L1", unitId: "u1", damages: 300, retained: 150 });
    expect(ctx.db.all("journalEntry"), "the books were off, so no entry was written").toHaveLength(0);

    /*
     * The DAMAGE_DEDUCTION row is NOT seeded here: `settle()` above wrote it through the live path,
     * which is the thing the comment in the adapter claims ("the only record of WHO"). The first
     * version seeded one as well, and the seeded row carried the assertion - so removing the live
     * write entirely still passed. Now nothing but the live path provides it.
     */
    expect(
      ctx.db.all("ownerLedgerTransaction").filter((r) => r.type === "DAMAGE_DEDUCTION" && r.referenceId === "L1"),
      "the live path recorded who the damages went to, with no books at all",
    ).toHaveLength(1);
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });

    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.DEPOSIT_SETTLEMENT, "the deductions are waiting").toBe(1);

    const out = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(out.failed).toEqual([]);
    expect(out.counts.DEPOSIT_SETTLEMENT).toBe(1);

    // 450 comes off the deposit held: 300 owed to the Owner, 150 the Company's income.
    expect(await balance(ctx, { systemKey: "SECURITY_DEPOSITS_HELD" }, "credit")).toBe(-450);
    expect(await balance(ctx, { systemKey: "OWNER_FUNDS_PAYABLE" }, "credit")).toBe(300);
    expect(await balance(ctx, { systemKey: "OTHER_INCOME" }, "credit")).toBe(150);

    /*
     * AND THE LINES THEMSELVES, by Owner and by dimension. A whole-account total cannot tell the
     * right Owner from the wrong one when the fixture has a single Owner, which is what the review
     * found: a plant crediting another ownerId left OWNER_FUNDS_PAYABLE at 300 and the suite green.
     */
    const [entry] = entriesOf(ctx, "DEPOSIT_SETTLEMENT");
    const lines = ctx.db
      .all("journalLine")
      .filter((l) => l.journalEntryId === entry.id)
      .map((l) => ({
        key: (ctx.db.all("ledgerAccount").find((a) => a.id === l.ledgerAccountId)?.systemKey as string) ?? null,
        debit: l.debit,
        credit: l.credit,
        ownerId: l.ownerId ?? null,
        unitId: l.unitId ?? null,
        buildingId: l.buildingId ?? null,
      }))
      .sort((a, b) => String(a.key).localeCompare(String(b.key)));
    expect(lines).toEqual([
      { key: "OTHER_INCOME", debit: 0, credit: 150, ownerId: null, unitId: "u1", buildingId: "b1" },
      { key: "OWNER_FUNDS_PAYABLE", debit: 0, credit: 300, ownerId: "o1", unitId: "u1", buildingId: "b1" },
      { key: "SECURITY_DEPOSITS_HELD", debit: 450, credit: 0, ownerId: null, unitId: "u1", buildingId: "b1" },
    ]);

    const again = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(again.total, "idempotent").toBe(0);
  });

  it("the posting function honours the date it is given (it always did; the wiring is case 8)", async () => {
    const ctx = await setup();
    movedOut(ctx, { id: "L2", unitId: "u2", cleaning: 200, moveOutDate: day("2026-10-14") });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    await settle(ctx, { leaseId: "L2", unitId: "u2", damages: 0, retained: 200, settledAt: day("2026-10-14") });
    const [entry] = entriesOf(ctx, "DEPOSIT_SETTLEMENT");
    expect(entry, "it posted").toBeTruthy();
    expect((entry.date as Date).toISOString().slice(0, 10), "the typed move-out date").toBe("2026-10-14");
  });

  it("PLANTED: with no Owner on the Unit the damages are the Company's, and the absence says so", async () => {
    const ctx = await setup();
    // u2 has no Ownership, so the live path writes no DAMAGE_DEDUCTION row - and the catch-up reads
    // that absence as "the Company kept them", which is what the plan takes null for.
    movedOut(ctx, { id: "L3", unitId: "u2", damages: 400, moveOutDate: day("2026-10-18") });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const out = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(out.counts.DEPOSIT_SETTLEMENT).toBe(1);
    expect(await balance(ctx, { systemKey: "OWNER_FUNDS_PAYABLE" }, "credit"), "no Owner, no liability").toBe(0);
    expect(await balance(ctx, { systemKey: "OTHER_INCOME" }, "credit")).toBe(400);
  });

  it("PLANTED: deductions dated before the start are the Opening Balances' business, not the catch-up's", async () => {
    const ctx = await setup();
    movedOut(ctx, { id: "L4", unitId: "u2", cleaning: 250, moveOutDate: day("2026-09-10") });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.DEPOSIT_SETTLEMENT ?? 0, "before the start: the Opening Balances carry it").toBe(0);
  });

  it("PLANTED: a termination date overrides the move-out date, as the Opening Balances read it", async () => {
    const ctx = await setup();
    // `terminatedAt ?? moveOutDate` is the Opening Balances' own order of preference.
    movedOut(ctx, { id: "L5", unitId: "u2", cleaning: 100, moveOutDate: day("2026-09-10"), terminatedAt: day("2026-10-15") });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const out = await runBooksCatchUp(C, { db: ctx.db.direct, run: ctx.run });
    expect(out.counts.DEPOSIT_SETTLEMENT, "the termination date is after the start, so it posts").toBe(1);
    const [entry] = entriesOf(ctx, "DEPOSIT_SETTLEMENT");
    expect((entry.date as Date).toISOString().slice(0, 10)).toBe("2026-10-15");
  });

  it("deductions with no date at all cannot be dated, so they are named rather than guessed", async () => {
    const ctx = await setup();
    ctx.db.seed("lease", {
      id: "L6",
      companyId: C,
      unitId: "u2",
      securityDeposit: 500,
      status: "TERMINATED",
      moveOutDate: null,
      terminatedAt: null,
      depositDeductionCleaning: 75,
      depositDeductionDamages: 0,
      depositDeductionOther: 0,
      isDeleted: false,
    });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.DEPOSIT_SETTLEMENT ?? 0).toBe(0);
    expect(preview.warnings.join(" ")).toMatch(/no move-out or termination date/);
  });

  it("PLANTED: the LIVE path dates the entry by the typed date, through the function the route calls", async () => {
    const ctx = await setup();
    movedOut(ctx, { id: "L8", unitId: "u2", cleaning: 180, moveOutDate: day("2026-10-16") });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    /*
     * Through `applyDepositSettlement`, not `postDepositSettlement`: the `settledAt ?? now` lives
     * there, and my first version of this file called the inner function directly - so a plant
     * restoring `date: now` left every case green. The caller is what the termination route reaches.
     */
    const { applyDepositSettlement } = await import("@/services/financial/deposit-settlement.service");
    await ctx.run((tx) =>
      applyDepositSettlement(tx, {
        companyId: C,
        leaseId: "L8",
        unitId: "u2",
        buildingId: "b1",
        plan: {
          held: 1000,
          unpaidRentToOwner: 0,
          damagesToOwner: 0,
          retainedByCompany: 180,
          refundToTenant: 820,
          rentApplications: [],
        },
        settledAt: day("2026-10-16"),
      }),
    );
    const [entry] = entriesOf(ctx, "DEPOSIT_SETTLEMENT");
    expect(entry, "it posted").toBeTruthy();
    expect((entry.date as Date).toISOString().slice(0, 10), "the typed move-out date, not today").toBe("2026-10-16");
  });

  it("PLANTED: a tenant who has NOT moved out is not settled, whatever the fields say", async () => {
    const ctx = await setup();
    /*
     * The review's sharpest structural finding: the first version of this candidate asked only for
     * "a Lease with a deduction above zero", and both the deduction fields and `moveOutDate` are
     * writable through the ordinary Lease edit on an ACTIVE Lease. So a tenant still living there,
     * with a figure typed into a box, was listed and posted - a settlement that never happened.
     * The Lease having ENDED is the event; a number in a field is not.
     */
    ctx.db.seed("lease", {
      id: "L9",
      companyId: C,
      unitId: "u1",
      securityDeposit: 1000,
      status: "ACTIVE",
      moveOutDate: day("2026-10-20"),
      terminatedAt: null,
      depositDeductionDamages: 300,
      depositDeductionCleaning: 100,
      depositDeductionOther: 0,
      isDeleted: false,
    });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.DEPOSIT_SETTLEMENT ?? 0, "nobody has moved out, so nothing is settled").toBe(0);
  });

  it("a Lease with no deductions is listed by nothing", async () => {
    const ctx = await setup();
    movedOut(ctx, { id: "L7", unitId: "u2", moveOutDate: day("2026-10-20") });
    await ctx.db.direct.booksSettings.updateMany({ where: { companyId: C }, data: { booksStartDate: day("2026-10-01") } });
    const preview = await previewBooksCatchUp(ctx.db.direct, C);
    expect(preview.counts.DEPOSIT_SETTLEMENT ?? 0).toBe(0);
  });
});
