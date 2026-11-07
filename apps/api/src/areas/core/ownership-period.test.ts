import { describe, expect, it } from "vitest";
import {
  DEFAULT_PERIOD_APPORTIONMENT,
  ownersForPeriod,
  ownershipsHeldOn,
  type OwnershipSpanForPeriod,
  type PeriodOwnersResult,
} from "./ownership-period";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const MARCH = { start: d("2026-03-01"), end: d("2026-03-31") }; // 31 days
const FEB = { start: d("2026-02-01"), end: d("2026-02-28") }; // 28 days

let seq = 0;
const own = (personId: string | null, start: string, end: string | null, extra: Partial<OwnershipSpanForPeriod> = {}): OwnershipSpanForPeriod => ({
  id: `own-${String(++seq).padStart(3, "0")}`,
  personId,
  startDate: d(start),
  endDate: end ? d(end) : null,
  isActive: end === null,
  isDeleted: false,
  ownerShare: 10_000,
  ...extra,
});

/** The invariant every result keeps: assigned + unassigned = denominator, exactly. */
function expectExact(r: PeriodOwnersResult) {
  const assigned = r.owners.reduce((s, o) => s + o.weight, 0);
  expect(assigned + r.unassignedWeight).toBe(r.denominator);
  expect(r.denominator).toBe(r.daysInPeriod * 10_000);
  for (const o of r.owners) expect(Number.isInteger(o.weight)).toBe(true);
  if (!r.issues.length) expect(r.unassignedWeight).toBe(0);
}

describe("ownersForPeriod: one Owner all period", () => {
  it.each(["WHOLE_PERIOD", "PRO_RATA"] as const)("%s: the Owner owes all of it", (mode) => {
    const r = ownersForPeriod([own("p-a", "2020-01-01", null)], MARCH, mode);
    expectExact(r);
    expect(r.owners).toEqual([{ personId: "p-a", weight: 31 * 10_000, days: 31, ownershipIds: [expect.any(String)] }]);
    expect(r.issues).toEqual([]);
  });

  it("defaults to WHOLE_PERIOD (ADR-046)", () => {
    expect(DEFAULT_PERIOD_APPORTIONMENT).toBe("WHOLE_PERIOD");
  });
});

describe("ownersForPeriod: a sale mid-period (the seller's Ownership ends the day the buyer's starts)", () => {
  // openOwnership closes the seller at the buyer's start date, so the rows meet without overlap.
  const sale = () => [own("p-seller", "2019-06-01", "2026-03-11"), own("p-buyer", "2026-03-11", null)];

  it("WHOLE_PERIOD: the Owner holding the first day owes the whole period; the buyer owes nothing this period", () => {
    const r = ownersForPeriod(sale(), MARCH, "WHOLE_PERIOD");
    expectExact(r);
    expect(r.owners.map((o) => [o.personId, o.weight, o.days])).toEqual([["p-seller", 310_000, 31]]);
  });

  it("WHOLE_PERIOD: the next period is wholly the buyer's", () => {
    const april = { start: d("2026-04-01"), end: d("2026-04-30") };
    const r = ownersForPeriod(sale(), april, "WHOLE_PERIOD");
    expect(r.owners.map((o) => [o.personId, o.weight])).toEqual([["p-buyer", 300_000]]);
  });

  it("PRO_RATA: 10 days to the seller (1-10 March), 21 days to the buyer (11-31 March), exact", () => {
    const r = ownersForPeriod(sale(), MARCH, "PRO_RATA");
    expectExact(r);
    expect(r.owners.map((o) => [o.personId, o.weight, o.days])).toEqual([
      ["p-buyer", 210_000, 21],
      ["p-seller", 100_000, 10],
    ]);
    expect(r.unassignedWeight).toBe(0);
  });

  it("PRO_RATA: a sale on the first day is wholly the buyer's; a sale on the last day leaves the buyer one day", () => {
    const onFirst = ownersForPeriod([own("p-s", "2019-01-01", "2026-03-01"), own("p-b", "2026-03-01", null)], MARCH, "PRO_RATA");
    expect(onFirst.owners.map((o) => [o.personId, o.days])).toEqual([["p-b", 31]]);
    const onLast = ownersForPeriod([own("p-s", "2019-01-01", "2026-03-31"), own("p-b", "2026-03-31", null)], MARCH, "PRO_RATA");
    expect(onLast.owners.map((o) => [o.personId, o.days])).toEqual([
      ["p-b", 1],
      ["p-s", 30],
    ]);
    expectExact(onLast);
  });

  it("PRO_RATA: two changes in one period (A -> B -> C) split three ways, summing exactly", () => {
    const rows = [own("p-a", "2018-01-01", "2026-02-08"), own("p-b", "2026-02-08", "2026-02-20"), own("p-c", "2026-02-20", null)];
    const r = ownersForPeriod(rows, FEB, "PRO_RATA");
    expectExact(r);
    expect(r.owners.map((o) => [o.personId, o.days])).toEqual([
      ["p-a", 7],
      ["p-b", 12],
      ["p-c", 9],
    ]);
  });

  it("the time of day of a stored date does not move the sale to another day (UTC day key, as pm)", () => {
    const rows = [
      own("p-s", "2019-01-01", null, { endDate: new Date("2026-03-11T17:45:00.000Z"), isActive: false }),
      own("p-b", "2026-03-11", null, { startDate: new Date("2026-03-11T17:45:00.000Z") }),
    ];
    const r = ownersForPeriod(rows, MARCH, "PRO_RATA");
    expect(r.owners.map((o) => [o.personId, o.days])).toEqual([
      ["p-b", 21],
      ["p-s", 10],
    ]);
  });
});

