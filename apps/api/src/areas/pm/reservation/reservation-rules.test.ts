import { describe, expect, it } from "vitest";
import {
  assertTransition,
  companyToday,
  holdRefusesLease,
  IllegalReservationTransition,
  isHoldLive,
  parseHoldUntil,
  positiveMinor,
  ReservationRuleError,
  RESERVATION_TRANSITIONS,
  transitionDate,
  UnitHeldByReservation,
  utcDayOf,
} from "./reservation-rules";

const day = (d: string) => new Date(`${d}T00:00:00Z`);

describe("the reservation state machine (brief 14 D)", () => {
  it("has exactly one move: HELD -> REFUNDED, which refunds; conversion and forfeit do not exist yet (R10-D6, D7)", () => {
    expect(RESERVATION_TRANSITIONS).toEqual({ HELD: { REFUNDED: "REFUND" }, REFUNDED: {} });
    expect(assertTransition("HELD", "REFUNDED")).toBe("REFUND");
    expect(() => assertTransition("REFUNDED", "HELD")).toThrow(IllegalReservationTransition);
    expect(() => assertTransition("REFUNDED", "HELD")).toThrow("can no longer change");
  });

  it("a transition is dated now or as given, never in the future nor before the last change", () => {
    const now = new Date("2026-11-07T09:00:00Z");
    expect(transitionDate({ now })).toBe(now);
    expect(transitionDate({ occurredAt: "2026-11-05T10:00:00Z", lastChangedAt: day("2026-11-01"), now }).toISOString()).toBe("2026-11-05T10:00:00.000Z");
    expect(() => transitionDate({ occurredAt: "2026-11-09T10:00:00Z", now })).toThrow(ReservationRuleError);
    expect(() => transitionDate({ occurredAt: "2026-10-31", lastChangedAt: day("2026-11-01"), now })).toThrow("before the reservation's previous change");
    expect(() => transitionDate({ occurredAt: "not a date", now })).toThrow("not a valid date");
  });

  it("the deposit is a whole, positive amount in minor units (R10-D8), with no upper limit", () => {
    expect(positiveMinor(1, "The holding deposit")).toBe(1);
    expect(positiveMinor("250000", "The holding deposit")).toBe(250000);
    expect(positiveMinor(99_999_999_99, "The holding deposit")).toBe(99_999_999_99);
    for (const bad of [0, -5, 1.5, "", null, undefined, "abc", NaN]) {
      expect(() => positiveMinor(bad, "The holding deposit")).toThrow("whole, positive amount");
    }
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

describe("the hold-until date (R10-D3)", () => {
  const today = day("2026-11-07");
  it("is required, a calendar date stored at UTC midnight, and not before today", () => {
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
  it("utcDayOf drops the time of day", () => {
    expect(utcDayOf(new Date("2026-11-07T23:59:59.999Z")).toISOString()).toBe("2026-11-07T00:00:00.000Z");
  });
});

describe("whether a hold is live, and what it refuses (R10-D2, D3 (b))", () => {
  const held = { state: "HELD", holdUntil: day("2026-11-30"), personId: "p1" };
  it("a HELD reservation holds the Unit through its hold-until day, then stops holding without changing state", () => {
    expect(isHoldLive(held, day("2026-11-07"))).toBe(true);
    expect(isHoldLive(held, day("2026-11-30"))).toBe(true);
    expect(isHoldLive(held, day("2026-12-01"))).toBe(false);
    expect(isHoldLive({ ...held, state: "REFUNDED" }, day("2026-11-07"))).toBe(false);
  });
  it("refuses another person's lease that starts on or before the hold-until day, and nothing else", () => {
    const today = day("2026-11-07");
    expect(holdRefusesLease(held, { startDate: day("2026-11-15"), personIds: ["p2"] }, today)).toBe(true);
    expect(holdRefusesLease(held, { startDate: day("2026-11-30"), personIds: ["p2"] }, today)).toBe(true);
    expect(holdRefusesLease(held, { startDate: day("2026-10-01"), personIds: [null] }, today)).toBe(true);
    // the reserving person's own lease is never refused by their hold
    expect(holdRefusesLease(held, { startDate: day("2026-11-15"), personIds: ["p2", "p1"] }, today)).toBe(false);
    // a lease that starts after the hold lapses
    expect(holdRefusesLease(held, { startDate: day("2026-12-01"), personIds: ["p2"] }, today)).toBe(false);
    // a lapsed hold refuses nothing
    expect(holdRefusesLease(held, { startDate: day("2026-11-15"), personIds: ["p2"] }, day("2026-12-01"))).toBe(false);
    // a refunded reservation refuses nothing
    expect(holdRefusesLease({ ...held, state: "REFUNDED" }, { startDate: day("2026-11-15"), personIds: ["p2"] }, today)).toBe(false);
  });
  it("the refusal names the date and is a 400 rule error", () => {
    const err = new UnitHeldByReservation("r1", day("2026-11-30"));
    expect(err).toBeInstanceOf(ReservationRuleError);
    expect(err.statusCode).toBe(400);
    expect(err.message).toBe("The unit is reserved for someone else until 2026-11-30; the lease is not available to another person before then");
  });
});
