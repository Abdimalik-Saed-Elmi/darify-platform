import { describe, expect, it } from "vitest";
import { LevyPlanError, planLevies, type LevyPlanUnit, type ResidualHistory } from "./levy-apportionment";
// brief 9 AS (A1 C-2): the period rule has ONE implementation, core's. C's stub (period-apportionment.ts) is deleted.
import { ownersForPeriod, type OwnershipSpanForPeriod } from "@/business/core/ownership-period";

const sum = (xs: { amountMinor: number }[]) => xs.reduce((s, x) => s + x.amountMinor, 0);
const soleOwner = (unitId: string, basisPoints: number): LevyPlanUnit => ({ unitId, basisPoints, owners: [{ personId: `p-${unitId}`, weight: 10_000 }] });
const pad = (n: number) => String(n).padStart(2, "0");

describe("planLevies: budget -> Units by quota -> Owners by share, exact to the cent", () => {
  it("three equal Units (3333 / 3333 / 3334 bp) of 1,000.00: 333.30 / 333.30 / 333.40", () => {
    const out = planLevies({ totalMinor: 100_000, units: [soleOwner("u1", 3333), soleOwner("u2", 3333), soleOwner("u3", 3334)] });
    expect(out.levies.map((l) => l.amountMinor)).toEqual([33_330, 33_330, 33_340]);
    expect(sum(out.levies)).toBe(100_000);
  });

  it("a budget not divisible by the Unit count, with repeating decimals: 100.00 over 3333/3333/3334", () => {
    // 10000 × 0.3333 = 3333.0, 3333.0, 3334.0 -> exact, no residual.
    const exact = planLevies({ totalMinor: 10_000, units: [soleOwner("u1", 3333), soleOwner("u2", 3333), soleOwner("u3", 3334)] });
    expect(exact.levies.map((l) => l.amountMinor)).toEqual([3333, 3333, 3334]);
    // 100.01: 3333.3333, 3333.3333, 3334.3334 -> floors 3333, 3333, 3334, one cent to a .3334.
    const odd = planLevies({ totalMinor: 10_001, units: [soleOwner("u1", 3333), soleOwner("u2", 3333), soleOwner("u3", 3334)] });
    expect(odd.levies.map((l) => l.amountMinor)).toEqual([3333, 3333, 3335]);
    expect(sum(odd.levies)).toBe(10_001);
  });

  it("one Unit held by three equal joint Owners: 100.00 -> 33.34 / 33.33 / 33.33, and the cent is recorded", () => {
    const out = planLevies({
      totalMinor: 10_000,
      units: [{ unitId: "u1", basisPoints: 10_000, owners: [{ personId: "a", weight: 3333 }, { personId: "b", weight: 3333 }, { personId: "c", weight: 3334 }] }],
    });
    // Owner's Shares 3333/3333/3334 of 10000 are exact: 3333, 3333, 3334.
    expect(out.levies.map((l) => [l.personId, l.amountMinor, l.residualMinor])).toEqual([["a", 3333, 0], ["b", 3333, 0], ["c", 3334, 0]]);
    const thirds = planLevies({
      totalMinor: 10_000,
      units: [{ unitId: "u1", basisPoints: 10_000, owners: [{ personId: "a", weight: 1 }, { personId: "b", weight: 1 }, { personId: "c", weight: 1 }] }],
    });
    expect(thirds.levies.map((l) => [l.personId, l.amountMinor, l.residualMinor])).toEqual([["a", 3334, 1], ["b", 3333, 0], ["c", 3333, 0]]);
    expect(thirds.residualHistory.owners).toEqual({ u1: ["a"] });
  });

  it("sevenths: seven Units at 1428 ×6 + 1432 bp, 7 owners, 12 345.67", () => {
    const units = [1, 2, 3, 4, 5, 6].map((i) => soleOwner(`u${i}`, 1428)).concat(soleOwner("u7", 1432));
    const out = planLevies({ totalMinor: 1_234_567, units });
    expect(sum(out.levies)).toBe(1_234_567);
    expect(sum(out.units)).toBe(1_234_567);
  });

  it("one Unit, one Owner: the whole budget", () => {
    const out = planLevies({ totalMinor: 54_321, units: [soleOwner("u1", 10_000)] });
    // brief 9 AS (A1 C-7): each planned Levy carries its Unit's amount and residual and the weight total.
    expect(out.levies).toEqual([
      { unitId: "u1", personId: "p-u1", amountMinor: 54_321, residualMinor: 0, unitAmountMinor: 54_321, unitResidualMinor: 0, ownerWeightTotal: 10_000 },
    ]);
  });

  it("a zero budget: every Levy is 0", () => {
    const out = planLevies({ totalMinor: 0, units: [soleOwner("u1", 5000), soleOwner("u2", 5000)] });
    expect(out.levies.every((l) => l.amountMinor === 0)).toBe(true);
    expect(out.residualHistory).toEqual({ units: [], owners: {} });
  });

  it("a Unit's levy does not depend on who owns it", () => {
    const units = [soleOwner("u1", 3333), soleOwner("u2", 3333), soleOwner("u3", 3334)];
    const a = planLevies({ totalMinor: 10_001, units });
    const b = planLevies({
      totalMinor: 10_001,
      units: [units[0], { unitId: "u2", basisPoints: 3333, owners: [{ personId: "x", weight: 1 }, { personId: "y", weight: 2 }] }, units[2]],
    });
    expect(b.units).toEqual(a.units);
    expect(sum(b.levies.filter((l) => l.unitId === "u2"))).toBe(a.units[1].amountMinor);
  });

  it("refuses quotas that do not sum to 10000, a Unit with no Owner, and an empty association", () => {
    expect(() => planLevies({ totalMinor: 100, units: [soleOwner("u1", 5000), soleOwner("u2", 4999)] })).toThrow(/add up to 99.99%/);
    expect(() => planLevies({ totalMinor: 100, units: [soleOwner("u1", 5000), { unitId: "u2", basisPoints: 5000, owners: [] }] })).toThrow(LevyPlanError);
    expect(() => planLevies({ totalMinor: 100, units: [] })).toThrow(/no Units/);
  });
});