describe("ownersForPeriod: joint Owners (Owner's Shares in basis points, ADR-004)", () => {
  it("three equal joint Owners held as 3334 + 3333 + 3333: weights are exact integers and sum to the denominator", () => {
    const rows = [own("p-1", "2020-01-01", null, { ownerShare: 3334 }), own("p-2", "2020-01-01", null, { ownerShare: 3333 }), own("p-3", "2020-01-01", null, { ownerShare: 3333 })];
    for (const mode of ["WHOLE_PERIOD", "PRO_RATA"] as const) {
      const r = ownersForPeriod(rows, MARCH, mode);
      expectExact(r);
      expect(r.owners.map((o) => o.weight)).toEqual([3334 * 31, 3333 * 31, 3333 * 31]);
      expect(r.issues).toEqual([]);
    }
  });

  it("thirds held as 3333 x 3 (9999) are refused as SHARES_NOT_WHOLE, never rounded", () => {
    const rows = [own("p-1", "2020-01-01", null, { ownerShare: 3333 }), own("p-2", "2020-01-01", null, { ownerShare: 3333 }), own("p-3", "2020-01-01", null, { ownerShare: 3333 })];
    const r = ownersForPeriod(rows, MARCH, "PRO_RATA");
    expectExact(r);
    expect(r.owners).toEqual([]);
    expect(r.issues).toEqual([expect.objectContaining({ kind: "SHARES_NOT_WHOLE", shareSum: 9999, fromDay: "2026-03-01", toDay: "2026-03-31" })]);
    expect(r.unassignedWeight).toBe(r.denominator);
  });

  it("PRO_RATA: a sole Owner sells half to a second Owner mid-period", () => {
    const rows = [own("p-a", "2020-01-01", "2026-03-16"), own("p-a", "2026-03-16", null, { ownerShare: 5000 }), own("p-b", "2026-03-16", null, { ownerShare: 5000 })];
    const r = ownersForPeriod(rows, MARCH, "PRO_RATA");
    expectExact(r);
    // p-a: 15 days at 100% + 16 days at 50%; p-b: 16 days at 50%.
    expect(r.owners.map((o) => [o.personId, o.weight, o.days, o.ownershipIds.length])).toEqual([
      ["p-a", 15 * 10_000 + 16 * 5000, 31, 2],
      ["p-b", 16 * 5000, 16, 1],
    ]);
  });
});

