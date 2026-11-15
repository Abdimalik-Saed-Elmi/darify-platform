import { beforeEach, describe, expect, it, vi } from "vitest";

// Every call passes its own client, so the global one is never used.
vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { postOwnerRentCollection } from "@/services/owner-ledger.service";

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

const collect = (db: FakePrisma, feeDays: { start: Date; end: Date } | null, reference = "pay1") =>
  db.runner.$transaction((tx) =>
    postOwnerRentCollection(tx, {
      companyId: C,
      unitId: "flat7",
      rentAmount: 400,
      referenceType: "PAYMENT",
      referenceId: reference,
      feeDays,
    }),
  );

const feeRows = (db: FakePrisma) => db.all("ownerLedgerTransaction").filter((r) => r.type === "SERVICE_FEE" || r.type === "OTHER_FEE");
const rentRows = (db: FakePrisma) => db.all("ownerLedgerTransaction").filter((r) => r.type === "RENT_INCOME");

describe("ruling K: the fee follows the role, the rent follows the lease", () => {
  it("a period wholly BEFORE the role: the owner is credited the rent in full and NO fee is taken", async () => {
    const db = world();
    const out = await collect(db, { start: day("2026-08-01"), end: day("2026-08-31") });

    expect(out).toEqual({ ownerId: "zahra", rent: 400, fees: 0 });
    expect(rentRows(db).map((r) => r.amount)).toEqual([400]);
    expect(feeRows(db)).toEqual([]);
  });

  it("a period wholly INSIDE the role: the fee is taken exactly as before", async () => {
    const db = world();
    const out = await collect(db, { start: day("2026-11-01"), end: day("2026-11-30") });

    expect(out).toEqual({ ownerId: "zahra", rent: 400, fees: 40 });
    expect(feeRows(db).map((r) => [r.type, r.amount])).toEqual([["SERVICE_FEE", 40]]);
  });

  it("a period that STRADDLES the role's first day takes no fee — named, because it is the one real question", async () => {
    const db = world();
    // September into October: the role begins on 1 October, so eleven of these days are managed
    // and twenty are not. The same all-or-nothing test every other guard here uses says no fee.
    // Apportioning a straddling month by days would be a new rule, and it is the owner's to make.
    const out = await collect(db, { start: day("2026-09-15"), end: day("2026-10-15") });

    expect(out).toEqual({ ownerId: "zahra", rent: 400, fees: 0 });
    expect(feeRows(db)).toEqual([]);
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
    const out = await collect(db, { start: day("2026-08-01"), end: day("2026-08-31") });

    expect(out).toEqual({ ownerId: "zahra", rent: 400, fees: 40 });
  });

  it("the additional fees of the mandate follow the same rule as the service fee", async () => {
    const db = world();
    db.state.collections.set("unitFeeSettings", [
      { id: "f7", companyId: C, unitId: "flat7", mandateId: "m7", isDeleted: false, serviceFeeType: "PERCENTAGE", serviceFeeValue: 10, additionalFees: [{ name: "Inspection", type: "FIXED", value: 25 }], createdAt: day("2026-10-01") },
    ]);

    const inside = await collect(db, { start: day("2026-11-01"), end: day("2026-11-30") }, "payA");
    expect(inside).toEqual({ ownerId: "zahra", rent: 400, fees: 65 });

    const before = await collect(db, { start: day("2026-08-01"), end: day("2026-08-31") }, "payB");
    expect(before).toEqual({ ownerId: "zahra", rent: 400, fees: 0 });
    expect(db.all("ownerLedgerTransaction").filter((r) => r.referenceId === "payB" && r.type === "OTHER_FEE")).toEqual([]);
  });

  it("what it returns is what it wrote: the figure the books are given is the fee actually taken", async () => {
    const db = world();
    const out = await collect(db, { start: day("2026-08-01"), end: day("2026-08-31") });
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
        feeDays: { start: undefined as unknown as Date, end: undefined as unknown as Date },
      }),
    );
    expect(out).toEqual({ ownerId: "zahra", rent: 400, fees: 40 });
  });

  it("an already-posted collection is not re-priced by this rule", async () => {
    const db = world();
    await collect(db, { start: day("2026-11-01"), end: day("2026-11-30") });
    // The same reference again, now with a period before the role: the first posting stands.
    const again = await collect(db, { start: day("2026-08-01"), end: day("2026-08-31") });

    expect(feeRows(db)).toHaveLength(1);
    expect(again).toEqual({ ownerId: "zahra", rent: 400, fees: 40 });
    expect(db.all("ownerLedgerTransaction").filter((r) => r.type === "RENT_INCOME")).toHaveLength(1);
  });
});
