import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { standingSharesWithDesignatedHolder, StandingShareError } from "@/business/core/ownership-shares";
import { apportionLargestRemainderDetailed } from "@/utils/apportion";

/** Brief 9 B1, D8 (R6-C-1): the standing-share rule, and its separation from the levy rotation. */
const bp = (set: Array<[string, number]>, holder: string) => standingSharesWithDesignatedHolder(set.map(([key, parts]) => ({ key, parts })), holder).map((s) => [s.key, s.basisPoints]);

describe("standing Owner's Shares: largest remainder, ties to the recorded holder (ADR-004 as amended)", () => {
  it("three siblings: whoever is designated carries the extra basis point, always", () => {
    expect(bp([["a", 1], ["b", 1], ["c", 1]], "a")).toEqual([["a", 3334], ["b", 3333], ["c", 3333]]);
    expect(bp([["a", 1], ["b", 1], ["c", 1]], "b")).toEqual([["a", 3333], ["b", 3334], ["c", 3333]]);
    expect(bp([["a", 1], ["b", 1], ["c", 1]], "c")).toEqual([["a", 3333], ["b", 3333], ["c", 3334]]);
    // Called again (another statement, another period) it gives the same answer: nothing rotates.
    for (let i = 0; i < 5; i += 1) expect(bp([["a", 1], ["b", 1], ["c", 1]], "b")).toEqual([["a", 3333], ["b", 3334], ["c", 3333]]);
  });

  it("no tie: the largest remainder takes the leftover whoever is designated", () => {
    expect(bp([["a", 2], ["b", 1]], "b")).toEqual([["a", 6667], ["b", 3333]]);
    expect(bp([["a", 1], ["b", 1]], "b")).toEqual([["a", 5000], ["b", 5000]]);
  });

  it("several leftovers among many tied Owners: the holder first, then by key; always sums to 10000", () => {
    const six = bp([["f", 1], ["e", 1], ["d", 1], ["c", 1], ["b", 1], ["a", 1]], "e");
    expect(six).toEqual([["f", 1666], ["e", 1667], ["d", 1666], ["c", 1667], ["b", 1667], ["a", 1667]]);
    for (const n of [2, 3, 6, 7, 9, 11, 13]) {
      const set = Array.from({ length: n }, (_, i): [string, number] => [`k${i}`, i + 1]);
      expect(bp(set, "k0").reduce((s, [, v]) => s + (v as number), 0)).toBe(10000);
    }
  });

  it("THE DIVISOR IS EXACT PAST 2^53: parts whose sum no float holds are still split on the true sum, and nobody is marked for a point that was never left over", () => {
    // Why this is pinned HERE and not only from the quota tool's tests: nothing bounds `parts` from
    // above (the handover door takes any positive integer), so this function is the only thing that
    // makes the sum exact, for every caller it has or will have.
    //
    // Eleven parts, each a safe integer; their sum is odd and past 2^53, so as floats they add up to
    // one too many. The first is exactly 16 / 10000 of the true sum: 16 basis points, nothing over.
    const parts = [15152513373643, 934345246553000, 974984318017000, 928747111558000, 934978033304000, 961318913698000, 972799583673000, 963335677385000, 907114130258000, 955237468779000, 922307861928232];
    const exact = parts.reduce((n, p) => n + BigInt(p), 0n);
    const asFloats = BigInt(parts.reduce((n, p) => n + p, 0));
    expect(parts.every((p) => Number.isSafeInteger(p))).toBe(true);
    expect(exact > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
    // The trap, shown: the float sum does not throw and is not the sum.
    expect(asFloats - exact).toBe(1n);
    expect((10_000n * BigInt(parts[0])) % exact).toBe(0n);

    const set = parts.map((p, i) => ({ key: `k${String(i).padStart(2, "0")}`, parts: p }));
    const shares = standingSharesWithDesignatedHolder(set, "k00");
    // This test's own arithmetic, on the true sum.
    const floors = parts.map((p) => Number((10_000n * BigInt(p)) / exact));
    const left = 10_000 - floors.reduce((n, f) => n + f, 0);
    expect(left).toBe(5);
    expect(shares.reduce((n, s) => n + s.basisPoints, 0)).toBe(10_000);
    expect(shares.map((s) => s.basisPoints - (s.residual ? 1 : 0))).toEqual(floors);
    // WHO IS NAMED: exactly as many as points were left - five, where the float divisor named six -
    // and never the holder of the exact share, though it is the designated holder.
    expect(shares.filter((s) => s.residual)).toHaveLength(5);
    expect(shares[0]).toMatchObject({ basisPoints: 16, residual: false });
  });

  it("refuses a holder outside the set, bad parts and duplicates", () => {
    expect(() => bp([["a", 1], ["b", 1]], "z")).toThrow(StandingShareError);
    expect(() => bp([["a", 0], ["b", 1]], "a")).toThrow(/parts/);
    expect(() => bp([["a", 1], ["a", 1]], "a")).toThrow(/twice/);
  });

  it("the levy rotation is a different rule: same thirds, its tie moves with the history, the standing share does not", () => {
    const w = [{ key: "a", weight: 1 }, { key: "b", weight: 1 }, { key: "c", weight: 1 }];
    const p1 = apportionLargestRemainderDetailed(10000, w);
    const p2 = apportionLargestRemainderDetailed(10000, w, { lastResidualKeys: p1.residualKeys });
    expect(p1.residualKeys).not.toEqual(p2.residualKeys);
  });

  it("the two rules never share a code path: neither file imports the other, and core's Ownership writer uses only the standing rule", () => {
    const src = (f: string) => readFileSync(path.resolve(__dirname, "..", "..", "..", f), "utf8");
    const shares = src("src/business/core/ownership-shares.ts");
    const apportion = src("src/utils/apportion.ts");
    const writer = src("src/business/core/ownership.service.ts");
    expect(shares).not.toMatch(/from\s+["'][^"']*apportion["']/);
    expect(apportion).not.toMatch(/from\s+["'][^"']*ownership-shares["']/);
    expect(writer).toMatch(/from\s+["']@\/business\/core\/ownership-shares["']/);
    expect(writer).not.toMatch(/from\s+["'][^"']*apportion["']/);
  });
});
