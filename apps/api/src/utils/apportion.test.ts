import { describe, expect, it } from "vitest";
import { ApportionError, apportionLargestRemainder, apportionLargestRemainderDetailed, type ApportionWeight } from "./apportion";

const w = (...pairs: [string, number][]): ApportionWeight[] => pairs.map(([key, weight]) => ({ key, weight }));
const sum = (xs: { amountMinor: number }[]) => xs.reduce((s, x) => s + x.amountMinor, 0);
const amounts = (xs: { key: string; amountMinor: number }[]) => Object.fromEntries(xs.map((x) => [x.key, x.amountMinor]));

describe("apportionLargestRemainder: sums exactly, by largest fractional part", () => {
  it("a budget not divisible by the owner count: 1000.00 over 7 equal owners", () => {
    const out = apportionLargestRemainder(100_000, w(["a", 1], ["b", 1], ["c", 1], ["d", 1], ["e", 1], ["f", 1], ["g", 1]));
    expect(sum(out)).toBe(100_000);
    // 100000 / 7 = 14285.714…: floors sum to 99995, so five cents left, one each to the first five in rotation order.
    expect(out.map((s) => s.amountMinor)).toEqual([14286, 14286, 14286, 14286, 14286, 14285, 14285]);
    expect(out.map((s) => s.residualMinor)).toEqual([1, 1, 1, 1, 1, 0, 0]);
  });

  it("three equal owners: 100.00 -> 33.34 / 33.33 / 33.33", () => {
    const out = apportionLargestRemainder(10_000, w(["a", 1], ["b", 1], ["c", 1]));
    expect(amounts(out)).toEqual({ a: 3334, b: 3333, c: 3333 });
    expect(sum(out)).toBe(10_000);
  });

  it("quotas 3333 / 3333 / 3334 bp of 1.00: the remainder goes to the largest fraction, not the first key", () => {
    // exact: 33.33, 33.33, 33.34 -> floors 33, 33, 33 (fractions .33 .33 .34); 1 cent to c.
    const out = apportionLargestRemainder(100, w(["a", 3333], ["b", 3333], ["c", 3334]));
    expect(amounts(out)).toEqual({ a: 33, b: 33, c: 34 });
    expect(out.find((s) => s.key === "c")!.residualMinor).toBe(1);
  });

  it("sevenths in basis points (1428 ×6 + 1432) of 999.99", () => {
    const weights = w(["u1", 1428], ["u2", 1428], ["u3", 1428], ["u4", 1428], ["u5", 1428], ["u6", 1428], ["u7", 1432]);
    expect(weights.reduce((s, x) => s + x.weight, 0)).toBe(10_000);
    const out = apportionLargestRemainder(99_999, weights);
    expect(sum(out)).toBe(99_999);
    // exact shares: 14279.8572 (×6) and 14319.8568: floors sum to 99_993, six cents left.
    // The six .8572 fractions beat u7's .8568, so u7 keeps its floor.
    expect(out.find((s) => s.key === "u7")).toEqual({ key: "u7", amountMinor: 14319, residualMinor: 0 });
    expect(out.filter((s) => s.residualMinor === 1).map((s) => s.key)).toEqual(["u1", "u2", "u3", "u4", "u5", "u6"]);
  });

  it("each share is within one cent of its exact share, and never below its floor", () => {
    const weights = w(["a", 1], ["b", 2], ["c", 3], ["d", 5], ["e", 8], ["f", 13]);
    for (const total of [0, 1, 7, 31, 1_000, 99_999, 123_457]) {
      const out = apportionLargestRemainder(total, weights);
      expect(sum(out)).toBe(total);
      for (const s of out) {
        const exact = (total * weights.find((x) => x.key === s.key)!.weight) / 32;
        expect(s.amountMinor).toBeGreaterThanOrEqual(Math.floor(exact));
        expect(s.amountMinor - exact).toBeLessThan(1);
        expect(s.amountMinor - s.residualMinor).toBe(Math.floor(exact));
      }
    }
  });

  it("one owner takes all of it, with no residual", () => {
    expect(apportionLargestRemainder(12_345, w(["only", 10_000]))).toEqual([{ key: "only", amountMinor: 12_345, residualMinor: 0 }]);
  });

  it("a zero budget: everyone 0, no residual", () => {
    const out = apportionLargestRemainderDetailed(0, w(["a", 1], ["b", 1]));
    expect(out.shares).toEqual([{ key: "a", amountMinor: 0, residualMinor: 0 }, { key: "b", amountMinor: 0, residualMinor: 0 }]);
    expect(out.residualKeys).toEqual([]);
  });

  it("a weight of 0 gets 0 and never takes a cent", () => {
    const out = apportionLargestRemainder(101, w(["a", 0], ["b", 1], ["c", 1]));
    expect(amounts(out)).toEqual({ a: 0, b: 51, c: 50 });
  });

  it("exact at sizes where floating point is not: 9 007 199 254 740 991 minor units by quota × share weights", () => {
    const out = apportionLargestRemainder(Number.MAX_SAFE_INTEGER, w(["a", 33_330_000], ["b", 33_330_000], ["c", 33_340_000]));
    expect(out.reduce((s, x) => s + BigInt(x.amountMinor), 0n)).toBe(BigInt(Number.MAX_SAFE_INTEGER));
  });

  it("the result does not depend on the order the weights are given in", () => {
    const a = apportionLargestRemainder(100, w(["x", 1], ["y", 1], ["z", 1]));
    const b = apportionLargestRemainder(100, w(["z", 1], ["x", 1], ["y", 1]));
    expect(amounts(a)).toEqual(amounts(b));
  });

  it("refuses what it cannot apportion exactly", () => {
    expect(() => apportionLargestRemainder(-1, w(["a", 1]))).toThrow(ApportionError);
    expect(() => apportionLargestRemainder(1.5, w(["a", 1]))).toThrow(ApportionError);
    expect(() => apportionLargestRemainder(1, w(["a", 0.5]))).toThrow(ApportionError);
    expect(() => apportionLargestRemainder(1, w(["a", 1], ["a", 1]))).toThrow(/Duplicate key/);
    expect(() => apportionLargestRemainder(1, w(["a", 0]))).toThrow(/every weight is 0/);
    expect(apportionLargestRemainder(0, [])).toEqual([]);
  });
});

