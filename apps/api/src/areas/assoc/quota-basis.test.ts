import { describe, expect, it } from "vitest";
import { computeQuotaSchedule, QuotaBasisError, quotaBasisFailures, type QuotaBasisUnit } from "./quota-basis";
import { QUOTA_WHOLE, quotaScheduleFailures } from "./quota-rules";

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
  it("HIS CASE: three equal units are 3333 x 3 = 9999, and ONE NAMED Unit takes the point", () => {
    const s = computeQuotaSchedule("EQUAL", [u("a"), u("b"), u("c")]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([3334, 3333, 3333]);
    expect(s.remainder).toEqual({ unitId: "a", points: 1 });
    expect(s.quotas.filter((q) => q.tookRemainder).map((q) => q.unitId)).toEqual(["a"]);
    expect(s.quotas.map((q) => q.basisInputThousandths)).toEqual([1000, 1000, 1000]);
  });

  it("four equal units divide exactly: nobody took anything, and the schedule says so", () => {
    const s = computeQuotaSchedule("EQUAL", [u("a"), u("b"), u("c"), u("d")]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([2500, 2500, 2500, 2500]);
    expect(s.remainder).toBeNull();
    expect(s.quotas.some((q) => q.tookRemainder)).toBe(false);
  });

  it("seven equal units: 1428 each leaves 4, and all 4 go to ONE Unit, the first (never one each to four)", () => {
    const s = computeQuotaSchedule("EQUAL", ["a", "b", "c", "d", "e", "f", "g"].map((id) => u(id)));
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([1432, 1428, 1428, 1428, 1428, 1428, 1428]);
    expect(s.remainder).toEqual({ unitId: "a", points: 4 });
    expect(s.quotas.filter((q) => q.tookRemainder)).toHaveLength(1);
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

  it("units of 1 and 2: 3333 and 6666 leave one point, and the LARGEST takes it though it is second", () => {
    const s = computeQuotaSchedule("AREA", [u("small", 1), u("large", 2)]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([3333, 6667]);
    expect(s.remainder).toEqual({ unitId: "large", points: 1 });
    expect(s.quotas.map((q) => q.tookRemainder)).toEqual([false, true]);
  });

  it("two Units tie for largest: the FIRST of them takes the remainder, not the last", () => {
    // 70, 70, 33 of 173: floors 4046, 4046, 1907 = 9999.
    const s = computeQuotaSchedule("AREA", [u("small", 33), u("first-large", 70), u("second-large", 70)]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([1907, 4047, 4046]);
    expect(s.remainder).toEqual({ unitId: "first-large", points: 1 });
  });

  it("fractional sizes are scaled to whole numbers before apportioning (85.5 and 120.75 square metres)", () => {
    // 85500 and 120750 of 206250: 4145.45.. and 5854.54..
    const s = computeQuotaSchedule("AREA", [u("a", 85.5), u("b", 120.75)]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([4145, 5855]);
    expect(s.remainder).toEqual({ unitId: "b", points: 1 });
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
  it("values in proportion, with the remainder to the most valuable Unit", () => {
    // 250000, 175000, 90000 of 515000: 4854.36, 3398.05, 1747.57 -> floors 4854, 3398, 1747 = 9999.
    const s = computeQuotaSchedule("VALUE", [u("a", 250_000), u("b", 175_000), u("c", 90_000)]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([4855, 3398, 1747]);
    expect(s.remainder).toEqual({ unitId: "a", points: 1 });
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

  it("many Units (1 to 97 on each basis): always exactly 10000, each within the remainder of its exact share, at most one holder, and he is the largest", () => {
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

        const weight = (i: number) => (basis === "EQUAL" ? 1000 : Math.round((units[i].input as number) * 1000));
        const total = sum(units.map((_, i) => weight(i)));
        const holders = s.quotas.filter((q) => q.tookRemainder);
        expect(holders.length, `${basis} ${n}`).toBeLessThanOrEqual(1);
        expect(holders.length === 1, `${basis} ${n}`).toBe(s.remainder !== null);
        s.quotas.forEach((q, i) => {
          const floor = Math.floor((QUOTA_WHOLE * weight(i)) / total);
          // Everyone but the holder holds exactly the floor of his exact share; the holder holds the floor plus the whole remainder.
          expect(q.basisPoints, `${basis} ${n} unit ${i}`).toBe(floor + (q.tookRemainder ? s.remainder!.points : 0));
        });
        if (s.remainder) {
          expect(s.remainder.points, `${basis} ${n}`).toBeLessThan(n);
          const largest = Math.max(...units.map((_, i) => weight(i)));
          const firstLargest = units.findIndex((_, i) => weight(i) === largest);
          expect(s.remainder.unitId, `${basis} ${n}`).toBe(units[firstLargest].unitId);
        }
      }
    }
  });

  it("WHAT IS KEPT IS A WHOLE NUMBER, and the schedule can be re-derived from it alone (ADR-010: no float is stored)", () => {
    // Inputs chosen to be awkward as floats: 0.1 + 0.2, a value with cents, a size with three decimals.
    const s = computeQuotaSchedule("VALUE", [u("a", 0.1 + 0.2), u("b", 149_999.99), u("c", 61.237)]);
    const kept = s.quotas.map((q) => q.basisInputThousandths);
    expect(kept).toEqual([300, 149_999_990, 61_237]);
    expect(kept.every((n) => Number.isSafeInteger(n))).toBe(true);
    // The audit's arithmetic, from the kept integers and the one marked row, and nothing else.
    const total = kept.reduce((x, y) => x + y, 0);
    const rederived = s.quotas.map((q) => Math.floor((QUOTA_WHOLE * q.basisInputThousandths) / total) + (q.tookRemainder ? s.remainder!.points : 0));
    expect(rederived).toEqual(s.quotas.map((q) => q.basisPoints));
  });

  it("57,000,000 (a flat in Somali shillings) is far past the old 32-bit ceiling and computes like any other figure", () => {
    const s = computeQuotaSchedule("VALUE", [u("a", 57_000_000), u("b", 85_500_000), u("c", 42_750_000)]);
    const kept = s.quotas.map((q) => q.basisInputThousandths);
    expect(kept).toEqual([57_000_000_000, 85_500_000_000, 42_750_000_000]);
    expect(kept.every((n) => n > 2_147_483_647 && Number.isSafeInteger(n))).toBe(true);
    // 57 : 85.5 : 42.75 of 185.25 = 3076.9.., 4615.3.., 2307.6.. -> floors 3076, 4615, 2307 = 9998.
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([3076, 4617, 2307]);
    expect(s.remainder).toEqual({ unitId: "b", points: 2 });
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
    // 1 square metre beside 20001: floor(10000 x 1 / 20002) = 0. Not bumped to 1 here - whether a Unit may
    // hold no share is the owner's open question, so the rule function answers it, as for typed figures.
    const s = computeQuotaSchedule("AREA", [u("cupboard", 1), u("tower", 20_001)]);
    expect(s.quotas.map((q) => q.basisPoints)).toEqual([0, 10_000]);
    expect(quotaScheduleFailures(s.quotas, ["cupboard", "tower"])).toEqual(["Unit cupboard's quota must be more than 0% and no more than 100%."]);
  });
});
