import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

// Every call here passes its own client, so the global one is never used (as owner-charge.b17.test.ts).
vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { ensureChartOfAccounts } from "@/services/books/books.service";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { syncExpenseMoney, type ExpenseBooksState } from "@/services/financial/expense-money.service";
import { openStock, withStockTransaction } from "@/services/stock/stock.service";
import { recordSupplyUsage } from "@/services/stock/supply-usage.service";
import { changePmBuildingStart } from "./building-attachment.service";

/**
 * Brief 19, ledger re-check R1 (the owner's ruling of 13 November 2026: moving the start LATER
 * "would strand invoices already raised for days the service was not running. Refuse it"). The two
 * Owner Charge writers, an Expense charged to the owner and a Supply usage charged to the owner,
 * claim the Unit's letting guard inside their transaction, the document a start-date change of the
 * Building's Property Management period also claims. So the charge and the change cannot both
 * commit: the second is run again on a fresh snapshot and is refused by the rule.
 *
 * The worlds and the calls are those of services/owner-charge.b17.test.ts and
 * services/stock/supply-usage.b17.test.ts (the in-memory client without the schema): Dayax has a
 * Property Management period from 10 August 2026 and flat 7 holds a role; Waberi has no period. The
 * start-date change is the real service. Every name and number is invented.
 *
 * NOTE on what this fake can prove. Its transaction aborts the later of ANY two writers
 * (fake-prisma.ts), where MongoDB aborts only two that wrote the same document. So the race tests
 * below show the whole path (conflict, re-run, the rule's refusal, nothing written), and the tests
 * of the guard document show that the charge does write the document the change writes. That the
 * two writes conflict on a real database is the guard's own property (unit-letting-guard.ts), proved
 * for it by reservation.service.mongo.test.ts; it is not proved again here.
 */

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const ADMIN = { userId: "admin1", role: "ADMIN", companyId: C, name: "Ahmed" };
const REFUSED = "Unit 7 is not in Property Management on the date of this work, so its owner cannot be charged for it. An owner is charged because a service was agreed, not because they own the unit. Record the cost without charging the owner. Nothing was changed.";

function seedPlaces(db: FakePrisma) {
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.seed("company", { id: C, name: "Invented Homes", timezone: "Africa/Mogadishu" });
  db.seed("building", { id: "dayax", companyId: C, name: "Dayax", isDeleted: false });
  db.seed("building", { id: "waberi", companyId: C, name: "Waberi Heights", isDeleted: false });
  for (const [id, buildingId, unitNumber, ownerId, name] of [
    ["flat1", "dayax", "1", "hodan", "Hodan"],
    ["flat7", "dayax", "7", "zahra", "Zahra"],
    ["w1", "waberi", "W1", "maryan", "Maryan"],
  ] as const) {
    db.seed("unit", { id, companyId: C, buildingId, unitNumber, isDeleted: false });
    db.seed("user", { id: ownerId, name });
    db.seed("ownership", { companyId: C, unitId: id, ownerId, isActive: true, isDeleted: false, startDate: day("2025-01-01") });
  }
  // The tick: Dayax is in Property Management from 10 August 2026, with flat 7 only.
  db.seed("pmBuildingAttachment", { id: "att", companyId: C, buildingId: "dayax", effectiveFrom: day("2026-08-10"), effectiveTo: null, openSlot: "OPEN" });
  db.seed("rentalUnit", { id: "role7", companyId: C, unitId: "flat7", effectiveFrom: day("2026-08-10"), effectiveTo: null });
}

/** The building as it was before any tick: no period row and no role row anywhere. */
const neverTicked = (db: FakePrisma) => {
  db.state.collections.set("pmBuildingAttachment", []);
  db.state.collections.set("rentalUnit", []);
};

/** The administrator's correction of Dayax's start, in its own transaction, through the real service. */
const moveStart = (db: FakePrisma, to: string) =>
  db.runner.$transaction((tx) => changePmBuildingStart(tx, { companyId: C, buildingId: "dayax", effectiveFrom: day(to), reason: "The tick was typed as the wrong day.", actor: ADMIN }));