describe("apportionLargestRemainder: tied cents rotate, from the recorded history", () => {
  it("three equal owners over six periods: the extra cent goes a, b, c, a, b, c", () => {
    let last: string[] | undefined;
    const takers: string[] = [];
    for (let p = 0; p < 6; p++) {
      const out = apportionLargestRemainderDetailed(10_000, w(["a", 1], ["b", 1], ["c", 1]), { lastResidualKeys: last });
      expect(sum(out.shares)).toBe(10_000);
      takers.push(...out.residualKeys);
      last = out.residualKeys;
    }
    expect(takers).toEqual(["a", "b", "c", "a", "b", "c"]);
  });

  it("several cents per period continue where the last period stopped", () => {
    // 5 owners, 3 cents left each period.
    const weights = w(["a", 1], ["b", 1], ["c", 1], ["d", 1], ["e", 1]);
    const p1 = apportionLargestRemainderDetailed(103, weights);
    expect(p1.residualKeys).toEqual(["a", "b", "c"]);
    const p2 = apportionLargestRemainderDetailed(103, weights, { lastResidualKeys: p1.residualKeys });
    expect(p2.residualKeys).toEqual(["d", "e", "a"]);
    const p3 = apportionLargestRemainderDetailed(103, weights, { lastResidualKeys: p2.residualKeys });
    expect(p3.residualKeys).toEqual(["b", "c", "d"]);
  });

  it("a last taker that has since left still sets the rotation point by its sort position", () => {
    const out = apportionLargestRemainderDetailed(100, w(["a", 1], ["c", 1], ["d", 1]), { lastResidualKeys: ["b"] });
    expect(out.residualKeys).toEqual(["c"]);
  });

  it("rotation only breaks ties: a larger fraction still wins", () => {
    const out = apportionLargestRemainderDetailed(100, w(["a", 3333], ["b", 3333], ["c", 3334]), { lastResidualKeys: ["c"] });
    expect(out.residualKeys).toEqual(["c"]);
  });
});
