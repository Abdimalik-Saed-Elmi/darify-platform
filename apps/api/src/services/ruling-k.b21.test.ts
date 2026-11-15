import { beforeEach, describe, expect, it, vi } from "vitest";

// Every call passes its own client, so the global one is never used.
vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import type { Prisma } from "@prisma/client";
import { postOwnerRentCollection } from "@/services/owner-ledger.service";
import { withCashAndBankTransaction, postCashAndBank } from "@/services/financial/cash-and-bank-posting.service";
import { planPaymentEntries } from "@/services/financial/cash-and-bank-rules";
import { ensureChartOfAccounts, getLedgerTotals } from "@/services/books/books.service";
import { recordPaymentInBooks, syncInvoiceBooks } from "@/services/financial/rent-postings.service";
import { emptyCharges } from "@/services/financial/charges";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

registerBooksModulePorts();

/**
 * RULING K (the owner, 15 November 2026): "rent is genuinely owed, so allow it; **the Service Fee
 * is not owed before the role, so refuse it**."
 *
 * This file holds the second half — the money half. The first half (a running lease on a unit the
 * company manages today lifts the invoice refusal) is held in `rent-invoice-unit.b20.test.ts`
 * beside ruling J's own cases, because it is the same guard.
 *
 * The world: Dayax has a Property Management period from 1 October 2026 and flat 7 holds a role
 * from that day, open. The lease began on 1 July 2026 — three months BEFORE the role, which is the
 * normal shape when a building is ticked in mid-letting. The mandate says 10%. Flat 1 is in the
 * same building and never held a role. Every name and number is invented.
 */

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);

function world() {
  const db = new FakePrisma();
  // The schema default the real database writes. Without it the service's own "already posted"
  // read (which filters isDeleted: false) finds nothing and posts a second time — which is how
  // this world first lied to me.
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.seed("company", { id: C, name: "Invented Homes", currency: "USD", timezone: "Africa/Mogadishu" });
  db.seed("building", { id: "dayax", companyId: C, name: "Dayax", isDeleted: false });
  db.seed("unit", { id: "flat7", companyId: C, buildingId: "dayax", unitNumber: "7", isDeleted: false });
  db.seed("unit", { id: "flat1", companyId: C, buildingId: "dayax", unitNumber: "1", isDeleted: false });
  db.seed("pmBuildingAttachment", { id: "att", companyId: C, buildingId: "dayax", effectiveFrom: day("2026-10-01"), effectiveTo: null, openSlot: "OPEN" });
  db.seed("rentalUnit", { id: "role7", companyId: C, unitId: "flat7", effectiveFrom: day("2026-10-01"), effectiveTo: null });
  // The owner, the mandate it opens, and its 10% fee.
  db.seed("ownership", { id: "own7", companyId: C, unitId: "flat7", ownerId: "zahra", isActive: true, isDeleted: false, startDate: day("2024-01-01") });
  db.seed("user", { id: "zahra", name: "Zahra Maxamed" });
  db.seed("managementMandate", { id: "m7", companyId: C, unitId: "flat7", isActive: true, isDeleted: false });
  db.seed("unitFeeSettings", { id: "f7", companyId: C, unitId: "flat7", mandateId: "m7", isDeleted: false, serviceFeeType: "PERCENTAGE", serviceFeeValue: 10, additionalFees: null, createdAt: day("2026-10-01") });
  return db;
}

/** One rent period, as an Invoice carries it. */
const period = (start: string, end: string, amount = 400) => ({ start: day(start), end: day(end), amount });

const collect = (
  db: FakePrisma,
  feePeriods: ReadonlyArray<{ start: Date; end: Date; amount: number }> | null,
  reference = "pay1",
  rentAmount = 400,
) =>
  db.runner.$transaction((tx) =>
    postOwnerRentCollection(tx, {
      companyId: C,
      unitId: "flat7",
      rentAmount,
      referenceType: "PAYMENT",
      referenceId: reference,
      feePeriods,
    }),
  );

const feeRows = (db: FakePrisma) => db.all("ownerLedgerTransaction").filter((r) => r.type === "SERVICE_FEE" || r.type === "OTHER_FEE");
const rentRows = (db: FakePrisma) => db.all("ownerLedgerTransaction").filter((r) => r.type === "RENT_INCOME");

