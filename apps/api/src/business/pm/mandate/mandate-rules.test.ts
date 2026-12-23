import { describe, expect, it } from "vitest";
import { ownersForPeriod } from "@/business/core/ownership-period";
import { planMandates, unitFirstDate, type MandateForPlan, type OwnershipForMandate } from "./mandate-rules";

/**
 * Phase 0 step 8: the Mandate plan (ADR-023, ADR-025, ADR-030) and the period-apportionment path (ADR-046).
 */
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = d("2025-03-18");
const own = (o: Partial<OwnershipForMandate> & { id: string; startDate: Date }): OwnershipForMandate => ({
  ownerId: `user-${o.id}`,
  personId: `person-${o.id}`,
  endDate: null,
  isActive: true,
  isDeleted: false,
  ownerShare: 10_000,
  ...o,
});
const existing = (plan: ReturnType<typeof planMandates>, ids = 100): MandateForPlan[] =>
  plan.create.map((c, i) => ({ id: `m${ids + i}`, ownershipId: c.ownershipId, startDate: c.startDate, endDate: c.endDate, isActive: c.isActive, isDeleted: c.isDeleted }));

describe("unitFirstDate (ADR-023)", () => {
  it("is the earliest Ownership or Lease date, else the Unit's creation date", () => {
    expect(unitFirstDate({ unitCreatedAt: d("2025-03-18"), ownershipStarts: [d("2024-01-01")], leaseStarts: [d("2023-11-15")] })).toEqual(d("2023-11-15"));
    expect(unitFirstDate({ unitCreatedAt: d("2025-03-18"), ownershipStarts: [], leaseStarts: [] })).toEqual(d("2025-03-18"));
  });
});

describe("planMandates: the backfill (origin BACKFILL)", () => {
  it("gives a Unit with one active Ownership one open BACKFILL Mandate, fees not assumed", () => {
    const o = own({ id: "a", startDate: d("2023-12-01") });
    const plan = planMandates({ ownerships: [o], mandates: [], unitStart: d("2023-12-01"), now: NOW, origin: "BACKFILL", unitDeleted: false });
    expect(plan.change).toEqual([]);
    expect(plan.create).toEqual([
      { ownershipId: "a", representativeOwnerUserId: "user-a", representativePersonId: "person-a", startDate: d("2023-12-01"), endDate: null, isActive: true, isDeleted: false, origin: "BACKFILL", feesAreAssumed: false },
    ]);
  });

  it("gives a Unit with no Owner one open BACKFILL_ASSUMED Mandate from its first date (the Company represents it)", () => {
    const plan = planMandates({ ownerships: [], mandates: [], unitStart: d("2024-02-01"), now: NOW, origin: "BACKFILL", unitDeleted: false });
    expect(plan.create).toEqual([
      { ownershipId: null, representativeOwnerUserId: null, representativePersonId: null, startDate: d("2024-02-01"), endDate: null, isActive: true, isDeleted: false, origin: "BACKFILL_ASSUMED", feesAreAssumed: false },
    ]);
  });

  it("writes a closed Mandate per past ownership period with feesAreAssumed, and the open one without (ADR-025)", () => {
    const a = own({ id: "a", startDate: d("2023-12-01"), endDate: d("2025-02-01"), isActive: false });
    const b = own({ id: "b", startDate: d("2025-02-01") });
    const plan = planMandates({ ownerships: [b, a], mandates: [], unitStart: d("2023-12-01"), now: NOW, origin: "BACKFILL", unitDeleted: false });
    expect(plan.create.map((c) => [c.ownershipId, c.isActive, c.feesAreAssumed, c.origin])).toEqual([
      ["a", false, true, "BACKFILL"],
      ["b", true, false, "BACKFILL"],
    ]);
    expect(plan.create[0].endDate).toEqual(d("2025-02-01"));
  });

  it("fills the days before the first Owner (a Lease started earlier) with a closed Company Mandate", () => {
    const k = own({ id: "k", startDate: d("2025-03-01") });
    const plan = planMandates({ ownerships: [k], mandates: [], unitStart: d("2025-01-01"), now: NOW, origin: "BACKFILL", unitDeleted: false });
    expect(plan.create.map((c) => [c.ownershipId, c.startDate, c.endDate, c.isActive, c.origin, c.feesAreAssumed])).toEqual([
      [null, d("2025-01-01"), d("2025-03-01"), false, "BACKFILL_ASSUMED", true],
      ["k", d("2025-03-01"), null, true, "BACKFILL", false],
    ]);
  });

  it("opens the Company's Mandate after the last Owner left, dated on the day the Ownership ended", () => {
    const a = own({ id: "a", startDate: d("2024-01-01"), endDate: d("2025-01-15"), isActive: false });
    const plan = planMandates({ ownerships: [a], mandates: [], unitStart: d("2024-01-01"), now: NOW, origin: "BACKFILL", unitDeleted: false });
    expect(plan.create.map((c) => [c.ownershipId, c.startDate, c.endDate, c.isActive])).toEqual([
      ["a", d("2024-01-01"), d("2025-01-15"), false],
      [null, d("2025-01-15"), null, true],
    ]);
  });

  it("mirrors a soft-deleted Ownership as a soft-deleted, closed Mandate (ADR-030) and still opens the Company's", () => {
    const x = own({ id: "x", startDate: d("2024-01-01"), isDeleted: true });
    const plan = planMandates({ ownerships: [x], mandates: [], unitStart: d("2024-01-01"), now: NOW, origin: "BACKFILL", unitDeleted: false });
    expect(plan.create.map((c) => [c.ownershipId, c.isActive, c.isDeleted, c.origin])).toEqual([
      ["x", false, true, "BACKFILL"],
      [null, true, false, "BACKFILL_ASSUMED"],
    ]);
  });

  it("gives a deleted Unit no Company Mandate", () => {
    const plan = planMandates({ ownerships: [], mandates: [], unitStart: d("2024-01-01"), now: NOW, origin: "BACKFILL", unitDeleted: true });
    expect(plan.create).toEqual([]);
  });

  it("plans at most one open Mandate: with an active Ownership whose dates have run out, the Company's tail is not opened", () => {
    const a = own({ id: "a", startDate: d("2024-01-01"), endDate: d("2025-01-01"), isActive: true });
    const plan = planMandates({ ownerships: [a], mandates: [], unitStart: d("2024-01-01"), now: NOW, origin: "BACKFILL", unitDeleted: false });
    expect(plan.create.filter((c) => c.isActive)).toHaveLength(1);
    expect(plan.create[0].ownershipId).toBe("a");
    expect(plan.notes).toHaveLength(1);
  });

  it("is idempotent: the plan over its own result is empty", () => {
    const a = own({ id: "a", startDate: d("2023-12-01"), endDate: d("2025-02-01"), isActive: false });
    const b = own({ id: "b", startDate: d("2025-02-01") });
    const first = planMandates({ ownerships: [a, b], mandates: [], unitStart: d("2023-06-01"), now: NOW, origin: "BACKFILL", unitDeleted: false });
    expect(first.create).toHaveLength(3);
    const second = planMandates({ ownerships: [a, b], mandates: existing(first), unitStart: d("2023-06-01"), now: NOW, origin: "BACKFILL", unitDeleted: false });
    expect(second).toEqual({ create: [], change: [], notes: [] });
  });
});