const guards = (db: FakePrisma) => db.all("unitLettingGuard").map((g) => `${g.id}:${g.version}`);
const role7 = (db: FakePrisma) => (db.all("rentalUnit").find((r) => r.id === "role7")!.effectiveFrom as Date).toISOString().slice(0, 10);

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; statusCode?: number; message: string; details?: Record<string, unknown> };
    return { code: err.code, status: err.statusCode, message: err.message, details: err.details };
  }
  return { code: "OK", status: 200, message: "", details: undefined };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-13T09:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("brief 19 R1: an Expense charged to the owner", () => {
  async function setup() {
    const db = new FakePrisma();
    db.defaults.expenseCategory = { isActive: true, isDeleted: false };
    seedPlaces(db);
    db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 1000, isDeleted: false, isActive: true });
    db.seed("expenseCategory", { id: "repairs", companyId: C, name: "Repairs" });
    db.seed("booksSettings", { companyId: C, booksStartDate: day("2026-10-01"), chartVersion: 0, lastManualJournalNumber: 0 });
    await ensureChartOfAccounts(db.direct, C);
    const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
    return { db, run };
  }
  const expense = (unitId: string, buildingId: string): ExpenseBooksState => ({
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
  });
  const charges = (db: FakePrisma) => db.all("ownerLedgerTransaction").filter((r) => r.type === "OWNER_CHARGE" && !r.isDeleted).map((r) => ({ ownerId: r.ownerId, unitId: r.unitId, amount: r.amount }));
  const charge = (ctx: Awaited<ReturnType<typeof setup>>, unitId: string, buildingId: string) =>
    ctx.run((tx) => syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: null, after: expense(unitId, buildingId) }));

  it("claims the letting guard of a unit in a building with a period, in its own transaction, and is charged as before", async () => {
    const ctx = await setup();
    await charge(ctx, "flat7", "dayax");
    expect(charges(ctx.db)).toEqual([{ ownerId: "zahra", unitId: "flat7", amount: 120 }]);
    expect(guards(ctx.db)).toEqual(["flat7:1"]);
  });

  it("a refused charge leaves no guard behind: the claim is rolled back with everything else", async () => {
    const ctx = await setup();
    expect(await refusal(charge(ctx, "flat1", "dayax"))).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409 });
    expect(guards(ctx.db)).toEqual([]);
    expect(charges(ctx.db)).toEqual([]);
  });

  it("THE CONTROL: a building with no period, and a company with no period at all, are charged as before and no guard is made", async () => {
    const ctx = await setup();
    await charge(ctx, "w1", "waberi");
    expect(charges(ctx.db)).toEqual([{ ownerId: "maryan", unitId: "w1", amount: 120 }]);
    expect(guards(ctx.db)).toEqual([]);

    const before = await setup();
    neverTicked(before.db);
    await charge(before, "flat1", "dayax");
    expect(charges(before.db)).toEqual([{ ownerId: "hodan", unitId: "flat1", amount: 120 }]);
    expect(before.db.all("unitLettingGuard")).toEqual([]);
  });

  it("a start moved later while the charge's transaction is open: the charge loses, is run again and is refused by the rule; nothing is written", async () => {
    const ctx = await setup();
    const cashBefore = ctx.db.all("account").find((a) => a.id === "cash")!.balance;
    // The charge is for work on 3 November. Its transaction opens while flat 7's role runs from
    // 10 August; before it commits, the correction of the start to 10 November commits.
    let first = true;
    const out = await refusal(
      ctx.run(async (tx) => {
        if (first) {
          first = false;
          await moveStart(ctx.db, "2026-11-10");
        }
        return syncExpenseMoney(tx, { companyId: C, expenseId: "e1", before: null, after: expense("flat7", "dayax") });
      }),
    );
    expect(role7(ctx.db)).toBe("2026-11-10");
    expect(out).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409, message: REFUSED });
    expect(charges(ctx.db)).toEqual([]);
    expect(ctx.db.all("journalEntry")).toEqual([]);
    expect(ctx.db.all("account").find((a) => a.id === "cash")!.balance).toBe(cashBefore);
  });

  it("the charge committed first: the later move is refused and names the expense", async () => {
    const ctx = await setup();
    ctx.db.seed("expense", { id: "e1", companyId: C, title: "Pump repair", amount: 120, expenseDate: day("2026-11-03"), buildingId: "dayax", unitId: "flat7", isOwnerChargeable: true });
    await charge(ctx, "flat7", "dayax");
    const r = await refusal(moveStart(ctx.db, "2026-11-10"));
    expect(r.code).toBe("START_MOVE_STRANDS_DOCUMENTS");
    expect(r.message).toBe(
      "The start date cannot be moved later, to 2026-11-10: a document already stands on days before it that would no longer be in Property Management: " +
        'the owner-charged expense "Pump repair" of 2026-11-03 (Unit 7). Cancel or reverse it first where that is possible, or choose a start date on or before 2026-11-03. Nothing was changed.',
    );
    expect(role7(ctx.db)).toBe("2026-08-10");
  });
});