describe("ruling K: the fee follows the role, the rent follows the lease", () => {
  it("a period wholly BEFORE the role: the owner is credited the rent in full and NO fee is taken", async () => {
    const db = world();
    const out = await collect(db, [period("2026-08-01", "2026-08-31")]);

    expect(out).toEqual({ ownerId: "zahra", rent: 400, fees: 0 });
    expect(rentRows(db).map((r) => r.amount)).toEqual([400]);
    expect(feeRows(db)).toEqual([]);
  });

  it("a period wholly INSIDE the role: the fee is taken exactly as before", async () => {
    const db = world();
    const out = await collect(db, [period("2026-11-01", "2026-11-30")]);

    expect(out).toEqual({ ownerId: "zahra", rent: 400, fees: 40 });
    expect(feeRows(db).map((r) => [r.type, r.amount])).toEqual([["SERVICE_FEE", 40]]);
  });

  it("a period that STRADDLES the role's first day takes no fee — named, because it is the one real question", async () => {
    const db = world();
    // September into October: the role begins on 1 October, so eleven of these days are managed
    // and twenty are not. The same all-or-nothing test every other guard here uses says no fee.
    // Apportioning a straddling month by days would be a new rule, and it is the owner's to make.
    const out = await collect(db, [period("2026-09-15", "2026-10-15")]);

    expect(out).toEqual({ ownerId: "zahra", rent: 400, fees: 0 });
    expect(feeRows(db)).toEqual([]);
  });


  it("back rent and the current month on ONE invoice: the fee is taken on the managed months only", async () => {
    const db = world();
    // The bulk run's own shape (bulk-invoice-generate): July, August and September as back rent —
    // all before the role began on 1 October — and November as the current month. Judging the
    // invoice's SPAN (1 Jul to 30 Nov) forfeited the whole fee, including November's, which is
    // what this ruling's ledger review caught. 1600 collected, 400 of it managed: fee 10% of 400.
    const out = await collect(
      db,
      [period("2026-07-01", "2026-07-31"), period("2026-08-01", "2026-08-31"), period("2026-09-01", "2026-09-30"), period("2026-11-01", "2026-11-30")],
      "payBack",
      1600,
    );

    expect(out).toEqual({ ownerId: "zahra", rent: 1600, fees: 40 });
    expect(feeRows(db).map((r) => r.amount)).toEqual([40]);
  });

  it("a period AFTER the role ended still pays its fee: ruling K is about before the role, never after", async () => {
    const db = world();
    // The role ran 1 October to 1 November; ruling J allows the November invoice on a running
    // lease, and says the fee is owed with it — "the service was agreed when the lease began".
    db.state.collections.set("rentalUnit", [
      { id: "role7", companyId: C, unitId: "flat7", effectiveFrom: day("2026-10-01"), effectiveTo: day("2026-11-01") },
    ]);

    const out = await collect(db, [period("2026-11-01", "2026-11-30")], "payAfter");

    expect(out).toEqual({ ownerId: "zahra", rent: 400, fees: 40 });
  });

  it("a unit that never held a role keeps the old behaviour: that is ruling G's ground, not this one", async () => {
    const db = world();
    db.state.collections.set("rentalUnit", []);

    const out = await collect(db, [period("2026-08-01", "2026-08-31")], "payNoRole");

    expect(out).toEqual({ ownerId: "zahra", rent: 400, fees: 40 });
  });

  it("no period given — a hand-entered rent payment with no invoice — takes its fee as before", async () => {
    const db = world();
    // Ruling G already refuses that payment unless the unit is in Property Management on the day
    // it was paid, so anything reaching the fee by that road is inside the role already.
    const out = await collect(db, null);

    expect(out).toEqual({ ownerId: "zahra", rent: 400, fees: 40 });
  });

  it("a building with no Property Management period is untouched: the fee is taken whatever the period", async () => {
    const db = world();
    db.state.collections.set("pmBuildingAttachment", []);
    const out = await collect(db, [period("2026-08-01", "2026-08-31")]);

    expect(out).toEqual({ ownerId: "zahra", rent: 400, fees: 40 });
  });

  it("the additional fees of the mandate follow the same rule as the service fee", async () => {
    const db = world();
    db.state.collections.set("unitFeeSettings", [
      { id: "f7", companyId: C, unitId: "flat7", mandateId: "m7", isDeleted: false, serviceFeeType: "PERCENTAGE", serviceFeeValue: 10, additionalFees: [{ name: "Inspection", type: "FIXED", value: 25 }], createdAt: day("2026-10-01") },
    ]);

    const inside = await collect(db, [period("2026-11-01", "2026-11-30")], "payA");
    expect(inside).toEqual({ ownerId: "zahra", rent: 400, fees: 65 });

    const before = await collect(db, [period("2026-08-01", "2026-08-31")], "payB");
    expect(before).toEqual({ ownerId: "zahra", rent: 400, fees: 0 });
    expect(db.all("ownerLedgerTransaction").filter((r) => r.referenceId === "payB" && r.type === "OTHER_FEE")).toEqual([]);
  });

  it("what it returns is what it wrote: the figure the books are given is the fee actually taken", async () => {
    const db = world();
    const out = await collect(db, [period("2026-08-01", "2026-08-31")]);
    const written = feeRows(db).reduce((sum, r) => sum + (r.amount as number), 0);

    expect(out!.fees).toBe(written);
    expect(written).toBe(0);
  });


  it("a period that cannot be read is treated as no period: the fee stands, and the fact is not guessed at silently", async () => {
    const db = world();
    // An Invoice with no period dates — an old row, or one of the shapes that carries none. Ruling
    // K judges DAYS; with none to judge there is no evidence this rent is for days before the role.
    const out = await db.runner.$transaction((tx) =>
      postOwnerRentCollection(tx, {
        companyId: C,
        unitId: "flat7",
        rentAmount: 400,
        referenceType: "PAYMENT",
        referenceId: "payNoDates",
        feePeriods: [{ start: undefined as unknown as Date, end: undefined as unknown as Date, amount: 400 }],
      }),
    );
    expect(out).toEqual({ ownerId: "zahra", rent: 400, fees: 40 });
  });


  it("the reason is written on the row a statement shows, not only in a log", async () => {
    const db = world();
    await collect(db, [period("2026-08-01", "2026-08-31")], "payNote");
    const rent = rentRows(db).find((r) => r.referenceId === "payNote")!;
    expect(String(rent.note)).toMatch(/no management fee on \$400\.00 of this rent/);
    expect(String(rent.note)).toMatch(/before the unit's Property Management role began/);
  });

  it("the role read claims the unit's letting guard, as every other role read in a money transaction does", async () => {
    const db = world();
    await collect(db, [period("2026-11-01", "2026-11-30")], "payClaim");
    expect(db.all("unitLettingGuard").map((g) => g.id)).toEqual(["flat7"]);
  });

  it("an already-posted collection is not re-priced by this rule", async () => {
    const db = world();
    await collect(db, [period("2026-11-01", "2026-11-30")]);
    // The same reference again, now with a period before the role: the first posting stands.
    const again = await collect(db, [period("2026-08-01", "2026-08-31")]);

    expect(feeRows(db)).toHaveLength(1);
    expect(again).toEqual({ ownerId: "zahra", rent: 400, fees: 40 });
    expect(db.all("ownerLedgerTransaction").filter((r) => r.type === "RENT_INCOME")).toHaveLength(1);
  });
});

/**
 * The wiring, end to end — the gap this ruling's ledger review found: every case above calls
 * `postOwnerRentCollection` directly, so deleting the line that passes an Invoice's rent periods
 * left the whole suite green. This one goes through `recordPaymentInBooks`, the real road a
 * payment travels, and looks at the books as well as the ledger.
 */
describe("ruling K, end to end: an invoice for days before the role, paid", () => {
  const INV = "inv-k";

  async function paid(periodStart: string, periodEnd: string) {
    const db = world();
    db.defaults.financialPayment = { isDeleted: false, status: "PAID" };
    await ensureChartOfAccounts(db.direct, C);
    await db.direct.booksSettings.create({ data: { companyId: C, booksStartDate: day("2026-01-01"), chartVersion: 0, lastManualJournalNumber: 0 } as never });
    db.seed("account", { id: "bank", companyId: C, name: "Salaam Bank", balance: 0, isDeleted: false, isActive: true });
    db.seed("invoice", {
      id: INV, companyId: C, invoiceNumber: "INV-K-1", tenantId: "t1", unitId: "flat7", buildingId: "dayax",
      invoiceDate: day(periodStart), dueDate: day(periodEnd), periodStartDate: day(periodStart), periodEndDate: day(periodEnd),
      rentAmount: 400, waterAmount: null, electricityAmount: null, wasteAmount: null, securityDepositAmount: null,
      includesSecurityDeposit: false, totalAmount: 400, paidAmount: 0, balance: 400, status: "PENDING", isDeleted: false,
    });
    const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
    await run((tx) => syncInvoiceBooks(tx, { companyId: C, invoiceId: INV }));
    await run(async (tx) => {
      const payment = await tx.financialPayment.create({
        data: { id: "pk1", companyId: C, invoiceId: INV, unitId: "flat7", tenantId: "t1", amount: 400, accountId: "bank", paidAt: day("2026-11-20"), receiptNumber: "RCT-K1", allocatedRent: 400, allocatedDeposit: 0, allocatedElectricity: 0, allocatedWater: 0, allocatedWaste: 0 } as never,
      });
      await postCashAndBank(tx, { companyId: C, entries: planPaymentEntries(payment), referenceType: "PAYMENT", referenceId: payment.id, requireActive: true });
      return recordPaymentInBooks(tx, { companyId: C, payment, allocation: { ...emptyCharges(), RENT: 400 } });
    });
    return db;
  }

  // What these two prove: the Invoice's own periods REACH the rule. Delete the line that passes
  // them in rent-postings.service and the first case fails. What they do not prove is the books'
  // side — this world posts no journal (no entry is written at all), so a Service Fee Income
  // assertion here would pass on nothing. The books take the fee figure this function returns and
  // never recompute it, which the ruling's ledger review traced through every branch, and the
  // books' own suites cover the posting.
  it("a period before the role: the payment writes the rent and NO fee row", async () => {
    const db = await paid("2026-08-01", "2026-08-31");
    expect(feeRows(db)).toEqual([]);
    expect(rentRows(db).map((r) => r.amount)).toEqual([400]);
  });

  it("a period inside the role: the same payment writes the fee, at 40", async () => {
    const db = await paid("2026-11-01", "2026-11-30");
    expect(feeRows(db).map((r) => r.amount)).toEqual([40]);
  });
});
