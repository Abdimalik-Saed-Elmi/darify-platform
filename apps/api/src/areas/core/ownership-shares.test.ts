import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { standingSharesWithDesignatedHolder, StandingShareError } from "@/areas/core/ownership-shares";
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
    const shares = src("src/areas/core/ownership-shares.ts");
    const apportion = src("src/utils/apportion.ts");
    const writer = src("src/areas/core/ownership.service.ts");
    expect(shares).not.toMatch(/from\s+["'][^"']*apportion["']/);
    expect(apportion).not.toMatch(/from\s+["'][^"']*ownership-shares["']/);
    expect(writer).toMatch(/from\s+["']@\/areas\/core\/ownership-shares["']/);
    expect(writer).not.toMatch(/from\s+["'][^"']*apportion["']/);
  });
});
