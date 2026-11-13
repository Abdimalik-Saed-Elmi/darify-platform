import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { ensureChartOfAccounts } from "@/services/books/books.service";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { syncExpenseMoney, type ExpenseBooksState } from "@/services/financial/expense-money.service";
import { assertOwnerChargeUnitInPm, ownerChargeAllowedForUnit } from "./owner-charge.service";

/**
 * Brief 17, ledger read A1 (the owner's ruling of 13 November 2026): an Expense's "Charge to owner"
 * is owed only for a Unit in Property Management. "A charge is owed because a service was agreed,
 * never because someone owns something."
 *
 * Dayax has a Property Management period; flat 7 holds a role, flat 1 (Hodan's) does not. Waberi is
 * the CONTROL: no period, no role row, charged by ownership as before. The world and the calls are
 * those of services/financial/expense-money.service.test.ts (the in-memory client without the
 * schema), so the real Owner Ledger write and the real Journal Entry run. Written to FAIL on the
 * parent (flat 1's repair is debited to Hodan) and PASS after. Every name and number is invented.
 */

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);

async function setup() {
  const db = new FakePrisma();
  db.defaults.expenseCategory = { isActive: true, isDeleted: false };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.seed("company", { id: C, name: "Invented Homes", timezone: "Africa/Mogadishu" });
  db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 1000, isDeleted: false, isActive: true });
  db.seed("expenseCategory", { id: "repairs", companyId: C, name: "Repairs" });
  db.seed("booksSettings", { companyId: C, booksStartDate: day("2026-10-01"), chartVersion: 0, lastManualJournalNumber: 0 });
  for (const [id, buildingId, unitNumber, ownerId] of [["flat1", "dayax", "1", "hodan"], ["flat7", "dayax", "7", "zahra"], ["w1", "waberi", "W1", "maryan"]] as const) {
    db.seed("unit", { id, companyId: C, buildingId, unitNumber, isDeleted: false });
    db.seed("ownership", { companyId: C, unitId: id, ownerId, isDeleted: false, isActive: true, startDate: day("2025-01-01") });
  }
  // The tick: Dayax is in Property Management from 10 August 2026, with flat 7 only.
  db.seed("pmBuildingAttachment", { id: "att", companyId: C, buildingId: "dayax", effectiveFrom: day("2026-08-10"), effectiveTo: null, openSlot: "OPEN" });
  db.seed("rentalUnit", { id: "role7", companyId: C, unitId: "flat7", effectiveFrom: day("2026-08-10"), effectiveTo: null });
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}

const expense = (unitId: string, buildingId: string, over: Partial<ExpenseBooksState> = {}): ExpenseBooksState => ({
  id: "e1",
  title: "Pump repair",
  amount: 120,
  accountId: "cash",
  categoryId: "repairs",
  expenseDate: day("2026-11-03"),
  createdAt: day("2026-11-03"),
  buildingId,
  unitId,
  isOwnerChargeable: true,
  ...over,
});