describe("ownersForPeriod: what it refuses to guess", () => {
  it("UNOWNED: a first sale mid-period leaves the days before it unassigned (PRO_RATA) or the whole period (WHOLE_PERIOD)", () => {
    const rows = [own("p-first", "2026-03-21", null)];
    const pro = ownersForPeriod(rows, MARCH, "PRO_RATA");
    expectExact(pro);
    expect(pro.owners.map((o) => [o.personId, o.days])).toEqual([["p-first", 11]]);
    expect(pro.issues).toEqual([expect.objectContaining({ kind: "UNOWNED", fromDay: "2026-03-01", toDay: "2026-03-20", shareSum: 0 })]);
    expect(pro.unassignedWeight).toBe(20 * 10_000);
    const whole = ownersForPeriod(rows, MARCH, "WHOLE_PERIOD");
    expect(whole.owners).toEqual([]);
    expect(whole.issues).toEqual([expect.objectContaining({ kind: "UNOWNED", fromDay: "2026-03-01", toDay: "2026-03-31" })]);
  });

  it("SHARES_NOT_WHOLE: two overlapping sole Ownerships (bad data) are reported, not resolved", () => {
    const rows = [own("p-a", "2020-01-01", null), own("p-b", "2026-03-10", null)];
    const r = ownersForPeriod(rows, MARCH, "PRO_RATA");
    expectExact(r);
    expect(r.owners.map((o) => [o.personId, o.days])).toEqual([["p-a", 9]]);
    expect(r.issues).toEqual([expect.objectContaining({ kind: "SHARES_NOT_WHOLE", shareSum: 20_000, fromDay: "2026-03-10", toDay: "2026-03-31" })]);
  });

  it("NO_PERSON: an Ownership with no core Person cannot be charged", () => {
    const r = ownersForPeriod([own(null, "2020-01-01", null)], MARCH, "WHOLE_PERIOD");
    expect(r.owners).toEqual([]);
    expect(r.issues.map((i) => i.kind)).toEqual(["NO_PERSON"]);
    expectExact(r);
  });

  it("ignores soft-deleted rows and an inactive row with no end date (as pm's ownershipHeldOn)", () => {
    const rows = [own("p-gone", "2020-01-01", null, { isDeleted: true }), own("p-unknown", "2020-01-01", null, { isActive: false }), own("p-a", "2020-01-01", null)];
    const r = ownersForPeriod(rows, MARCH, "PRO_RATA");
    expect(r.owners.map((o) => o.personId)).toEqual(["p-a"]);
    expect(r.issues).toEqual([]);
  });

  it("treats a not-yet-backfilled ownerShare (null) as 10000, the value step 6 backfills", () => {
    const r = ownersForPeriod([own("p-a", "2020-01-01", null, { ownerShare: null })], MARCH, "PRO_RATA");
    expect(r.owners[0].weight).toBe(310_000);
  });

  it("rejects an unknown setting, a reversed period and an Owner's Share outside 0..10000", () => {
    expect(() => ownersForPeriod([], MARCH, "HALF" as never)).toThrow(/Unknown period apportionment/);
    expect(() => ownersForPeriod([], { start: MARCH.end, end: MARCH.start }, "PRO_RATA")).toThrow(/before it starts/);
    expect(() => ownersForPeriod([own("p", "2020-01-01", null, { ownerShare: 10_001 })], MARCH, "PRO_RATA")).toThrow(/Owner's Share/);
    expect(() => ownersForPeriod([own("p", "2020-01-01", null, { ownerShare: 33.3 })], MARCH, "PRO_RATA")).toThrow(/Owner's Share/);
  });

  it("a one-day period works", () => {
    const one = { start: d("2026-03-11"), end: d("2026-03-11") };
    const r = ownersForPeriod([own("p-s", "2019-01-01", "2026-03-11"), own("p-b", "2026-03-11", null)], one, "PRO_RATA");
    expect(r.owners.map((o) => [o.personId, o.weight])).toEqual([["p-b", 10_000]]);
    expectExact(r);
  });
});

describe("ownershipsHeldOn", () => {
  it("an Ownership ending on a day belongs to the next Owner on that day", () => {
    const rows = [own("p-s", "2019-01-01", "2026-03-11"), own("p-b", "2026-03-11", null)];
    expect(ownershipsHeldOn(rows, d("2026-03-10")).map((o) => o.personId)).toEqual(["p-s"]);
    expect(ownershipsHeldOn(rows, d("2026-03-11")).map((o) => o.personId)).toEqual(["p-b"]);
  });
});
