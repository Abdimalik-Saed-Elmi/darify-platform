import { describe, expect, it } from "vitest";
import {
  applyInOrder,
  applyOldestFirst,
  exactMinor,
  isOverpaymentRefused,
  orderOldestFirst,
  overApplied,
  overAppliedNoExemption,
} from "./payment-application";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
// Three periods' levies of 100.00 each, given out of order on purpose.
const LEVIES = [
  { key: "mar", owedMinor: 10000, dueDate: d("2026-03-05"), periodStart: d("2026-03-01") },
  { key: "jan", owedMinor: 10000, dueDate: d("2026-01-05"), periodStart: d("2026-01-01") },
  { key: "feb", owedMinor: 10000, dueDate: d("2026-02-05"), periodStart: d("2026-02-01") },
];

describe("applyOldestFirst (levies, integer minor units)", () => {
  it("a part payment across three periods pays the oldest first, each step numbered", () => {
    const r = applyOldestFirst(25050, LEVIES);
    expect(r.allocations).toEqual([
      { key: "jan", amountMinor: 10000, sequence: 1 },
      { key: "feb", amountMinor: 10000, sequence: 2 },
      { key: "mar", amountMinor: 5050, sequence: 3 },
    ]);
    expect(r).toMatchObject({ appliedMinor: 25050, overpaymentMinor: 0, owedMinor: 30000, fit: "PART" });
  });

  it("an exact payment settles all of them", () => {
    expect(applyOldestFirst(30000, LEVIES)).toMatchObject({ appliedMinor: 30000, overpaymentMinor: 0, fit: "EXACT" });
  });

  it("an overpayment returns the excess, not applied to any levy", () => {
    const r = applyOldestFirst(30001, LEVIES);
    expect(r).toMatchObject({ appliedMinor: 30000, overpaymentMinor: 1, fit: "OVER" });
    expect(r.allocations.map((a) => a.amountMinor)).toEqual([10000, 10000, 10000]);
  });

  it("skips settled levies and numbers only the levies it reaches", () => {
    const r = applyOldestFirst(500, [{ ...LEVIES[1], owedMinor: 0 }, LEVIES[2], LEVIES[0]]);
    expect(r.allocations).toEqual([{ key: "feb", amountMinor: 500, sequence: 1 }]);
  });

  it("with nothing owed, the whole payment is excess", () => {
    expect(applyOldestFirst(700, [])).toMatchObject({ allocations: [], overpaymentMinor: 700, owedMinor: 0, fit: "OVER" });
  });

  it("ties on due date break on period, then key, so the order is total", () => {
    const due = d("2026-01-31");
    const order = orderOldestFirst([
      { key: "b", owedMinor: 1, dueDate: due, periodStart: d("2026-01-01") },
      { key: "a", owedMinor: 1, dueDate: due, periodStart: d("2026-01-01") },
      { key: "z", owedMinor: 1, dueDate: due, periodStart: d("2025-12-01") },
    ]).map((i) => i.key);
    expect(order).toEqual(["z", "a", "b"]);
  });

  it("refuses fractions of a minor unit and non-positive amounts", () => {
    expect(() => applyOldestFirst(100.5, LEVIES)).toThrow(/whole number/);
    expect(() => applyOldestFirst(0, LEVIES)).toThrow(/more than zero/);
    expect(() => applyOldestFirst(100, [{ ...LEVIES[0], owedMinor: 0.5 }])).toThrow(/whole number/);
    expect(() => exactMinor(1.25)).toThrow();
  });
});

describe("the lifted rules PM calls", () => {
  it("applyInOrder with PM's round2 fills in order and leaves the remainder", () => {
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const r = applyInOrder(0.3, [{ key: "A", owed: 0.1 }, { key: "B", owed: 0.1 }], round2);
    expect(r).toEqual({ parts: [{ key: "A", amount: 0.1 }, { key: "B", amount: 0.1 }], left: 0.1 });
  });

  it("M1: an overpayment is refused unless the money is already taken", () => {
    expect(isOverpaymentRefused({ amount: 101, owed: 100, tolerance: 0, moneyAlreadyTaken: false })).toBe(true);
    expect(isOverpaymentRefused({ amount: 101, owed: 100, tolerance: 0, moneyAlreadyTaken: true })).toBe(false);
    expect(isOverpaymentRefused({ amount: 100, owed: 100, tolerance: 0, moneyAlreadyTaken: false })).toBe(false);
    expect(isOverpaymentRefused({ amount: 100.02, owed: 100, tolerance: 0.02, moneyAlreadyTaken: false })).toBe(false);
  });

  it("C5: the no-exemption check flags every over-applied item, the M1 exemption only the named one", () => {
    const items = [
      { key: "RENT", billed: 600, paid: 1200 },
      { key: "SECURITY_DEPOSIT", billed: 600, paid: 600 },
    ];
    expect(overAppliedNoExemption(items, 0.02).map((i) => i.key)).toEqual(["RENT"]);
    expect(overApplied(items, { tolerance: 0.02, exemptKey: "RENT" })).toEqual([]);
  });
});
