import { describe, expect, it } from "vitest";
import {
  assertTransition,
  companyToday,
  daysOverlap,
  holdRefusesLease,
  IllegalReservationTransition,
  isHoldLive,
  leaseLastDay,
  majorToMinor,
  parseHoldDates,
  parseHoldUntil,
  planConversion,
  positiveMinor,
  ReservationRuleError,
  RESERVATION_TRANSITIONS,
  TERMINAL_RESERVATION_STATES,
  transitionDate,
  UnitHeldByReservation,
  UnitLetOnHoldDates,
  utcDayOf,
} from "./reservation-rules";

const day = (d: string) => new Date(`${d}T00:00:00Z`);

describe("the reservation state machine (brief 14 D; brief 15 C, R10-R5, R10-R6)", () => {
  it("HELD has three exits, each terminal: refund, convert (a transfer) and forfeit", () => {
    expect(RESERVATION_TRANSITIONS).toEqual({
      HELD: { REFUNDED: "REFUND", CONVERTED: "TRANSFER", FORFEITED: "FORFEIT" },
      REFUNDED: {},
      CONVERTED: {},
      FORFEITED: {},
    });
    expect(TERMINAL_RESERVATION_STATES).toEqual(["REFUNDED", "CONVERTED", "FORFEITED"]);
    expect(assertTransition("HELD", "REFUNDED")).toBe("REFUND");
    expect(assertTransition("HELD", "CONVERTED")).toBe("TRANSFER");
    expect(assertTransition("HELD", "FORFEITED")).toBe("FORFEIT");
    for (const end of TERMINAL_RESERVATION_STATES) {
      for (const to of ["HELD", "REFUNDED", "CONVERTED", "FORFEITED"] as const) {
        expect(() => assertTransition(end, to)).toThrow(IllegalReservationTransition);
      }
    }
    expect(() => assertTransition("CONVERTED", "REFUNDED")).toThrow("can no longer change");
  });

  it("a transition is dated now or as given, never in the future nor before the last change", () => {
    const now = new Date("2026-11-07T09:00:00Z");
    expect(transitionDate({ now })).toBe(now);
    expect(transitionDate({ occurredAt: "2026-11-05T10:00:00Z", lastChangedAt: day("2026-11-01"), now }).toISOString()).toBe("2026-11-05T10:00:00.000Z");
    expect(() => transitionDate({ occurredAt: "2026-11-09T10:00:00Z", now })).toThrow(ReservationRuleError);
    expect(() => transitionDate({ occurredAt: "2026-10-31", lastChangedAt: day("2026-11-01"), now })).toThrow("before the reservation's previous change");
    expect(() => transitionDate({ occurredAt: "not a date", now })).toThrow("not a valid date");
  });

  it("the deposit is a whole, positive amount in minor units (R10-D8), up to what its column holds", () => {
    expect(positiveMinor(1, "The holding deposit")).toBe(1);
    expect(positiveMinor("250000", "The holding deposit")).toBe(250000);
    expect(positiveMinor(2_147_483_647, "The holding deposit")).toBe(2_147_483_647);
    for (const big of [2_147_483_648, 99_999_999_99, "2147483648"]) {
      expect(() => positiveMinor(big, "The holding deposit")).toThrow("The holding deposit cannot be more than 21,474,836.47 (2,147,483,647 minor units)");
    }
    for (const bad of [0, -5, 1.5, "", null, undefined, "abc", NaN]) {
      expect(() => positiveMinor(bad, "The holding deposit")).toThrow("whole, positive amount");
    }
    expect(majorToMinor(400)).toBe(40_000);
    expect(majorToMinor(0.1 + 0.2)).toBe(30);
    expect(majorToMinor(null)).toBe(0);
    expect(majorToMinor(-5)).toBe(0);
  });
});

describe("today, in the Company's own zone (round 10 item G)", () => {
  it("reads the calendar day in Company.timezone, not UTC: 22:00Z on the 6th is already the 7th in Mogadishu", () => {
    expect(companyToday(new Date("2026-11-06T22:00:00Z"), "Africa/Mogadishu").toISOString()).toBe("2026-11-07T00:00:00.000Z");
    expect(companyToday(new Date("2026-11-06T22:00:00Z"), "UTC").toISOString()).toBe("2026-11-06T00:00:00.000Z");
    expect(companyToday(new Date("2026-11-07T03:00:00Z"), "America/New_York").toISOString()).toBe("2026-11-06T00:00:00.000Z");
  });
  it("a missing or unknown zone reads as Africa/Mogadishu", () => {
    expect(companyToday(new Date("2026-11-06T22:00:00Z"), null).toISOString()).toBe("2026-11-07T00:00:00.000Z");
    expect(companyToday(new Date("2026-11-06T22:00:00Z"), "Mars/Olympus").toISOString()).toBe("2026-11-07T00:00:00.000Z");
    expect(companyToday(new Date("2026-11-06T22:00:00Z"), "  ").toISOString()).toBe("2026-11-07T00:00:00.000Z");
  });
});