describe("planLevies over 12 periods: exact every period, residuals spread", () => {
  it("40 sole-owner Units at 250 bp each, 12 345.67 a period", () => {
    const units = Array.from({ length: 40 }, (_, i) => soleOwner(`u${pad(i + 1)}`, 250));
    const cents = new Map<string, number>();
    let history: ResidualHistory | null = null;
    for (let period = 0; period < 12; period++) {
      const out = planLevies({ totalMinor: 1_234_567, units, history });
      expect(sum(out.levies)).toBe(1_234_567);
      for (const l of out.levies) cents.set(l.personId, (cents.get(l.personId) ?? 0) + l.residualMinor + out.units.find((u) => u.unitId === l.unitId)!.residualMinor);
      history = out.residualHistory;
    }
    // 1_234_567 mod 40 = 7 cents a period, 84 over the year: every owner takes 2 or 3.
    const counts = [...cents.values()];
    expect(counts.reduce((s, n) => s + n, 0)).toBe(84);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    expect(Math.max(...counts)).toBeLessThan(12);
  });

  it("40 Owners on 20 Units (two equal joint Owners each), a budget that changes each period", () => {
    const units: LevyPlanUnit[] = Array.from({ length: 20 }, (_, i) => ({
      unitId: `u${pad(i + 1)}`,
      basisPoints: 500,
      owners: [{ personId: `a${pad(i + 1)}`, weight: 5000 }, { personId: `b${pad(i + 1)}`, weight: 5000 }],
    }));
    const perOwner = new Map<string, number>();
    let history: ResidualHistory | null = null;
    for (let period = 0; period < 12; period++) {
      const total = 1_000_000 + 13 * period + 7; // never a multiple of 20 or 40
      const out = planLevies({ totalMinor: total, units, history });
      expect(sum(out.levies)).toBe(total);
      expect(out.levies).toHaveLength(40);
      for (const u of out.units) expect(sum(out.levies.filter((l) => l.unitId === u.unitId))).toBe(u.amountMinor);
      for (const l of out.levies) perOwner.set(l.personId, (perOwner.get(l.personId) ?? 0) + l.residualMinor);
      history = out.residualHistory;
    }
    // Within each Unit the stage-2 cent alternates between its two Owners whenever the Unit's amount is odd.
    for (let i = 1; i <= 20; i++) {
      expect(Math.abs((perOwner.get(`a${pad(i)}`) ?? 0) - (perOwner.get(`b${pad(i)}`) ?? 0))).toBeLessThanOrEqual(1);
    }
    expect(Math.max(...perOwner.values())).toBeLessThan(12);
  });

  it("without the history the same Unit would take the tied cent every period (what the record prevents)", () => {
    const units = [soleOwner("u1", 5000), soleOwner("u2", 5000)];
    const blind = Array.from({ length: 4 }, () => planLevies({ totalMinor: 101, units }).residualHistory.units[0]);
    expect(blind).toEqual(["u1", "u1", "u1", "u1"]);
    let history: ResidualHistory | null = null;
    const rotated: string[] = [];
    for (let p = 0; p < 4; p++) {
      const out = planLevies({ totalMinor: 101, units, history });
      rotated.push(out.residualHistory.units[0]);
      history = out.residualHistory;
    }
    expect(rotated).toEqual(["u1", "u2", "u1", "u2"]);
  });
});