describe("planMandates: a change of Owner (origin RECORDED, ADR-025)", () => {
  const a0 = own({ id: "a", startDate: d("2023-12-01") });
  const before = planMandates({ ownerships: [a0], mandates: [], unitStart: d("2023-12-01"), now: NOW, origin: "BACKFILL", unitDeleted: false });
  const mandates = existing(before);

  it("closes the Mandate of the Ownership the core service ended, and opens a RECORDED one for the new Owner", () => {
    const a = { ...a0, endDate: d("2025-02-01"), isActive: false };
    const b = own({ id: "b", startDate: d("2025-02-01") });
    const plan = planMandates({ ownerships: [a, b], mandates, unitStart: d("2023-12-01"), now: NOW, origin: "RECORDED", unitDeleted: false });
    expect(plan.change).toEqual([{ id: "m100", endDate: d("2025-02-01"), isActive: false, isDeleted: false }]);
    expect(plan.create).toEqual([
      { ownershipId: "b", representativeOwnerUserId: "user-b", representativePersonId: "person-b", startDate: d("2025-02-01"), endDate: null, isActive: true, isDeleted: false, origin: "RECORDED", feesAreAssumed: false },
    ]);
  });

  it("closes the Company's open Mandate when a first Owner is recorded (the demo's G04)", () => {
    const company = planMandates({ ownerships: [], mandates: [], unitStart: d("2024-06-01"), now: NOW, origin: "BACKFILL", unitDeleted: false });
    const g04 = existing(company, 200);
    const owner = own({ id: "abdikarim", startDate: d("2025-03-01") });
    const plan = planMandates({ ownerships: [owner], mandates: g04, unitStart: d("2024-06-01"), now: NOW, origin: "RECORDED", unitDeleted: false });
    expect(plan.change).toEqual([{ id: "m200", endDate: d("2025-03-01"), isActive: false, isDeleted: false }]);
    expect(plan.create.map((c) => [c.ownershipId, c.isActive, c.origin])).toEqual([["abdikarim", true, "RECORDED"]]);
  });

  it("D3: entering the first Owner on a Unit with no Lease closes the Company's Mandate on the Owner's start; its span stays recorded", () => {
    // Ledger probe P7b: Unit created 2024-01-01, no Lease; the backfill gave it the Company's open Mandate from
    // its creation date; the first Owner is entered from 2025-06-01. ADR-023's date is now the Ownership's start,
    // which must not erase the span the Company already holds.
    const company = planMandates({ ownerships: [], mandates: [], unitStart: d("2024-01-01"), now: NOW, origin: "BACKFILL", unitDeleted: false });
    const held = existing(company, 400);
    const owner = own({ id: "first", startDate: d("2025-06-01") });
    const later = d("2025-07-01");
    const plan = planMandates({ ownerships: [owner], mandates: held, unitStart: d("2025-06-01"), now: later, origin: "RECORDED", unitDeleted: false });
    expect(plan.change).toEqual([{ id: "m400", endDate: d("2025-06-01"), isActive: false, isDeleted: false }]);
    expect(plan.create.map((c) => [c.ownershipId, c.isActive, c.origin])).toEqual([["first", true, "RECORDED"]]);
    expect(plan.notes).toEqual([]);
  });

  it("D4: an Ownership made inactive with a future end date leaves the Company's Mandate open from today, and a later sync keeps it", () => {
    // Ledger probe P8: the only Ownership is made inactive with endDate 2027-01-01. Its Mandate closes; nobody is
    // active; the uncovered span begins in 2027, so the Company's Mandate opens from today instead of never.
    const a0 = own({ id: "a", startDate: d("2025-01-01") });
    const before = planMandates({ ownerships: [a0], mandates: [], unitStart: d("2025-01-01"), now: NOW, origin: "BACKFILL", unitDeleted: false });
    const held = existing(before, 500);
    const a = { ...a0, isActive: false, endDate: d("2027-01-01") };
    const plan = planMandates({ ownerships: [a], mandates: held, unitStart: d("2025-01-01"), now: NOW, origin: "RECORDED", unitDeleted: false });
    expect(plan.change).toEqual([{ id: "m500", endDate: d("2027-01-01"), isActive: false, isDeleted: false }]);
    expect(plan.create.map((c) => [c.ownershipId, c.startDate, c.endDate, c.isActive, c.origin])).toEqual([[null, NOW, null, true, "RECORDED"]]);
    // The next day's sync matches the open Company Mandate by identity: nothing to do.
    const next = planMandates({ ownerships: [a], mandates: [...held.map((m) => ({ ...m, isActive: false, endDate: d("2027-01-01") })), ...existing(plan, 600)], unitStart: d("2025-01-01"), now: d("2025-03-19"), origin: "RECORDED", unitDeleted: false });
    expect(next.create).toEqual([]);
    expect(next.change).toEqual([]);
  });

  it("withdraws a Company Mandate whose span a back-dated Owner now covers", () => {
    const company = planMandates({ ownerships: [], mandates: [], unitStart: d("2024-06-01"), now: NOW, origin: "BACKFILL", unitDeleted: false });
    const g = existing(company, 300);
    const owner = own({ id: "o", startDate: d("2024-06-01") });
    const plan = planMandates({ ownerships: [owner], mandates: g, unitStart: d("2024-06-01"), now: NOW, origin: "RECORDED", unitDeleted: false });
    expect(plan.change).toEqual([{ id: "m300", endDate: d("2024-06-01"), isActive: false, isDeleted: true }]);
    expect(plan.notes).toHaveLength(1);
  });

  it("mirrors a soft-deleted Ownership onto its Mandate and reopens the Company's", () => {
    const a = { ...a0, isDeleted: true };
    const plan = planMandates({ ownerships: [a], mandates, unitStart: d("2023-12-01"), now: NOW, origin: "RECORDED", unitDeleted: false });
    expect(plan.change).toEqual([{ id: "m100", endDate: null, isActive: false, isDeleted: true }]);
    expect(plan.create.map((c) => [c.ownershipId, c.isActive, c.origin, c.feesAreAssumed])).toEqual([[null, true, "RECORDED", false]]);
  });
});

describe("period apportionment through core's ownersForPeriod (ADR-046)", () => {
  const seller = own({ id: "s", startDate: d("2024-01-01"), endDate: d("2025-02-11"), isActive: false });
  const buyer = own({ id: "b", startDate: d("2025-02-11") });
  const february = { start: d("2025-02-01"), end: d("2025-02-28") };

  it("WHOLE_PERIOD gives the split month wholly to the Owner holding its first day (today's rule, M6-Q3)", () => {
    const r = ownersForPeriod([seller, buyer], february, "WHOLE_PERIOD");
    expect(r.issues).toEqual([]);
    expect(r.owners.map((o) => [o.personId, o.weight / r.denominator])).toEqual([["person-s", 1]]);
  });

  it("PRO_RATA exists and splits by days held: 10 of 28 to the seller, 18 to the buyer", () => {
    const r = ownersForPeriod([seller, buyer], february, "PRO_RATA");
    expect(r.issues).toEqual([]);
    expect(r.owners.map((o) => [o.personId, o.days, o.weight / r.denominator])).toEqual([
      ["person-b", 18, 18 / 28],
      ["person-s", 10, 10 / 28],
    ]);
  });
});
