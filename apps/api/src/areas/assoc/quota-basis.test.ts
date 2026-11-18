import { describe, expect, it } from "vitest";
import { computeQuotaSchedule, QuotaBasisError, quotaBasisFailures, type QuotaBasisUnit } from "./quota-basis";
import { QUOTA_WHOLE, quotaLeftoverPoints, quotaScheduleFailures } from "./quota-rules";

/**
 * The quota tool, stage one (the owner, 18 November 2026): the pure computation.
 *
 * Every case here asserts the FIGURES, not only the sum: a sum of 10000 is what every wrong
 * apportionment also produces once somebody is handed the difference.
 */

const u = (id: string, input?: number | null): QuotaBasisUnit => ({ unitId: id, input });
const points = (basis: "AREA" | "EQUAL" | "VALUE", units: QuotaBasisUnit[]) => computeQuotaSchedule(basis, units).quotas.map((q) => q.basisPoints);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const refusal = (run: () => unknown): string[] => {
  try {
    run();
  } catch (error) {
    if (error instanceof QuotaBasisError) return error.failures;
    throw error;
  }
  throw new Error("expected a QuotaBasisError and nothing was thrown");
};

describe("EQUAL: every Unit the same", () => {
  it("HIS 3-UNIT CASE still works: three equal units are 3333 x 3 = 9999, one point, and ONE row carries it", () => {
    const s = computeQuotaSchedule("EQUAL", [u("a"), u("b"), u("c")]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([3334, 3333, 3333]);
    expect(sum(s.quotas.map((q) => q.basisPoints))).toBe(10_000);
    expect(s.remainder).toEqual({ unitIds: ["a"], points: 1 });
    expect(s.quotas.filter((q) => q.tookRemainder).map((q) => q.unitId)).toEqual(["a"]);
    expect(s.quotas.map((q) => q.basisInputThousandths)).toEqual([1000, 1000, 1000]);
  });

  it("four equal units divide exactly: nobody took anything, and the schedule says so", () => {
    const s = computeQuotaSchedule("EQUAL", [u("a"), u("b"), u("c"), u("d")]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([2500, 2500, 2500, 2500]);
    expect(s.remainder).toBeNull();
    expect(s.quotas.some((q) => q.tookRemainder)).toBe(false);
  });

  it("seven equal units: 1428 each leaves 4, and FOUR rows carry a point, the first four in the order given (never all 4 to one)", () => {
    const s = computeQuotaSchedule("EQUAL", ["a", "b", "c", "d", "e", "f", "g"].map((id) => u(id)));
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([1429, 1429, 1429, 1429, 1428, 1428, 1428]);
    expect(sum(s.quotas.map((q) => q.basisPoints))).toBe(10_000);
    expect(s.remainder).toEqual({ unitIds: ["a", "b", "c", "d"], points: 4 });
    expect(s.quotas.map((q) => q.tookRemainder)).toEqual([true, true, true, true, false, false, false]);
  });

  it("HIS 70-UNIT CASE: 10000 / 70 = 142 each, 60 left; sixty rows carry a point, the shares are 143 and 142, and the worst gap between two owners is ONE basis point", () => {
    const ids = Array.from({ length: 70 }, (_, i) => `u${String(i + 1).padStart(2, "0")}`);
    const s = computeQuotaSchedule("EQUAL", ids.map((id) => u(id)));
    const got = s.quotas.map((q) => q.basisPoints);
    expect(sum(got)).toBe(10_000);
    expect([...new Set(got)].sort()).toEqual([142, 143]);
    expect(got.filter((p) => p === 143)).toHaveLength(60);
    expect(got.filter((p) => p === 142)).toHaveLength(10);
    // The number the ruling is about. It was 60 (202 beside 142: 42% more levy than an identical neighbour).
    expect(Math.max(...got) - Math.min(...got)).toBe(1);
    expect(s.quotas.filter((q) => q.tookRemainder)).toHaveLength(60);
    expect(s.remainder).toEqual({ unitIds: ids.slice(0, 60), points: 60 });
    // A row carries the flag exactly when it carries the point.
    expect(s.quotas.map((q) => q.tookRemainder)).toEqual(got.map((p) => p === 143));
  });

  it("THE TIE-BREAK IS THE ORDER GIVEN, and nothing else: the same seven ids in another order hand the points to the first four of THAT order", () => {
    // The ids are chosen so that sorting them as text (the core function's own last tie-break, were it
    // handed ids as keys) would pick a, b, c, d whatever the order: the order given must win.
    const s = computeQuotaSchedule("EQUAL", ["g", "f", "e", "d", "c", "b", "a"].map((id) => u(id)));
    expect(s.remainder).toEqual({ unitIds: ["g", "f", "e", "d"], points: 4 });
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([1429, 1429, 1429, 1429, 1428, 1428, 1428]);
  });

  it("ELEVEN or more Units: position 10 does not jump ahead of position 2 (the keys are padded, so text order is position order)", () => {
    // 13 equal Units: 769 each, 3 left. As unpadded text "10" < "2", which would give the points to positions 0, 1 and 10.
    const s = computeQuotaSchedule("EQUAL", Array.from({ length: 13 }, (_, i) => u(`p${i}`)));
    expect(s.remainder).toEqual({ unitIds: ["p0", "p1", "p2"], points: 3 });
    expect(sum(s.quotas.map((q) => q.basisPoints))).toBe(10_000);
  });

  it("a number typed beside an equal share is ignored by the arithmetic", () => {
    expect(points("EQUAL", [u("a", 900), u("b", 1)])).toEqual([5000, 5000]);
  });

  it("one Unit takes everything, with no remainder to name", () => {
    const s = computeQuotaSchedule("EQUAL", [u("only")]);
    expect(s.quotas).toEqual([{ unitId: "only", basisPoints: 10_000, basisInputThousandths: 1000, tookRemainder: false }]);
    expect(s.remainder).toBeNull();
  });
});

describe("AREA: each Unit's size over the total", () => {
  it("sizes that divide exactly", () => {
    const s = computeQuotaSchedule("AREA", [u("a", 50), u("b", 30), u("c", 20)]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([5000, 3000, 2000]);
    expect(s.remainder).toBeNull();
    expect(s.quotas.map((q) => q.basisInputThousandths)).toEqual([50_000, 30_000, 20_000]);
  });

  it("units of 1 and 2: 3333.33 and 6666.67 leave one point, and the LARGEST FRACTIONAL PART takes it though it is second", () => {
    const s = computeQuotaSchedule("AREA", [u("small", 1), u("large", 2)]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([3333, 6667]);
    expect(s.remainder).toEqual({ unitIds: ["large"], points: 1 });
    expect(s.quotas.map((q) => q.tookRemainder)).toEqual([false, true]);
  });

  it("the point goes to the largest FRACTIONAL PART, not to the largest Unit: 33 beside two of 70", () => {
    // 33, 70, 70 of 173: 1907.51, 4046.24, 4046.24 -> floors 1907, 4046, 4046 = 9999. The smallest
    // Unit is the one nearest its next point, so it takes it. (Under the old rule the first 70 did.)
    const s = computeQuotaSchedule("AREA", [u("small", 33), u("first-large", 70), u("second-large", 70)]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([1908, 4046, 4046]);
    expect(s.remainder).toEqual({ unitIds: ["small"], points: 1 });
  });

  it("equal fractional parts among UNEQUAL Units: the tie is broken by the order given, not by size", () => {
    // 1, 1, 4 of 6: 1666.67, 1666.67, 6666.67 -> floors 9998, two points, three Units with the same
    // fraction. The first two in the order given take them, and the largest Unit, last, does not.
    const s = computeQuotaSchedule("AREA", [u("a", 1), u("b", 1), u("big", 4)]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([1667, 1667, 6666]);
    expect(s.remainder).toEqual({ unitIds: ["a", "b"], points: 2 });
    const t = computeQuotaSchedule("AREA", [u("big", 4), u("b", 1), u("a", 1)]);
    expect(t.quotas.map((q) => q.basisPoints)).toEqual([6667, 1667, 1666]);
    expect(t.remainder).toEqual({ unitIds: ["big", "b"], points: 2 });
  });

  it("fractional sizes are scaled to whole numbers before apportioning (85.5 and 120.75 square metres)", () => {
    // 85500 and 120750 of 206250: 4145.45.. and 5854.54..
    const s = computeQuotaSchedule("AREA", [u("a", 85.5), u("b", 120.75)]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([4145, 5855]);
    expect(s.remainder).toEqual({ unitIds: ["b"], points: 1 });
    expect(s.quotas.map((q) => q.basisInputThousandths)).toEqual([85_500, 120_750]);
  });

  it("a float that is not exact in binary (0.1 + 0.2) does not leak into the figures", () => {
    expect(points("AREA", [u("a", 0.1 + 0.2), u("b", 0.3)])).toEqual([5000, 5000]);
  });

  it("REFUSED BY NAME: a Unit with no size, and nothing is computed for the others", () => {
    const label = (id: string) => ({ a: "101", b: "102", c: "103" })[id] ?? id;
    const failures = refusal(() => computeQuotaSchedule("AREA", [u("a", 80), u("b", null), u("c", undefined)], label));
    expect(failures).toEqual([
      "Unit 102 has no size recorded, so its share by area cannot be worked out. Record its size, or choose another basis.",
      "Unit 103 has no size recorded, so its share by area cannot be worked out. Record its size, or choose another basis.",
    ]);
  });

  it("a size of zero or below is refused by name, never counted as a share of nothing", () => {
    expect(refusal(() => computeQuotaSchedule("AREA", [u("a", 80), u("b", 0)]))).toEqual(["Unit b's size must be more than zero."]);
    expect(refusal(() => computeQuotaSchedule("AREA", [u("a", 80), u("b", -80)]))).toEqual(["Unit b's size must be more than zero."]);
    expect(refusal(() => computeQuotaSchedule("AREA", [u("a", 80), u("b", Number.NaN)]))).toEqual(["Unit b's size must be more than zero."]);
  });
});

describe("VALUE: the numbers a person typed", () => {
  it("values in proportion, with the point to the largest fractional part (here the LEAST valuable Unit)", () => {
    // 250000, 175000, 90000 of 515000: 4854.36, 3398.05, 1747.57 -> floors 4854, 3398, 1747 = 9999.
    const s = computeQuotaSchedule("VALUE", [u("a", 250_000), u("b", 175_000), u("c", 90_000)]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([4854, 3398, 1748]);
    expect(s.remainder).toEqual({ unitIds: ["c"], points: 1 });
    expect(s.quotas.map((q) => q.basisInputThousandths)).toEqual([250_000_000, 175_000_000, 90_000_000]);
  });

  it("REFUSED: a non-positive value, by name", () => {
    expect(refusal(() => computeQuotaSchedule("VALUE", [u("a", 100), u("b", 0)]))).toEqual(["Unit b's value must be more than zero."]);
    expect(refusal(() => computeQuotaSchedule("VALUE", [u("a", 100), u("b", -100)]))).toEqual(["Unit b's value must be more than zero."]);
  });

  it("REFUSED: a Unit with no value typed, by name", () => {
    expect(refusal(() => computeQuotaSchedule("VALUE", [u("a", 100), u("b")]))).toEqual(["Unit b has no value. Type a value for every Unit, or choose another basis."]);
  });

  it("a negative value does not buy a balanced schedule: -2000 beside 12000 is refused, not summed", () => {
    expect(quotaBasisFailures("VALUE", [u("a", -2000), u("b", 12_000)])).toEqual(["Unit a's value must be more than zero."]);
  });
});

describe("the schedule as a whole", () => {
  it("an empty schedule and a Unit named twice are refused", () => {
    expect(refusal(() => computeQuotaSchedule("EQUAL", []))).toEqual(["An Association's quota schedule needs at least one Unit."]);
    expect(refusal(() => computeQuotaSchedule("EQUAL", [u("a"), u("a")]))).toEqual(["Unit a is on the schedule twice. Give it one line."]);
  });

  it("many Units (1 to 97 on each basis): always exactly 10000, every Unit holds its floor or its floor plus ONE, as many rows are marked as points were left, and no unmarked Unit had a larger fractional part than a marked one", () => {
    // A fixed sequence, so a failure can be re-run: sizes from 20.000 to 219.999, three decimals.
    let seed = 20261118;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return 20 + (seed % 200_000) / 1000;
    };
    for (const basis of ["AREA", "VALUE", "EQUAL"] as const) {
      for (let n = 1; n <= 97; n += 1) {
        const units = Array.from({ length: n }, (_, i) => u(`u${i}`, next()));
        const s = computeQuotaSchedule(basis, units);
        const got = s.quotas.map((q) => q.basisPoints);
        expect(sum(got), `${basis} ${n}`).toBe(QUOTA_WHOLE);
        expect(got.every((p) => Number.isInteger(p)), `${basis} ${n}`).toBe(true);

        // This test's own arithmetic, in BigInt, from the inputs: nothing here calls what is under test.
        const weight = (i: number) => BigInt(basis === "EQUAL" ? 1000 : Math.round((units[i].input as number) * 1000));
        const total = units.reduce((t, _, i) => t + weight(i), 0n);
        const floor = (i: number) => Number((10_000n * weight(i)) / total);
        const fraction = (i: number) => (10_000n * weight(i)) % total;
        const left = QUOTA_WHOLE - sum(units.map((_, i) => floor(i)));
        expect(left, `${basis} ${n}`).toBeLessThan(n);

        const marked = s.quotas.map((q, i) => (q.tookRemainder ? i : -1)).filter((i) => i >= 0);
        expect(marked.length, `${basis} ${n}`).toBe(left);
        expect(s.remainder, `${basis} ${n}`).toEqual(left ? { unitIds: marked.map((i) => units[i].unitId), points: left } : null);
        expect(got, `${basis} ${n}`).toEqual(s.quotas.map((q, i) => floor(i) + (q.tookRemainder ? 1 : 0)));
        // LARGEST remainder, ties by the order given: against every marked Unit, an unmarked one has a
        // smaller fractional part, or the same one and a later place. (Collected and asserted once a
        // schedule: 97 x 97 assertions a schedule made this the slowest test in the area.)
        const fractions = units.map((_, i) => fraction(i));
        const passedOver: string[] = [];
        for (const m of marked) {
          for (let i = 0; i < n; i += 1) {
            if (s.quotas[i].tookRemainder) continue;
            if (!(fractions[i] < fractions[m] || (fractions[i] === fractions[m] && i > m))) passedOver.push(`unit ${i} for unit ${m}`);
          }
        }
        expect(passedOver, `${basis} ${n}`).toEqual([]);
        // And the post-write check's own count agrees with the points handed out.
        expect(quotaLeftoverPoints(units.map((_, i) => weight(i))), `${basis} ${n}`).toBe(left);
      }
    }
  });

  it("WHAT IS KEPT IS A WHOLE NUMBER, and the schedule can be re-derived from it alone (ADR-010: no float is stored)", () => {
    // Inputs chosen to be awkward as floats: 0.1 + 0.2, a value with cents, a size with three decimals.
    const s = computeQuotaSchedule("VALUE", [u("a", 0.1 + 0.2), u("b", 149_999.99), u("c", 61.237)]);
    const kept = s.quotas.map((q) => q.basisInputThousandths);
    expect(kept).toEqual([300, 149_999_990, 61_237]);
    expect(kept.every((n) => Number.isSafeInteger(n))).toBe(true);
    // The audit's arithmetic, from the kept integers and the marked rows, and nothing else: the floor, plus one point where marked.
    const total = kept.reduce((x, y) => x + y, 0);
    const rederived = s.quotas.map((q) => Math.floor((QUOTA_WHOLE * q.basisInputThousandths) / total) + (q.tookRemainder ? 1 : 0));
    expect(rederived).toEqual(s.quotas.map((q) => q.basisPoints));
    expect(sum(rederived)).toBe(10_000);
  });

  it("the sum of the weights may pass 2^53 and the split is still exact: the divisor is summed in BigInt, never as a float", () => {
    // Eleven Units whose weights are each a safe integer and whose SUM is odd and past 2^53, so no float
    // holds it (added as floats it comes out one too large). The first Unit is exactly 16 / 10000 of
    // that sum: it holds 16 points with no fractional part, and must not be marked. With the divisor
    // one too large its floor is 15 and a "leftover" point is invented to hand back to it - the same
    // 16, with a flag saying it took what nobody dropped, which the post-write count then refuses.
    const weights = [15152513373643, 934345246553000, 974984318017000, 928747111558000, 934978033304000, 961318913698000, 972799583673000, 963335677385000, 907114130258000, 955237468779000, 922307861928232];
    const s = computeQuotaSchedule("VALUE", weights.map((w, i) => u(`v${i}`, w / 1000)));
    expect(s.quotas.map((q) => q.basisInputThousandths)).toEqual(weights);
    const kept = weights.map((w) => BigInt(w));
    const total = kept.reduce((x, y) => x + y, 0n);
    expect(total > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(BigInt(weights.reduce((x, y) => x + y, 0)) === total, "the case must be one a float sum gets wrong").toBe(false);
    expect((10_000n * kept[0]) % total).toBe(0n);
    const floors = kept.map((k) => Number((10_000n * k) / total));
    expect(s.quotas[0]).toMatchObject({ basisPoints: 16, tookRemainder: false });
    expect(s.quotas.map((q) => q.basisPoints - (q.tookRemainder ? 1 : 0))).toEqual(floors);
    expect(sum(s.quotas.map((q) => q.basisPoints))).toBe(10_000);
    expect(s.quotas.filter((q) => q.tookRemainder)).toHaveLength(quotaLeftoverPoints(kept));
  });

  it("57,000,000 (a flat in Somali shillings) is far past the old 32-bit ceiling and computes like any other figure", () => {
    const s = computeQuotaSchedule("VALUE", [u("a", 57_000_000), u("b", 85_500_000), u("c", 42_750_000)]);
    const kept = s.quotas.map((q) => q.basisInputThousandths);
    expect(kept).toEqual([57_000_000_000, 85_500_000_000, 42_750_000_000]);
    expect(kept.every((n) => n > 2_147_483_647 && Number.isSafeInteger(n))).toBe(true);
    // 57 : 85.5 : 42.75 of 185.25 = 3076.92, 4615.38, 2307.69 -> floors 3076, 4615, 2307 = 9998. Two
    // points, to the two largest fractional parts (.92 and .69), one each - not both to the largest Unit.
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([3077, 4615, 2308]);
    expect(s.remainder).toEqual({ unitIds: ["a", "c"], points: 2 });
  });

  it("WHERE THE LINE IS: 1,000,000,000,000 is accepted and the next whole figure above it is refused by name", () => {
    // The case below (5e15) is refused under almost any ceiling, so it says nothing about where the
    // ceiling is. This does: at the line the thousandths are 1e15, still exact; the read side's
    // `keptForJson` depends on that line holding (2^53 is about 9.007e15).
    const atTheLine = computeQuotaSchedule("VALUE", [u("a", 1e12), u("b", 1e12)]);
    expect(atTheLine.quotas.map((q) => q.basisInputThousandths)).toEqual([1e15, 1e15]);
    expect(atTheLine.quotas.every((q) => Number.isSafeInteger(q.basisInputThousandths))).toBe(true);
    expect(atTheLine.quotas.map((q) => q.basisPoints)).toEqual([5000, 5000]);
    expect(refusal(() => computeQuotaSchedule("VALUE", [u("a", 1_000_000_000_001), u("b", 1e12)]))).toEqual(["Unit a's value is too large to work with."]);
    expect(refusal(() => computeQuotaSchedule("AREA", [u("a", 1_000_000_000_001), u("b", 1)]))).toEqual(["Unit a's size is too large to work with."]);
  });

  it("a figure too large to be exact at all is refused by name (this is about the arithmetic, not the column)", () => {
    expect(refusal(() => computeQuotaSchedule("VALUE", [u("a", 5e15), u("b", 100)]))).toEqual(["Unit a's value is too large to work with."]);
  });

  it("THE COMPUTATION IS NOT THE RULE: a Unit too small for one basis point comes out as 0 and the rule refuses it", () => {
    // 1 square metre beside 20001: 0.4999 and 9999.5001. The one point goes to the larger fractional
    // part, the tower's, so the cupboard stays on 0. Not bumped to 1 here: zero share stays refused (the
    // owner, 20:15 section 4), and the rule function refuses it, as for typed figures.
    const s = computeQuotaSchedule("AREA", [u("cupboard", 1), u("tower", 20_001)]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([0, 10_000]);
    expect(s.remainder).toEqual({ unitIds: ["tower"], points: 1 });
    expect(quotaScheduleFailures(s.quotas, ["cupboard", "tower"])).toEqual(["Unit cupboard's quota must be more than 0% and no more than 100%."]);
  });
});