describe("brief 19 R1: a Supply usage charged to the owner", () => {
  async function setup() {
    const db = new FakePrisma();
    db.defaults.stockBatch = { expiresAt: null, reference: null, notes: null, recordedById: null };
    seedPlaces(db);
    db.seed("inventoryItem", { id: "s1", companyId: C, name: "Pipe tape", isDeleted: false, isActive: true, quantityOnHand: 0, stockOpenedAt: null });
    const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withStockTransaction(work, { client: db.runner });
    // 10 at $2.
    await run((tx) => openStock(tx, { companyId: C, kind: "SUPPLY", itemId: "s1", plan: { quantity: 10, costPerUnit: 2, receivedAt: new Date("2026-09-01"), costMissing: false } }));
    return { db, run };
  }
  const base = { companyId: C, itemId: "s1", usedAt: new Date("2026-11-12T09:00:00Z"), recordedById: "staff1" };
  const use = (ctx: Awaited<ReturnType<typeof setup>>, unitId: string) => ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 3, unitId, chargeToOwner: true }));

  it("claims the letting guard of a unit in a building with a period, in its own transaction, and is charged as before", async () => {
    const ctx = await setup();
    const result = await use(ctx, "flat7");
    expect(result.ownerCharge).toMatchObject({ ownerId: "zahra", unitId: "flat7", amount: 6 });
    expect(guards(ctx.db)).toEqual(["flat7:1"]);
  });

  it("a usage recorded WITHOUT the charge claims nothing", async () => {
    const ctx = await setup();
    await ctx.run((tx) => recordSupplyUsage(tx, { ...base, quantity: 3, unitId: "flat7" }));
    expect(guards(ctx.db)).toEqual([]);
  });

  it("THE CONTROL: a building with no period, and a company with no period at all, are charged as before and no guard is made", async () => {
    const ctx = await setup();
    expect((await use(ctx, "w1")).ownerCharge).toMatchObject({ ownerId: "maryan", unitId: "w1", amount: 6 });
    expect(guards(ctx.db)).toEqual([]);

    const before = await setup();
    neverTicked(before.db);
    expect((await use(before, "flat1")).ownerCharge).toMatchObject({ ownerId: "hodan", unitId: "flat1", amount: 6 });
    expect(before.db.all("unitLettingGuard")).toEqual([]);
  });

  it("a start moved later while the usage's transaction is open: the usage loses, is run again and is refused by the rule; no stock is drawn", async () => {
    const ctx = await setup();
    // Stock used on 12 November. Before the usage commits, the start is corrected to 20 November.
    let first = true;
    const out = await refusal(
      ctx.run(async (tx) => {
        if (first) {
          first = false;
          await moveStart(ctx.db, "2026-11-20");
        }
        return recordSupplyUsage(tx, { ...base, quantity: 3, unitId: "flat7", chargeToOwner: true });
      }),
    );
    expect(role7(ctx.db)).toBe("2026-11-20");
    expect(out).toMatchObject({ code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT", status: 409, message: REFUSED });
    expect(ctx.db.all("ownerLedgerTransaction")).toEqual([]);
    expect(ctx.db.all("inventoryUsage")).toEqual([]);
    expect(ctx.db.all("inventoryItem")[0].quantityOnHand).toBe(10);
  });

  it("the usage committed first: the later move is refused and names it", async () => {
    const ctx = await setup();
    await use(ctx, "flat7");
    const r = await refusal(moveStart(ctx.db, "2026-11-20"));
    expect(r.code).toBe("START_MOVE_STRANDS_DOCUMENTS");
    expect(r.message).toBe(
      "The start date cannot be moved later, to 2026-11-20: a document already stands on days before it that would no longer be in Property Management: " +
        "the supply usage charged to the owner on 2026-11-12 (Unit 7). Cancel or reverse it first where that is possible, or choose a start date on or before 2026-11-12. Nothing was changed.",
    );
    expect(role7(ctx.db)).toBe("2026-08-10");
  });
});