describe("period apportionment is core's ownersForPeriod (ADR-046; brief 9 AS, A1 C-2): who carries a Unit for the period", () => {
  // UTC days, as core keys them and as the levy run now holds its periods (A1 C-8).
  const period = { start: new Date(Date.UTC(2026, 0, 1)), end: new Date(Date.UTC(2026, 0, 31)) };
  const span = (id: string, s: Partial<OwnershipSpanForPeriod>): OwnershipSpanForPeriod => ({
    id,
    personId: id,
    ownerShare: 10_000,
    startDate: new Date(Date.UTC(2020, 0, 1)),
    endDate: null,
    isActive: true,
    isDeleted: false,
    ...s,
  });
  const seller = span("seller", { endDate: new Date(Date.UTC(2026, 0, 11)), isActive: false });
  const buyer = span("buyer", { startDate: new Date(Date.UTC(2026, 0, 11)) });
  const weights = (r: ReturnType<typeof ownersForPeriod>) => r.owners.map((o) => ({ personId: o.personId, weight: o.weight }));

  it("WHOLE_PERIOD: the Owner on the first day carries the whole period (ADR-046 default)", () => {
    const r = ownersForPeriod([seller, buyer], period, "WHOLE_PERIOD");
    expect(r.issues).toEqual([]);
    // Core's weight is share × days under BOTH modes (10000 × 31); C's stub used the bare share under
    // WHOLE_PERIOD. A scale, not a split: the levies are identical (difference table, AS-report).
    expect(weights(r)).toEqual([{ personId: "seller", weight: 310_000 }]);
    const out = planLevies({ totalMinor: 10_000, units: [{ unitId: "u1", basisPoints: 10_000, owners: weights(r) }] });
    expect(out.levies.map((l) => [l.personId, l.amountMinor])).toEqual([["seller", 10_000]]);
  });

  it("PRO_RATA: by days held, 10 and 21 of 31; the Unit's levy then splits exactly", () => {
    const r = ownersForPeriod([seller, buyer], period, "PRO_RATA");
    expect(r.issues).toEqual([]);
    const owners = weights(r);
    expect(Object.fromEntries(owners.map((o) => [o.personId, o.weight]))).toEqual({ seller: 100_000, buyer: 210_000 });
    const out = planLevies({ totalMinor: 10_000, units: [{ unitId: "u1", basisPoints: 10_000, owners }] });
    expect(Object.fromEntries(out.levies.map((l) => [l.personId, l.amountMinor]))).toEqual({ seller: 3226, buyer: 6774 });
    expect(sum(out.levies)).toBe(10_000);
  });

  it("what C's stub never saw: an inactive Ownership with no end date covers nothing, and shares that are not whole are an issue, not a guess", () => {
    const gone = span("gone", { isActive: false });
    const now = span("now", { startDate: new Date(Date.UTC(2025, 5, 1)) });
    expect(weights(ownersForPeriod([gone, now], period, "WHOLE_PERIOD"))).toEqual([{ personId: "now", weight: 310_000 }]);
    const half = span("half", { ownerShare: 5_000 });
    const r = ownersForPeriod([half], period, "WHOLE_PERIOD");
    expect(r.issues.map((i) => i.kind)).toEqual(["SHARES_NOT_WHOLE"]);
  });
});