const charges = (db: FakePrisma) =>
  db.all("ownerLedgerTransaction").filter((r) => r.type === "OWNER_CHARGE").map((r) => ({ ownerId: r.ownerId, unitId: r.unitId, amount: r.amount, isDeleted: r.isDeleted }));

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; statusCode?: number; message: string };
    return { code: err.code, status: err.statusCode, message: err.message };
  }
  return { code: "OK", status: 200, message: "" };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-13T09:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("brief 17 A1: an Expense is charged to the owner only for a Unit in Property Management", () => {
  it("flat 1 (no role, in a building with a period) is refused by name; no Owner Ledger row, no entry, no cash", async () => {
    const { db, run } = await setup();
    const out = await refusal(run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: null, after: expense("flat1", "dayax") })));
    expect(out).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409 });
    expect(out.message).toBe(
      "Unit 1 is not in Property Management on the date of this work, so its owner cannot be charged for it. An owner is charged because a service was agreed, not because they own the unit. Record the cost without charging the owner. Nothing was changed.",
    );
    expect(charges(db)).toEqual([]);
    expect(db.all("journalEntry")).toEqual([]);
    expect(db.all("account").find((a) => a.id === "cash")).toMatchObject({ balance: 1000 });
  });

  it("the same Expense recorded WITHOUT the owner charge goes through, as the Company's own cost", async () => {
    const { db, run } = await setup();
    await run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: null, after: expense("flat1", "dayax", { isOwnerChargeable: false }) }));
    expect(charges(db)).toEqual([]);
    expect(db.all("journalEntry")).toHaveLength(1);
  });

  it("flat 7 (a role in force) is charged to its owner as before", async () => {
    const { db, run } = await setup();
    await run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: null, after: expense("flat7", "dayax") }));
    expect(charges(db)).toEqual([{ ownerId: "zahra", unitId: "flat7", amount: 120, isDeleted: false }]);
  });

  it("THE CONTROL: Waberi has no period, so its owner is charged by ownership exactly as before", async () => {
    const { db, run } = await setup();
    await run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: null, after: expense("w1", "waberi") }));
    expect(charges(db)).toEqual([{ ownerId: "maryan", unitId: "w1", amount: 120, isDeleted: false }]);
    // And Dayax itself, had it never been ticked.
    db.state.collections.set("pmBuildingAttachment", []);
    db.state.collections.set("rentalUnit", []);
    await run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e2", before: null, after: expense("flat1", "dayax", { id: "e2" }) }));
    expect(charges(db)).toContainEqual({ ownerId: "hodan", unitId: "flat1", amount: 120, isDeleted: false });
  });

  it("a role that has ended refuses work dated after it; removing an existing charge is never refused", async () => {
    const { db, run } = await setup();
    const first = expense("flat7", "dayax");
    await run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: null, after: first }));
    Object.assign(db.all("rentalUnit")[0], { effectiveTo: day("2026-11-10") });
    expect(await refusal(assertOwnerChargeUnitInPm(db.direct, C, "flat7", day("2026-11-12")))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409 });
    expect(await ownerChargeAllowedForUnit(db.direct, C, "flat7", day("2026-11-12"))).toBe(false);
    expect(await ownerChargeAllowedForUnit(db.direct, C, "flat7", day("2026-11-09"))).toBe(true);
    expect(await ownerChargeAllowedForUnit(db.direct, C, "w1", day("2026-11-12"))).toBe(true);
    // Taking the charge off the Expense (settling what exists) still works.
    await run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: first, after: { ...first, isOwnerChargeable: false } }));
    expect(charges(db)).toEqual([{ ownerId: "zahra", unitId: "flat7", amount: 120, isDeleted: true }]);
  });

  it("ledger review F4: the day of the WORK decides, not the day it is recorded", async () => {
    const { db, run } = await setup();
    // Hodan's flat 1 joins Property Management on 1 December; flat 7 leaves on 1 December. Recorded on 2 December.
    db.seed("rentalUnit", { id: "role1", companyId: C, unitId: "flat1", effectiveFrom: day("2026-12-01"), effectiveTo: null });
    Object.assign(db.all("rentalUnit").find((r) => r.id === "role7")!, { effectiveTo: day("2026-12-01") });
    vi.setSystemTime(new Date("2026-12-02T09:00:00Z"));

    // A repair on flat 1 done on 20 November, before any service was agreed: refused, although flat 1 is in today.
    const before = await refusal(run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: null, after: expense("flat1", "dayax", { expenseDate: day("2026-11-20"), createdAt: day("2026-12-02") }) })));
    expect(before).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409 });
    expect(charges(db)).toEqual([]);
    // The same repair done on 1 December is Hodan's to pay.
    await run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e2", before: null, after: expense("flat1", "dayax", { id: "e2", expenseDate: day("2026-12-01"), createdAt: day("2026-12-02") }) }));
    expect(charges(db)).toEqual([{ ownerId: "hodan", unitId: "flat1", amount: 120, isDeleted: false }]);
    // A repair on flat 7 done on 25 November, under Zahra's agreement, is charged though flat 7 has since left.
    await run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e3", before: null, after: expense("flat7", "dayax", { id: "e3", expenseDate: day("2026-11-25"), createdAt: day("2026-12-02") }) }));
    expect(charges(db)).toContainEqual({ ownerId: "zahra", unitId: "flat7", amount: 120, isDeleted: false });
    // And one done on 1 December, after it left, is refused.
    const after = await refusal(run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e4", before: null, after: expense("flat7", "dayax", { id: "e4", expenseDate: day("2026-12-01"), createdAt: day("2026-12-02") }) })));
    expect(after).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT" });
  });

  it("ledger review F10: editing the amount of an existing charge still works after the flat has left Property Management", async () => {
    const { db, run } = await setup();
    const first = expense("flat7", "dayax");
    await run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: null, after: first }));
    // The role is ended as from before the work's date: a NEW charge would be refused, this one is kept on its owner.
    Object.assign(db.all("rentalUnit")[0], { effectiveTo: day("2026-11-01") });
    await run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: first, after: { ...first, amount: 150 } }));
    expect(charges(db)).toEqual([
      { ownerId: "zahra", unitId: "flat7", amount: 120, isDeleted: true },
      { ownerId: "zahra", unitId: "flat7", amount: 150, isDeleted: false },
    ]);
  });
});
