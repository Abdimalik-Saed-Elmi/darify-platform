import { describe, expect, it } from "vitest";
import { exactSum } from "./exact-sum";

describe("exactSum (ticket 92)", () => {
  // NOT a claim about MongoDB: MongoDB's $sum is not always this value (ticket 92 review round,
  // scripts/m2/measure-92-mongo-sum-is-not-exact.mjs). This pins exactSum against exact arithmetic only.
  it("is the correctly rounded sum where left-to-right addition is not", () => {
    const tenths = Array.from({ length: 10 }, () => 0.1);
    expect(tenths.reduce((s, x) => s + x, 0)).not.toBe(1);
    expect(exactSum(tenths)).toBe(1);
    expect(exactSum([1e100, 1, -1e100])).toBe(1);
    expect(exactSum([1, 1e100, 1, -1e100])).toBe(2);
  });

  it("rounds a half-way exact sum the way the partials below it say (CPython's fsum cases)", () => {
    expect(exactSum([2 ** 53, -0.5, -(2 ** -54)])).toBe(2 ** 53 - 1);
    expect(exactSum([2 ** 53, 1, 2 ** -100])).toBe(2 ** 53 + 2);
    expect(exactSum([2 ** 53 + 10, 1, 2 ** -100])).toBe(2 ** 53 + 12);
    expect(exactSum([2 ** 53 - 4, 0.5, 2 ** -54])).toBe(2 ** 53 - 3);
  });

  it("gives the same answer in every order, where left-to-right addition does not", () => {
    // Cent amounts, as journal lines carry them; a fixed seed so the test is the same every run.
    let seed = 92;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const amounts = Array.from({ length: 400 }, () => Math.round(rand() * 5_000_00) / 100);
    const first = exactSum(amounts);
    const naive = new Set<number>();
    for (let k = 0; k < 50; k++) {
      const shuffled = [...amounts];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      expect(exactSum(shuffled)).toBe(first);
      naive.add(shuffled.reduce((s, x) => s + x, 0));
    }
    // The control: plain addition really is order-dependent on these amounts.
    expect(naive.size).toBeGreaterThan(1);
    // And the exact total is the cent total, computed in integers.
    const cents = amounts.reduce((s, x) => s + Math.round(x * 100), 0);
    expect(first).toBe(cents / 100);
  });

  it("answers 0 for nothing, never -0, and refuses a non-finite value", () => {
    expect(exactSum([])).toBe(0);
    expect(Object.is(exactSum([-0, -0]), 0)).toBe(true);
    expect(() => exactSum([1, Number.NaN])).toThrow(/not a finite number/);
  });

  it("refuses a total that is not finite, rather than answering NaN or Infinity", () => {
    // 1e308 + 1e308 overflows to Infinity inside the partials; the running total must not leak out.
    expect(() => exactSum([1e308, 1e308, -1e308])).toThrow(/not finite/);
    expect(() => exactSum([Number.MAX_VALUE, Number.MAX_VALUE])).toThrow(/not finite/);
  });
});