describe("the held dates (R10-D3; brief 15 C, R10-R1 (a): the move-in date)", () => {
  const today = day("2026-11-07");
  it("the hold-until date is required, a calendar date stored at UTC midnight, and not before today", () => {
    expect(parseHoldUntil("2026-11-30", today).toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(parseHoldUntil("2026-11-07", today).toISOString()).toBe("2026-11-07T00:00:00.000Z");
    expect(parseHoldUntil(new Date("2026-12-01T15:30:00Z"), today).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(() => parseHoldUntil(undefined, today)).toThrow("Give the date the unit is held until");
    expect(() => parseHoldUntil("", today)).toThrow("Give the date");
    expect(() => parseHoldUntil("2026-11-06", today)).toThrow("cannot be before today");
    expect(() => parseHoldUntil("2026-02-30", today)).toThrow("not a valid date");
    expect(() => parseHoldUntil("soon", today)).toThrow("not a valid date");
    expect(() => parseHoldUntil(42, today)).toThrow("not a valid date");
  });
  it("R10-R1 (a): the move-in date is required, not before today, and not after the hold-until date", () => {
    const both = parseHoldDates({ holdFrom: "2026-12-01", holdUntil: "2026-12-15" }, today);
    expect([both.holdFrom.toISOString(), both.holdUntil.toISOString()]).toEqual(["2026-12-01T00:00:00.000Z", "2026-12-15T00:00:00.000Z"]);
    expect(parseHoldDates({ holdFrom: "2026-11-07", holdUntil: "2026-11-07" }, today).holdFrom.toISOString()).toBe("2026-11-07T00:00:00.000Z");
    expect(() => parseHoldDates({ holdFrom: undefined, holdUntil: "2026-12-15" }, today)).toThrow("Give the move-in date the unit is held from");
    expect(() => parseHoldDates({ holdFrom: "2026-11-06", holdUntil: "2026-12-15" }, today)).toThrow("The move-in date cannot be before today");
    expect(() => parseHoldDates({ holdFrom: "2026-12-16", holdUntil: "2026-12-15" }, today)).toThrow("The hold-until date cannot be before the move-in date");
    expect(() => parseHoldDates({ holdFrom: "2026-13-01", holdUntil: "2026-12-15" }, today)).toThrow("The move-in date is not a valid date");
  });
  it("utcDayOf drops the time of day", () => {
    expect(utcDayOf(new Date("2026-11-07T23:59:59.999Z")).toISOString()).toBe("2026-11-07T00:00:00.000Z");
  });
});

describe("a Lease's days, and overlap (R10-R1 (a))", () => {
  it("a Lease runs to moveOutDate ?? endDate; with neither it is open-ended", () => {
    expect(leaseLastDay({ endDate: day("2026-12-31") })?.toISOString()).toBe("2026-12-31T00:00:00.000Z");
    expect(leaseLastDay({ endDate: day("2026-12-31"), moveOutDate: new Date("2026-11-20T15:00:00Z") })?.toISOString()).toBe("2026-11-20T00:00:00.000Z");
    expect(leaseLastDay({ endDate: null, moveOutDate: null })).toBeNull();
  });
  it("two day ranges overlap when they share a day, both ends inclusive; an open end runs for ever", () => {
    const hold = { from: day("2026-12-01"), to: day("2026-12-15") };
    expect(daysOverlap({ from: day("2026-01-01"), to: day("2026-11-30") }, hold)).toBe(false);
    expect(daysOverlap({ from: day("2026-01-01"), to: day("2026-12-01") }, hold)).toBe(true);
    expect(daysOverlap({ from: day("2026-12-15"), to: day("2027-01-31") }, hold)).toBe(true);
    expect(daysOverlap({ from: day("2026-12-16"), to: null }, hold)).toBe(false);
    expect(daysOverlap({ from: day("2026-01-01"), to: null }, hold)).toBe(true);
  });
});

describe("whether a hold is live, and what it refuses (R10-D2, D3 (b); brief 15 C, R10-R1 (a))", () => {
  const held = { state: "HELD", holdFrom: day("2026-11-20"), holdUntil: day("2026-11-30"), personId: "p1" };
  const today = day("2026-11-07");
  it("a HELD reservation holds the Unit through its hold-until day, then stops holding without changing state", () => {
    expect(isHoldLive(held, day("2026-11-07"))).toBe(true);
    expect(isHoldLive(held, day("2026-11-30"))).toBe(true);
    expect(isHoldLive(held, day("2026-12-01"))).toBe(false);
    for (const state of ["REFUNDED", "CONVERTED", "FORFEITED"]) expect(isHoldLive({ ...held, state }, day("2026-11-07"))).toBe(false);
  });
  it("refuses another person's lease whose days share a day with the held range, and nothing else", () => {
    const lease = (start: string, last: string | null, personIds: (string | null)[] = ["p2"]) => ({ startDate: day(start), lastDay: last ? day(last) : null, personIds });
    expect(holdRefusesLease(held, lease("2026-11-25", "2027-11-24"), today)).toBe(true);
    expect(holdRefusesLease(held, lease("2026-11-30", "2027-11-29"), today)).toBe(true);
    expect(holdRefusesLease(held, lease("2026-10-01", null, [null]), today)).toBe(true); // open-ended: always overlaps
    // the sitting tenant's lease that ends before the move-in date is not refused ...
    expect(holdRefusesLease(held, lease("2026-01-01", "2026-11-19"), today)).toBe(false);
    // ... and the same lease extended into the held range is
    expect(holdRefusesLease(held, lease("2026-01-01", "2026-11-20"), today)).toBe(true);
    // the reserving person's own lease is never refused by their hold
    expect(holdRefusesLease(held, lease("2026-11-25", null, ["p2", "p1"]), today)).toBe(false);
    // a lease that starts after the hold lapses
    expect(holdRefusesLease(held, lease("2026-12-01", "2027-11-30"), today)).toBe(false);
    // a lapsed hold refuses nothing; nor does a reservation that left HELD
    expect(holdRefusesLease(held, lease("2026-11-25", "2027-11-24"), day("2026-12-01"))).toBe(false);
    for (const state of ["REFUNDED", "CONVERTED", "FORFEITED"]) expect(holdRefusesLease({ ...held, state }, lease("2026-11-25", "2027-11-24"), today)).toBe(false);
  });
  it("the refusals name the dates and are 400 rule errors", () => {
    const err = new UnitHeldByReservation("r1", day("2026-11-20"), day("2026-11-30"));
    expect(err).toBeInstanceOf(ReservationRuleError);
    expect(err.statusCode).toBe(400);
    expect(err.message).toBe("The unit is reserved for someone else from 2026-11-20 until 2026-11-30; it is not available to another person on those dates");
    expect(new UnitLetOnHoldDates("l1", day("2026-11-30")).message).toBe("The unit is let until 2026-11-30; a reservation's move-in date must come after the current lease ends");
    expect(new UnitLetOnHoldDates("l1", null).message).toBe("The unit is let on a lease with no end date; give the lease an end date before reserving the unit");
    expect(new UnitLetOnHoldDates("l1", null)).toBeInstanceOf(ReservationRuleError);
  });
});

describe("what a conversion does with the holding deposit (R10-R4 (a))", () => {
  it("transfers up to the deposit due, refunds the excess, leaves a shortfall due; never more than was held", () => {
    expect(planConversion({ depositMinor: 50_000, depositDueMinor: 40_000 })).toEqual({ transferMinor: 40_000, excessMinor: 10_000, shortfallMinor: 0 });
    expect(planConversion({ depositMinor: 30_000, depositDueMinor: 40_000 })).toEqual({ transferMinor: 30_000, excessMinor: 0, shortfallMinor: 10_000 });
    expect(planConversion({ depositMinor: 40_000, depositDueMinor: 40_000 })).toEqual({ transferMinor: 40_000, excessMinor: 0, shortfallMinor: 0 });
    // a lease with no deposit due takes no transfer: the whole holding deposit is the excess
    expect(planConversion({ depositMinor: 50_000, depositDueMinor: 0 })).toEqual({ transferMinor: 0, excessMinor: 50_000, shortfallMinor: 0 });
    expect(planConversion({ depositMinor: 50_000, depositDueMinor: -10 })).toEqual({ transferMinor: 0, excessMinor: 50_000, shortfallMinor: 0 });
  });
});
