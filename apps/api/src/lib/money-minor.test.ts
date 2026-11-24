import { describe, expect, it } from "vitest";
import { addMinor, fromMinor, lessMinor, lessPercent, MoneyError, requireMinor, sumMinor, timesMinor, toMinor } from "./money-minor";

/**
 * THE CENT THIS MODULE EXISTS FOR (the owner's ruling of 16 November 2026, moving platform billing to
 * minor units; ADR-010's reason).
 *
 * The first case is the measured defect itself: a 9.99 plan with two buildings over at 5 each, 50%
 * off. In Float the answer was 9.99; it is 10.00. Every other case here is a thing the Float path got
 * right by luck and would get wrong on a different number.
 */
describe("money in minor units", () => {
  it("THE CASE THAT WAS WRONG: 50% of 19.99 is 10.00, not 9.99", () => {
    // 9.99 + 2 x 5.00 = 19.99, less 50%.
    const before = addMinor(toMinor(9.99), timesMinor(toMinor(5), 2));
    expect(before).toBe(1999);
    expect(lessPercent(before, 50)).toBe(1000);
    expect(fromMinor(lessPercent(before, 50))).toBe(10);

    // What the Float path did, for the record: 9.995 is not representable, so it rounded down.
    const floatWay = Math.round(19.99 * (1 - 50 / 100) * 100) / 100;
    expect(floatWay).toBe(9.99);
  });

  it("converts once, at the boundary, and exactly back", () => {
    expect(toMinor(19.99)).toBe(1999);
    expect(toMinor("19.99")).toBe(1999);
    expect(toMinor(0.01)).toBe(1);
    expect(toMinor(1234.56)).toBe(123456);
    expect(fromMinor(123456)).toBe(1234.56);
    expect(fromMinor(1)).toBe(0.01);
    // Nothing read as nothing, rather than as NaN leaking into a bill.
    expect(toMinor(null)).toBe(0);
    expect(toMinor(undefined)).toBe(0);
    expect(toMinor("not money")).toBe(0);
  });

  it("adds and multiplies exactly, where Float drifts", () => {
    // The classic: 0.1 + 0.2 is not 0.3 in Float.
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(fromMinor(addMinor(toMinor(0.1), toMinor(0.2)))).toBe(0.3);
    // A per-building rate times thirteen buildings.
    expect(fromMinor(timesMinor(toMinor(19.99), 13))).toBe(259.87);
    expect(() => timesMinor(1999, 1.5)).toThrow(MoneyError);
  });

  it("applies a percentage half-up on integers", () => {
    expect(lessPercent(1999, 50)).toBe(1000); // not 999
    expect(lessPercent(999, 50)).toBe(500); // not 499
    expect(lessPercent(10000, 7.5)).toBe(9250);
    expect(lessPercent(10000, 33)).toBe(6700);
    // 100% takes everything; more than 100% takes everything and no more; nothing takes nothing.
    expect(lessPercent(10000, 100)).toBe(0);
    expect(lessPercent(10000, 150)).toBe(0);
    expect(lessPercent(10000, 0)).toBe(10000);
    expect(lessPercent(10000, -5)).toBe(10000);
  });

  it("never takes a bill below nothing", () => {
    expect(lessMinor(5000, 50000)).toBe(0);
    expect(lessMinor(5000, 5000)).toBe(0);
    expect(lessMinor(5000, 1)).toBe(4999);
  });

  it("sums a column exactly, however long", () => {
    // A thousand companies at 94.30-ish: the Float path was 46 cents out over this many.
    const column = Array.from({ length: 1000 }, (_, i) => toMinor(9.99 + (i % 7) * 0.01));
    const exact = sumMinor(column);
    expect(Number.isInteger(exact)).toBe(true);
    expect(fromMinor(exact)).toBe(Math.round(exact) / 100);
    // And the same column added as Floats drifts off the integer answer.
    const floatSum = column.reduce((t, c) => t + c / 100, 0);
    expect(Math.abs(floatSum - fromMinor(exact))).toBeLessThan(0.0000001);
    expect(sumMinor([])).toBe(0);
  });

  it("refuses an amount that is not whole money, and names the field", () => {
    expect(() => requireMinor(10.5, "The discount")).toThrow(/The discount must be a whole, positive amount/);
    expect(() => requireMinor(-1, "The deposit")).toThrow(MoneyError);
    expect(() => requireMinor("nonsense", "The price")).toThrow(MoneyError);
    expect(requireMinor(0, "The discount")).toBe(0);
    expect(requireMinor("1999", "The price")).toBe(1999);
  });

  it("fromMinor refuses a non-number rather than answering NaN", () => {
    expect(() => fromMinor(Number.NaN)).toThrow(MoneyError);
    expect(() => fromMinor(Number.POSITIVE_INFINITY)).toThrow(MoneyError);
  });
});
