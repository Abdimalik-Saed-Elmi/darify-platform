import { describe, expect, it } from "vitest";
import {
  assertTransition,
  canTransition,
  DEAL_STATES,
  DEAL_TRANSITIONS,
  DEPOSIT_HOLDING_STATES,
  IllegalDealTransition,
  listingMoveFor,
  minorToMajor,
  planReservation,
  positiveMinor,
  TERMINAL_DEAL_STATES,
  transitionDate,
  type DealState,
} from "./deal-rules";

describe("the Deal state machine", () => {
  it("allows exactly these moves, and nothing else", () => {
    const legal = DEAL_STATES.flatMap((from) => DEAL_STATES.filter((to) => canTransition(from, to)).map((to) => `${from}->${to}:${DEAL_TRANSITIONS[from][to]}`));
    expect(legal).toEqual([
      "LISTED->OFFER:NONE",
      "OFFER->RESERVATION:RECEIVE",
      "OFFER->WITHDRAWN:NONE",
      "RESERVATION->CLOSING:NONE",
      "RESERVATION->WITHDRAWN:REFUND",
      "RESERVATION->FALLEN_THROUGH:REFUND",
      "RESERVATION->FORFEITED:FORFEIT",
      "CLOSING->CLOSED:APPLY",
      "CLOSING->FALLEN_THROUGH:REFUND",
      "CLOSING->FORFEITED:FORFEIT",
    ]);
  });

  it("refuses every other pair with IllegalDealTransition", () => {
    let refused = 0;
    for (const from of DEAL_STATES)
      for (const to of DEAL_STATES) {
        if (canTransition(from, to)) continue;
        expect(() => assertTransition(from, to)).toThrow(IllegalDealTransition);
        refused++;
      }
    expect(refused).toBe(64 - 10);
  });

  it("terminal states have no way out; nothing returns to LISTED; no state moves to itself", () => {
    for (const s of TERMINAL_DEAL_STATES) expect(Object.keys(DEAL_TRANSITIONS[s])).toEqual([]);
    for (const s of DEAL_STATES) {
      expect(canTransition(s, "LISTED")).toBe(false);
      expect(canTransition(s, s)).toBe(false);
    }
  });

  it("only a deposit-holding state can refund, forfeit or apply, and forfeiture is the only exit that keeps the deposit from the buyer", () => {
    for (const from of DEAL_STATES)
      for (const [to, effect] of Object.entries(DEAL_TRANSITIONS[from]) as [DealState, string][]) {
        if (["REFUND", "FORFEIT", "APPLY"].includes(effect)) expect(DEPOSIT_HOLDING_STATES).toContain(from);
        if (effect === "FORFEIT") expect(to).toBe("FORFEITED");
        if (to === "FORFEITED") expect(effect).toBe("FORFEIT");
        if (to === "WITHDRAWN" || to === "FALLEN_THROUGH") expect(["NONE", "REFUND"]).toContain(effect);
      }
  });

  it("names the Listing move each transition makes", () => {
    const moves = DEAL_STATES.flatMap((from) => DEAL_STATES.filter((to) => canTransition(from, to)).map((to) => `${from}->${to}:${listingMoveFor(from, to)}`));
    expect(moves).toEqual([
      "LISTED->OFFER:null",
      "OFFER->RESERVATION:UNDER_OFFER",
      "OFFER->WITHDRAWN:null",
      "RESERVATION->CLOSING:null",
      "RESERVATION->WITHDRAWN:LISTED",
      "RESERVATION->FALLEN_THROUGH:LISTED",
      "RESERVATION->FORFEITED:LISTED",
      "CLOSING->CLOSED:SOLD",
      "CLOSING->FALLEN_THROUGH:LISTED",
      "CLOSING->FORFEITED:LISTED",
    ]);
  });

  it("says why a move is refused", () => {
    expect(() => assertTransition("CLOSED", "WITHDRAWN")).toThrow("The deal is closed and can no longer change");
    expect(() => assertTransition("OFFER", "CLOSED")).toThrow("A deal in offer cannot move to closed");
  });
});

describe("money and dates", () => {
  const now = new Date("2026-11-07T09:00:00Z");
  it("amounts are whole positive minor units", () => {
    expect(positiveMinor(2_500_000, "x")).toBe(2_500_000);
    expect(positiveMinor("125", "x")).toBe(125);
    for (const bad of [0, -1, 1.5, "12.50", "", null, undefined, Number.NaN, 2 ** 60]) expect(() => positiveMinor(bad, "The deposit")).toThrow(/whole, positive/);
  });
  it("minor -> major is exact to the cent", () => {
    expect(minorToMajor(1_234_567)).toBe(12345.67);
    expect(minorToMajor(1)).toBe(0.01);
    expect(minorToMajor(10)).toBe(0.1);
  });
  it("a deposit secures a price no smaller than itself; the agreed price defaults to the offer", () => {
    expect(planReservation({ depositMinor: 100, offerPriceMinor: 1000 })).toEqual({ depositMinor: 100, agreedPriceMinor: 1000 });
    expect(planReservation({ depositMinor: 1000, agreedPriceMinor: 1000, offerPriceMinor: 900 })).toEqual({ depositMinor: 1000, agreedPriceMinor: 1000 });
    expect(() => planReservation({ depositMinor: 1001, offerPriceMinor: 1000 })).toThrow(/more than the agreed price/);
  });
  it("a change is dated now by default, never in the future, never before the previous change", () => {
    expect(transitionDate({ now })).toEqual(now);
    expect(transitionDate({ occurredAt: "2026-11-01", now })).toEqual(new Date("2026-11-01"));
    expect(() => transitionDate({ occurredAt: "2026-11-09", now })).toThrow(/future/);
    expect(() => transitionDate({ occurredAt: "nope", now })).toThrow(/valid date/);
    expect(() => transitionDate({ occurredAt: "2026-10-01", lastChangedAt: new Date("2026-10-02"), now })).toThrow(/previous change/);
  });
});
