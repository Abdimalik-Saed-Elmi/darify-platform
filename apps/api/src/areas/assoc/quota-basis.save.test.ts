import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ComputedQuotaSchedule } from "./quota-basis";

/**
 * The quota tool, stage one (the owner, 18 November 2026): the SAVE and the PREVIEW, on the
 * schema-aware in-memory client, through the one writer (`changeMembership`).
 *
 * The computation is replaceable in this file ONLY so the last group can hand the service a wrong
 * schedule and prove the rule still refuses it: `h.wrong` is null everywhere else, and then the real
 * `computeQuotaSchedule` runs.
 */
const h = vi.hoisted(() => ({ wrong: null as null | ((real: ComputedQuotaSchedule) => ComputedQuotaSchedule) }));
vi.mock("./quota-basis", async (original) => {
  const real = await original<typeof import("./quota-basis")>();
  return {
    ...real,
    computeQuotaSchedule: (...args: Parameters<typeof real.computeQuotaSchedule>) => {
      const computed = real.computeQuotaSchedule(...args);
      return h.wrong ? h.wrong(computed) : computed;
    },
  };
});

import { FakePrisma } from "@/test-support/fake-prisma";
import { attachAssocBuilding } from "./building-attachment.service";
import { readOnlyClient, ReadOnlyViolation, WRITE_VERBS } from "@/test-support/read-only-client";
import { changeMembership, createAssociation, periodOwnersForAssociation, previewQuotaSchedule, readAssociation } from "./association.service";

const C = "aaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER = "bbbbbbbbbbbbbbbbbbbbbbbb";
const BUILDING = "cccccccccccccccccccccccc";
const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

let db: FakePrisma;
let property: string;
const tx = <T>(work: (t: FakePrisma["direct"]) => Promise<T>) => db.runner.$transaction(work);
const unit = (unitNumber: string, extra: { sizeSqm?: number | null; sizeSqft?: number | null; isDeleted?: boolean; buildingId?: string; propertyId?: string; id?: string } = {}, companyId = C) =>
  db.seed("unit", { companyId, propertyId: property, buildingId: BUILDING, unitNumber, isDeleted: false, ...extra }).id as string;
const rows = (associationId: string, version = 1) =>
  db
    .all("participationQuota")
    .filter((q) => q.associationId === associationId && q.version === version)
    .map((q) => ({ unitId: q.unitId, basisPoints: q.basisPoints, basis: q.basis ?? null, basisInputThousandths: q.basisInputThousandths == null ? null : Number(q.basisInputThousandths), tookRemainder: q.tookRemainder }));
const row = (associationId: string, unitId: string, version = 1) => rows(associationId, version).find((r) => r.unitId === unitId)!;
const refused = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("expected a refusal and the save went through");
};

beforeEach(() => {
  h.wrong = null;
  db = new FakePrisma({ schema: true });
  property = db.seed("property", { companyId: C, name: "Hodan Towers", isDeleted: false }).id as string;
});

describe("the save takes a basis and stores how each figure was reached", () => {
  it("EQUAL, three Units: 3334 + 3333 + 3333, basis and input on every row, and tookRemainder on EXACTLY ONE", async () => {
    const [a, b, c] = [unit("01"), unit("02"), unit("03")];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Thirds", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "EQUAL", units: [{ unitId: a }, { unitId: b }, { unitId: c }] } }));
    expect(rows(id)).toEqual([
      { unitId: a, basisPoints: 3334, basis: "EQUAL", basisInputThousandths: 1000, tookRemainder: true },
      { unitId: b, basisPoints: 3333, basis: "EQUAL", basisInputThousandths: 1000, tookRemainder: false },
      { unitId: c, basisPoints: 3333, basis: "EQUAL", basisInputThousandths: 1000, tookRemainder: false },
    ]);
    expect(rows(id).filter((r) => r.tookRemainder === true)).toHaveLength(1);
    // And the three Units were attached by the same save: one operation for the whole building.
    expect(db.all("assocUnit").filter((r) => r.associationId === id).map((r) => r.unitId).sort()).toEqual([a, b, c].sort());
  });

  it("the remainder holder is the first BY UNIT NUMBER, whatever order the screen sent the Units in", async () => {
    const [u10, u2, u1] = [unit("10"), unit("2"), unit("1")];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Order", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "EQUAL", units: [{ unitId: u10 }, { unitId: u2 }, { unitId: u1 }] } }));
    expect(rows(id).filter((r) => r.tookRemainder).map((r) => r.unitId)).toEqual([u1]);
    expect(row(id, u1).basisPoints).toBe(3334);
    expect(row(id, u10).basisPoints).toBe(3333);
  });

  it("'first' is NUMERIC: of Units 2, 9 and 10 the first is 2, where reading them as text would make it 10", async () => {
    // The case above (10, 2, 1) gives Unit 1 under numeric AND under text order, so it cannot tell them
    // apart. This one can: as text "10" < "2" < "9".
    const [u9, u10, u2] = [unit("9"), unit("10"), unit("2")];
    const quotaBasis = { basis: "EQUAL" as const, units: [{ unitId: u9 }, { unitId: u10 }, { unitId: u2 }] };
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Numeric", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis }));
    expect(rows(id).filter((r) => r.tookRemainder).map((r) => r.unitId)).toEqual([u2]);
    expect(rows(id).map((r) => r.unitId)).toEqual([u2, u9, u10]);
    expect((await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis })).quotas.map((q) => q.unitNumber)).toEqual(["2", "9", "10"]);
  });

  it("Units with the SAME number (two Buildings on one Property) are ordered by id, so the holder never follows the payload", async () => {
    // Explicit ids, so "lowest id" is a fact of the test and not of the order the fake handed ids out in.
    const low = unit("A-1", { id: "111111111111111111111111", buildingId: BUILDING });
    const mid = unit("A-1", { id: "222222222222222222222222", buildingId: "dddddddddddddddddddddddd" });
    const high = unit("A-1", { id: "333333333333333333333333", buildingId: "eeeeeeeeeeeeeeeeeeeeeeee" });
    for (const sent of [[high, mid, low], [mid, high, low], [low, high, mid]]) {
      const preview = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis: { basis: "EQUAL", units: sent.map((unitId) => ({ unitId })) } });
      expect(preview.remainder?.unitId, sent.join(",")).toBe(low);
      expect(preview.quotas.map((q) => q.unitId), sent.join(",")).toEqual([low, mid, high]);
    }
  });

  it("AREA: reads each Unit's recorded size, snapshots it, and the largest Unit takes the remainder", async () => {
    const [small, large] = [unit("01", { sizeSqm: 60 }), unit("02", { sizeSqm: 120 })];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Area", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "AREA", units: [{ unitId: small }, { unitId: large }] } }));
    expect(rows(id)).toEqual([
      { unitId: small, basisPoints: 3333, basis: "AREA", basisInputThousandths: 60_000, tookRemainder: false },
      { unitId: large, basisPoints: 6667, basis: "AREA", basisInputThousandths: 120_000, tookRemainder: true },
    ]);
  });

  it("AREA: the snapshot does not move when the Unit's size is corrected afterwards", async () => {
    const [a, b] = [unit("01", { sizeSqm: 60 }), unit("02", { sizeSqm: 120 })];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Snap", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "AREA", units: [{ unitId: a }, { unitId: b }] } }));
    db.all("unit").find((x) => x.id === a)!.sizeSqm = 999;
    expect(row(id, a)).toMatchObject({ basisPoints: 3333, basisInputThousandths: 60_000 });
  });

  it("AREA: a Unit recorded only in square feet is converted, so one schedule is never part metres and part feet", async () => {
    // 1076.39104 sq ft is 100 sq m: the two Units are the same size and must hold the same share.
    const [metres, feet] = [unit("01", { sizeSqm: 100 }), unit("02", { sizeSqft: 1076.39104 })];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Feet", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "AREA", units: [{ unitId: metres }, { unitId: feet }] } }));
    expect(rows(id).map((r) => r.basisPoints)).toEqual([5000, 5000]);
    // Stored in thousandths of a SQUARE METRE, as a whole number: the row no longer says the figure was recorded in feet.
    expect(row(id, feet).basisInputThousandths).toBe(100_000);
  });

  it("AREA REFUSED BY NAME: a Unit with no size (null, never recorded, or 0), and nothing is written", async () => {
    const [a, b, c, e] = [unit("101", { sizeSqm: 80 }), unit("102", { sizeSqm: null }), unit("103"), unit("104", { sizeSqm: 0, sizeSqft: 0 })];
    const message = await refused(
      tx((t) => createAssociation(t, { companyId: C, name: "No size", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "AREA", units: [a, b, c, e].map((unitId) => ({ unitId })) } })),
    );
    expect(message).toMatch(/^Participation Quotas refused: /);
    for (const n of ["102", "103", "104"]) expect(message).toContain(`Unit ${n} has no size recorded`);
    expect(message).not.toContain("Unit 101");
    expect(db.all("participationQuota")).toEqual([]);
    expect(db.all("assocUnit")).toEqual([]);
    expect(db.all("association")).toEqual([]);
  });

  it("AREA: a NEGATIVE recorded size is refused as wrong ('must be more than zero'), not as missing, and never falls through to the other measure", async () => {
    const good = unit("101", { sizeSqm: 80 });
    const negativeOnly = unit("102", { sizeSqm: -5 });
    const negativeWithFeet = unit("103", { sizeSqm: -5, sizeSqft: 900 });
    const negativeFeet = unit("104", { sizeSqft: -900 });
    const message = await refused(
      previewQuotaSchedule(db.direct, { companyId: C, quotaBasis: { basis: "AREA", units: [good, negativeOnly, negativeWithFeet, negativeFeet].map((unitId) => ({ unitId })) } }),
    );
    for (const n of ["102", "103", "104"]) expect(message).toContain(`Unit ${n}'s size must be more than zero.`);
    expect(message).not.toMatch(/has no size recorded/);
    expect(message).not.toContain("Unit 101");
  });

  it("VALUE: the typed numbers, snapshotted on the row (a Unit holds no value of its own)", async () => {
    const [a, b, c] = [unit("01"), unit("02"), unit("03")];
    const { id } = await tx((t) =>
      createAssociation(t, { companyId: C, name: "Value", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "VALUE", units: [{ unitId: a, value: 250_000 }, { unitId: b, value: 175_000 }, { unitId: c, value: 90_000 }] } }),
    );
    expect(rows(id)).toEqual([
      { unitId: a, basisPoints: 4855, basis: "VALUE", basisInputThousandths: 250_000_000, tookRemainder: true },
      { unitId: b, basisPoints: 3398, basis: "VALUE", basisInputThousandths: 175_000_000, tookRemainder: false },
      { unitId: c, basisPoints: 1747, basis: "VALUE", basisInputThousandths: 90_000_000, tookRemainder: false },
    ]);
  });

  it("57,000,000 ROUND-TRIPS: a flat in Somali shillings, far past the 32-bit ceiling the column once had", async () => {
    // The case that made the column a BigInt: 57,000,000 is 57,000,000,000 thousandths; 32 bits end at 2,147,483,647.
    const [a, b, c] = [unit("01"), unit("02"), unit("03")];
    const values = [57_000_000, 85_500_000, 42_750_000];
    const { id } = await tx((t) =>
      createAssociation(t, { companyId: C, name: "Shillings", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "VALUE", units: [a, b, c].map((unitId, i) => ({ unitId, value: values[i] })) } }),
    );
    // STORED: the integer itself, as the BigInt the column is.
    const stored = db.all("participationQuota").filter((q) => q.associationId === id);
    expect(stored.map((q) => q.basisInputThousandths)).toEqual([57_000_000_000n, 85_500_000_000n, 42_750_000_000n]);
    expect(stored.every((q) => typeof q.basisInputThousandths === "bigint")).toBe(true);
    // RE-DERIVED from the stored rows alone: floor(10000 x kept / total kept), plus the remainder on the one marked row.
    const total = stored.reduce((n, q) => n + (q.basisInputThousandths as bigint), 0n);
    const floors = stored.map((q) => Number((10_000n * (q.basisInputThousandths as bigint)) / total));
    const left = 10_000 - floors.reduce((x, y) => x + y, 0);
    expect(left).toBe(2);
    expect(stored.map((q, i) => floors[i] + (q.tookRemainder ? left : 0))).toEqual(stored.map((q) => q.basisPoints));
    expect(stored.map((q) => q.basisPoints)).toEqual([3076, 4617, 2307]);
    // READ BACK: plain numbers, so the view can be turned into JSON (a BigInt makes JSON.stringify throw).
    const view = await readAssociation(db.direct, C, id, d("2026-01-01"));
    expect(view.units.map((x) => x.quotaBasisInputThousandths)).toEqual([57_000_000_000, 85_500_000_000, 42_750_000_000]);
    expect(view.history.quotaSchedules[0].quotas.map((q) => q.basisInputThousandths)).toEqual([57_000_000_000, 85_500_000_000, 42_750_000_000]);
    expect(JSON.parse(JSON.stringify(view)).units.map((x: { quotaBasisInputThousandths: number }) => x.quotaBasisInputThousandths)).toEqual([57_000_000_000, 85_500_000_000, 42_750_000_000]);
    // And the preview's figures are the same numbers, and are JSON too.
    const preview = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis: { basis: "VALUE", units: [a, b, c].map((unitId, i) => ({ unitId, value: values[i] })) } });
    expect(JSON.parse(JSON.stringify(preview)).quotas.map((q: { basisInputThousandths: number }) => q.basisInputThousandths)).toEqual([57_000_000_000, 85_500_000_000, 42_750_000_000]);
  });

  it("THE READ REFUSES RATHER THAN ROUNDS: a stored figure past 2^53 is not returned as a nearby number, and the refusal names the row", async () => {
    // 9,007,199,254,740,993 is 2^53 + 1: as a number it becomes ...992. The service cannot write it (the
    // computation's ceiling is 1e12, so 1e15 thousandths); it is seeded as something else would have left it.
    const [a, b] = [unit("01"), unit("02")];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Too big", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "VALUE", units: [{ unitId: a, value: 100 }, { unitId: b, value: 100 }] } }));
    expect((await readAssociation(db.direct, C, id, d("2026-01-01"))).units.map((x) => x.quotaBasisInputThousandths)).toEqual([100_000, 100_000]);
    db.all("participationQuota").find((q) => q.unitId === b)!.basisInputThousandths = 9_007_199_254_740_993n;
    expect(Number(9_007_199_254_740_993n)).not.toBe(9_007_199_254_740_993n); // the rounding it refuses to do
    const message = await refused(readAssociation(db.direct, C, id, d("2026-01-01")));
    expect(message).toBe(`Participation Quota of Unit ${b} in Association ${id} (schedule 1): basisInputThousandths 9007199254740993 is larger than a number holds exactly, so it is not returned rounded`);
    // The largest figure a number DOES hold exactly is returned, as itself.
    db.all("participationQuota").find((q) => q.unitId === b)!.basisInputThousandths = 9_007_199_254_740_991n;
    expect((await readAssociation(db.direct, C, id, d("2026-01-01"))).units.map((x) => x.quotaBasisInputThousandths)).toEqual([100_000, 9_007_199_254_740_991]);
  });

  it("the period-owners read asks for the four fields it uses and never the whole document (a BigInt in memory there is one spread from a 500)", async () => {
    const [a, b] = [unit("01"), unit("02")];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Narrow", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "VALUE", units: [{ unitId: a, value: 57_000_000 }, { unitId: b, value: 57_000_000 }] } }));
    const asked: unknown[] = [];
    const direct = db.direct;
    const watching = new Proxy(direct, {
      get(target, prop, receiver) {
        if (prop !== "participationQuota") return Reflect.get(target, prop, receiver);
        const delegate = target.participationQuota;
        return new Proxy(delegate, {
          get(t, p, r) {
            if (p !== "findMany") return Reflect.get(t, p, r);
            return (args: { select?: Record<string, boolean> }) => {
              asked.push(args?.select ?? "WHOLE DOCUMENT");
              return t.findMany(args as never);
            };
          },
        });
      },
    });
    const result = await periodOwnersForAssociation(watching, C, id, { start: d("2026-03-01"), end: d("2026-03-31") });
    expect(asked).toEqual([{ unitId: true, basisPoints: true, effectiveFrom: true, effectiveTo: true }]);
    expect(result.map((r) => r.quotaBasisPoints)).toEqual([5000, 5000]);
    expect(() => JSON.stringify(result)).not.toThrow();
  });

  it("VALUE REFUSED: zero, negative, or missing, by unit number, and nothing is written", async () => {
    const [a, b] = [unit("01"), unit("02")];
    for (const value of [0, -5, undefined]) {
      const message = await refused(tx((t) => createAssociation(t, { companyId: C, name: "Bad", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "VALUE", units: [{ unitId: a, value: 100 }, { unitId: b, value }] } })));
      expect(message, String(value)).toMatch(value === undefined ? /Unit 02 has no value/ : /Unit 02's value must be more than zero/);
    }
    expect(db.all("participationQuota")).toEqual([]);
  });

  it("a value typed on an AREA or EQUAL schedule is refused, never silently ignored", async () => {
    const [a, b] = [unit("01", { sizeSqm: 50 }), unit("02", { sizeSqm: 50 })];
    for (const basis of ["AREA", "EQUAL"] as const) {
      const message = await refused(tx((t) => createAssociation(t, { companyId: C, name: "Typed", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis, units: [{ unitId: a }, { unitId: b, value: 7 }] } })));
      expect(message, basis).toMatch(/no value is typed \(Unit 02\)/);
    }
  });

  it("a basis AND figures together are refused: the schedule is given one way", async () => {
    const [a] = [unit("01")];
    const message = await refused(tx((t) => createAssociation(t, { companyId: C, name: "Both", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: a, basisPoints: 10_000 }], quotaBasis: { basis: "EQUAL", units: [{ unitId: a }] } })));
    expect(message).toMatch(/by a basis or as figures, not both/);
  });

  it("another company's Unit cannot be put on a schedule", async () => {
    const [mine, theirs] = [unit("01"), unit("02", {}, OTHER)];
    const message = await refused(tx((t) => createAssociation(t, { companyId: C, name: "Scope", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "EQUAL", units: [{ unitId: mine }, { unitId: theirs }] } })));
    expect(message).toMatch(/not found in your company/);
  });

  it("TWO COMPANIES: a typed schedule naming another company's Unit is refused WITHOUT reading that Unit's number out of its record", async () => {
    const mine = unit("01");
    const theirs = unit("77", {}, OTHER);
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Mine", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: mine, basisPoints: 10_000 }] }));
    // `quotas` is not `attach`: nothing checks these ids against the Company before the refusal names them.
    const message = await refused(tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-02-01"), quotas: [{ unitId: theirs, basisPoints: 10_000 }] })));
    expect(message).toBe(`Participation Quotas refused: Unit 01 is in the Association but has no quota. Unit ${theirs} has a quota but is not in the Association on that date.`);
    expect(message).not.toContain("77");
  });

  it("a schedule typed as figures stores no basis: null reads 'entered by hand'", async () => {
    const [a, b] = [unit("01"), unit("02")];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Hand", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: a, basisPoints: 5001 }, { unitId: b, basisPoints: 4999 }] }));
    expect(rows(id)).toEqual([
      { unitId: a, basisPoints: 5001, basis: null, basisInputThousandths: null, tookRemainder: false },
      { unitId: b, basisPoints: 4999, basis: null, basisInputThousandths: null, tookRemainder: false },
    ]);
  });
});

describe("a change by basis is a new version: the old rows are closed, never edited", () => {
  it("re-basing from EQUAL to AREA writes version 2 and leaves version 1's figures and basis as they were", async () => {
    const [a, b, c] = [unit("01", { sizeSqm: 50 }), unit("02", { sizeSqm: 30 }), unit("03", { sizeSqm: 20 })];
    const units = [a, b, c].map((unitId) => ({ unitId }));
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Rebase", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "EQUAL", units } }));
    const before = rows(id, 1);
    const result = await tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-07-01"), quotas: [], quotaBasis: { basis: "AREA", units } }));
    expect(result).toEqual({ version: 2, remainder: null });
    expect(rows(id, 1)).toEqual(before);
    expect(rows(id, 2).map((r) => [r.basisPoints, r.basis, r.basisInputThousandths, r.tookRemainder])).toEqual([
      [5000, "AREA", 50_000, false],
      [3000, "AREA", 30_000, false],
      [2000, "AREA", 20_000, false],
    ]);
    expect(db.all("participationQuota").filter((q) => q.version === 1).every((q) => (q.effectiveTo as Date).getTime() === d("2026-07-01").getTime())).toBe(true);
    // The old holder's flag stays on the closed row and is not counted against the new schedule.
    const view = await readAssociation(db.direct, C, id, d("2026-08-01"));
    expect(view.units.map((x) => [x.quotaBasisPoints, x.quotaBasis, x.quotaBasisInputThousandths, x.tookRemainder])).toEqual([
      [5000, "AREA", 50_000, false],
      [3000, "AREA", 30_000, false],
      [2000, "AREA", 20_000, false],
    ]);
    expect(view.history.quotaSchedules.map((s) => [s.version, s.basis, s.quotas.filter((q) => q.tookRemainder).map((q) => q.unitId)])).toEqual([
      [1, "EQUAL", [a]],
      [2, "AREA", []],
    ]);
  });

  it("the save reports who took the remainder", async () => {
    const [a, b, c] = [unit("01"), unit("02"), unit("03")];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Report", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: a, basisPoints: 10_000 }] }));
    const result = await tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-02-01"), attach: [b, c], quotas: [], quotaBasis: { basis: "EQUAL", units: [a, b, c].map((unitId) => ({ unitId })) } }));
    expect(result).toEqual({ version: 2, remainder: { unitId: a, points: 1 } });
  });
});

describe("the building tick takes a basis too (the whole building in one save)", () => {
  it("attaches every Unit named under the basis and stores how the figures were reached", async () => {
    db.seed("building", { id: BUILDING, companyId: C, propertyId: property, name: "Hodan Towers", isDeleted: false });
    const [a, b, c] = [unit("01"), unit("02"), unit("03")];
    const done = await tx((t) =>
      attachAssocBuilding(t, { companyId: C, buildingId: BUILDING, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA", quotas: [], quotaBasis: { basis: "EQUAL", units: [a, b, c].map((unitId) => ({ unitId })) } }, { isModuleOn: () => true }),
    );
    expect(rows(done.associationId).map((r) => [r.basisPoints, r.basis, r.tookRemainder])).toEqual([
      [3334, "EQUAL", true],
      [3333, "EQUAL", false],
      [3333, "EQUAL", false],
    ]);
  });
});

describe("the building tick onto an EXISTING Association, by basis", () => {
  it("attaches the Building's remaining Units and re-bases the whole schedule as a new version", async () => {
    db.seed("building", { id: BUILDING, companyId: C, propertyId: property, name: "Hodan Towers", isDeleted: false });
    const [a, b, c] = [unit("01", { sizeSqm: 50 }), unit("02", { sizeSqm: 30 }), unit("03", { sizeSqm: 20 })];
    // The Association exists already and holds two of the Building's three Units, by typed figures.
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Existing", propertyId: property, effectiveFrom: d("2026-01-01"), quotas: [{ unitId: a, basisPoints: 6000 }, { unitId: b, basisPoints: 4000 }] }));
    const done = await tx((t) =>
      attachAssocBuilding(
        t,
        { companyId: C, buildingId: BUILDING, associationId: id, effectiveFrom: d("2026-03-01"), votingRule: "BY_QUOTA", quotas: [], quotaBasis: { basis: "AREA", units: [a, b, c].map((unitId) => ({ unitId })) } },
        { isModuleOn: () => true },
      ),
    );
    expect(done).toMatchObject({ associationId: id, createdAssociation: false });
    // Only the Unit that was not yet in the Association is attached; the other two were there already.
    expect(db.all("assocUnit").filter((r) => r.associationId === id).map((r) => [r.unitId, (r.effectiveFrom as Date).toISOString().slice(0, 10)])).toEqual([
      [a, "2026-01-01"],
      [b, "2026-01-01"],
      [c, "2026-03-01"],
    ]);
    expect(rows(id, 1).map((r) => [r.basisPoints, r.basis])).toEqual([
      [6000, null],
      [4000, null],
    ]);
    expect(rows(id, 2)).toEqual([
      { unitId: a, basisPoints: 5000, basis: "AREA", basisInputThousandths: 50_000, tookRemainder: false },
      { unitId: b, basisPoints: 3000, basis: "AREA", basisInputThousandths: 30_000, tookRemainder: false },
      { unitId: c, basisPoints: 2000, basis: "AREA", basisInputThousandths: 20_000, tookRemainder: false },
    ]);
  });
});

describe("the preview computes and saves nothing", () => {
  // "Writes nothing" is proved TWICE, because the two proofs fail differently (read-only-client.ts):
  // the client refuses any write and any transaction (it catches the attempt, even one that changes
  // no row), and the collections are compared before and after (it catches what a write left behind).
  const NO_WRITES = { forbid: [...WRITE_VERBS, "$transaction", "$runCommandRaw", "$executeRaw"] };
  const everything = () => JSON.stringify([db.all("participationQuota"), db.all("assocUnit"), db.all("association"), db.all("unit"), db.all("property")], (_k, v) => (typeof v === "bigint" ? `${v}n` : v));

  it("THE GUARD ITSELF FIRES: a write, and a transaction, through the read-only client are refused by name", async () => {
    const guarded = readOnlyClient(db.direct, NO_WRITES);
    expect(() => guarded.participationQuota.create({ data: {} as never })).toThrow(ReadOnlyViolation);
    expect(() => guarded.association.updateMany({ where: { id: "none" }, data: {} })).toThrow("A write was attempted through a read-only client: association.updateMany()");
    expect(() => (guarded as unknown as { $transaction: (work: unknown) => unknown }).$transaction(async () => undefined)).toThrow("client.$transaction()");
    // Reads pass through it untouched.
    unit("01");
    expect(await guarded.unit.count()).toBe(1);
  });

  it("the preview of an EXISTING Association (every read it has) writes nothing: no write is attempted, and no row is changed", async () => {
    const [a, b, c] = [unit("01", { sizeSqm: 50 }), unit("02", { sizeSqm: 30 }), unit("03", { sizeSqm: 20 })];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Guarded", propertyId: property, effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "EQUAL", units: [a, b].map((unitId) => ({ unitId })) } }));
    const before = everything();
    const guarded = readOnlyClient(db.direct, NO_WRITES);
    const preview = await previewQuotaSchedule(guarded, { companyId: C, associationId: id, attach: [c], quotaBasis: { basis: "AREA", units: [a, b, c].map((unitId) => ({ unitId })) } });
    expect(preview.quotas.map((q) => q.basisPoints)).toEqual([5000, 3000, 2000]);
    expect(preview.balanced).toBe(true);
    expect(everything()).toBe(before);
  });

  it("shows the figures and names the remainder holder, and writes no row of any kind", async () => {
    const [a, b, c] = [unit("01"), unit("02"), unit("03")];
    const before = JSON.stringify([db.all("participationQuota"), db.all("assocUnit"), db.all("association")]);
    const preview = await previewQuotaSchedule(readOnlyClient(db.direct, NO_WRITES), { companyId: C, quotaBasis: { basis: "EQUAL", units: [c, b, a].map((unitId) => ({ unitId })) } });
    expect(preview).toEqual({
      basis: "EQUAL",
      basisInputUnit: "EQUAL_SHARE",
      quotas: [
        { unitId: a, unitNumber: "01", basisInputThousandths: 1000, basisPoints: 3334, percent: "33.34%", tookRemainder: true },
        { unitId: b, unitNumber: "02", basisInputThousandths: 1000, basisPoints: 3333, percent: "33.33%", tookRemainder: false },
        { unitId: c, unitNumber: "03", basisInputThousandths: 1000, basisPoints: 3333, percent: "33.33%", tookRemainder: false },
      ],
      sum: 10_000,
      remainder: {
        unitId: a,
        unitNumber: "01",
        points: 1,
        percent: "0.01%",
        rule: "LARGEST_UNIT_FIRST_AMONG_TIES",
        sentence: "Unit 01 takes the 0.01% left over by rounding: it is the largest Unit (all are equal, so the first by unit number).",
      },
      balanced: true,
      failures: [],
    });
    expect(JSON.stringify([db.all("participationQuota"), db.all("assocUnit"), db.all("association")])).toBe(before);
  });

  it("the preview and the save agree, figure for figure and holder for holder", async () => {
    const ids = [unit("01", { sizeSqm: 85.5 }), unit("02", { sizeSqm: 120.75 }), unit("03", { sizeSqm: 61.2 })];
    const quotaBasis = { basis: "AREA" as const, units: ids.map((unitId) => ({ unitId })) };
    const preview = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis });
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Agree", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis }));
    expect(rows(id).map((r) => [r.unitId, r.basisPoints, r.basisInputThousandths, r.tookRemainder])).toEqual(preview.quotas.map((q) => [q.unitId, q.basisPoints, q.basisInputThousandths, q.tookRemainder]));
    expect(preview.balanced).toBe(true);
    expect(preview.basisInputUnit).toBe("SQM");
  });

  it("for an existing Association it is judged against the Units on the day: one left off is named, with the figures still shown", async () => {
    const [a, b, c] = [unit("01"), unit("02"), unit("03")];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Existing", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "EQUAL", units: [a, b].map((unitId) => ({ unitId })) } }));
    const short = await previewQuotaSchedule(db.direct, { companyId: C, associationId: id, attach: [c], quotaBasis: { basis: "EQUAL", units: [a, c].map((unitId) => ({ unitId })) } });
    expect(short.balanced).toBe(false);
    expect(short.failures).toEqual(["Unit 02 is in the Association but has no quota."]);
    expect(short.quotas.map((q) => q.basisPoints)).toEqual([5000, 5000]);
    const whole = await previewQuotaSchedule(db.direct, { companyId: C, associationId: id, attach: [c], quotaBasis: { basis: "EQUAL", units: [a, b, c].map((unitId) => ({ unitId })) } });
    expect(whole.balanced).toBe(true);
    expect(whole.remainder?.unitNumber).toBe("01");
  });

  it("inputs that cannot be computed are refused by name, as the save refuses them", async () => {
    const [a, b] = [unit("01", { sizeSqm: 80 }), unit("02")];
    const message = await refused(previewQuotaSchedule(db.direct, { companyId: C, quotaBasis: { basis: "AREA", units: [a, b].map((unitId) => ({ unitId })) } }));
    expect(message).toBe("Participation Quotas refused: Unit 02 has no size recorded, so its share by area cannot be worked out. Record its size, or choose another basis.");
  });

  it("another company's Unit cannot be previewed: its number and size are not read out through a preview", async () => {
    // The save has a second guard (the attach check); the preview has only this one.
    const [mine, theirs] = [unit("01", { sizeSqm: 50 }), unit("77", { sizeSqm: 70 }, OTHER)];
    const message = await refused(previewQuotaSchedule(db.direct, { companyId: C, quotaBasis: { basis: "AREA", units: [{ unitId: mine }, { unitId: theirs }] } }));
    expect(message).toBe(`Unit(s) not found in your company: ${theirs}`);
  });

  it("a DELETED Unit is refused by the preview as the save refuses it: no figures for a schedule that cannot be saved", async () => {
    const [live, gone] = [unit("01", { sizeSqm: 50 }), unit("02", { sizeSqm: 50, isDeleted: true })];
    const quotaBasis = { basis: "AREA" as const, units: [live, gone].map((unitId) => ({ unitId })) };
    const preview = await refused(previewQuotaSchedule(db.direct, { companyId: C, quotaBasis }));
    expect(preview).toBe(`Unit(s) not found in your company: ${gone}`);
    const save = await refused(tx((t) => createAssociation(t, { companyId: C, name: "Gone", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis })));
    expect(save).toBe(preview);
  });

  it("for an existing Association, a Unit to be attached from ANOTHER Property is refused by the preview as the save refuses it", async () => {
    const elsewhere = db.seed("property", { companyId: C, name: "Elsewhere", isDeleted: false }).id as string;
    const [here, there] = [unit("01"), unit("02", { propertyId: elsewhere })];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "One Property", propertyId: property, effectiveFrom: d("2026-01-01"), quotas: [{ unitId: here, basisPoints: 10_000 }] }));
    const quotaBasis = { basis: "EQUAL" as const, units: [here, there].map((unitId) => ({ unitId })) };
    const preview = await refused(previewQuotaSchedule(db.direct, { companyId: C, associationId: id, attach: [there], quotaBasis }));
    expect(preview).toBe(`Unit(s) not on the Association's Property: ${there}`);
    const save = await refused(tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-02-01"), attach: [there], quotas: [], quotaBasis })));
    expect(save).toBe(preview);
  });

  it("another company's Association is not found", async () => {
    const [a] = [unit("01")];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Mine", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "EQUAL", units: [{ unitId: a }] } }));
    expect(await refused(previewQuotaSchedule(db.direct, { companyId: OTHER, associationId: id, quotaBasis: { basis: "EQUAL", units: [{ unitId: a }] } }))).toMatch(/Association not found/);
  });
});

describe("THE CONVENIENCE CANNOT BYPASS THE RULE: a computed schedule is judged exactly as a typed one", () => {
  it("a computation that comes back one point short (9999) is refused by quotaScheduleFailures, and nothing is written", async () => {
    const [a, b, c] = [unit("01"), unit("02"), unit("03")];
    // The arithmetic "forgets" the remainder: 3333 x 3.
    h.wrong = (real) => ({ ...real, quotas: real.quotas.map((q) => ({ ...q, basisPoints: 3333, tookRemainder: false })), remainder: null });
    const message = await refused(tx((t) => createAssociation(t, { companyId: C, name: "Short", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "EQUAL", units: [a, b, c].map((unitId) => ({ unitId })) } })));
    expect(message).toBe("Participation Quotas refused: The quotas add up to 99.99%. They must add up to exactly 100%.");
    expect(db.all("participationQuota")).toEqual([]);
    expect(db.all("association")).toEqual([]);
  });

  it("a computation that balances with a NEGATIVE share (-2000 and 12000) is refused by the rule's range check", async () => {
    const [a, b] = [unit("01"), unit("02")];
    h.wrong = (real) => ({ ...real, quotas: real.quotas.map((q, i) => ({ ...q, basisPoints: i === 0 ? -2000 : 12_000 })) });
    const message = await refused(tx((t) => createAssociation(t, { companyId: C, name: "Negative", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "EQUAL", units: [a, b].map((unitId) => ({ unitId })) } })));
    expect(message).toContain("Unit 01's quota must be more than 0% and no more than 100%.");
    expect(db.all("participationQuota")).toEqual([]);
  });

  it("with the REAL arithmetic: a Unit whose share rounds to 0% is refused by the rule, not saved as zero and not bumped to one", async () => {
    const [cupboard, tower] = [unit("01", { sizeSqm: 1 }), unit("02", { sizeSqm: 20_001 })];
    const quotaBasis = { basis: "AREA" as const, units: [cupboard, tower].map((unitId) => ({ unitId })) };
    const message = await refused(tx((t) => createAssociation(t, { companyId: C, name: "Cupboard", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis })));
    expect(message).toBe("Participation Quotas refused: Unit 01's quota must be more than 0% and no more than 100%.");
    expect(db.all("participationQuota")).toEqual([]);
    // The preview shows the same refusal beside the figures instead of throwing them away.
    const preview = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis });
    expect(preview.balanced).toBe(false);
    expect(preview.failures).toEqual(["Unit 01's quota must be more than 0% and no more than 100%."]);
    expect(preview.quotas.map((q) => q.basisPoints)).toEqual([0, 10_000]);
  });

  it("a computed schedule that leaves an attached Unit off is refused: the basis covers the whole building or nothing saves", async () => {
    const [a, b, c] = [unit("01"), unit("02"), unit("03")];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Cover", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "EQUAL", units: [a, b, c].map((unitId) => ({ unitId })) } }));
    const message = await refused(tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-07-01"), quotas: [], quotaBasis: { basis: "EQUAL", units: [a, b].map((unitId) => ({ unitId })) } })));
    expect(message).toBe("Participation Quotas refused: Unit 03 is in the Association but has no quota.");
    expect(db.all("participationQuota").filter((q) => q.version === 2)).toEqual([]);
  });

  it("two Units recorded as taking the remainder are refused after the write (the stored rows are re-read)", async () => {
    const [a, b, c] = [unit("01"), unit("02"), unit("03")];
    h.wrong = (real) => ({ ...real, quotas: real.quotas.map((q, i) => ({ ...q, tookRemainder: i < 2 })) });
    const message = await refused(tx((t) => createAssociation(t, { companyId: C, name: "Two holders", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "EQUAL", units: [a, b, c].map((unitId) => ({ unitId })) } })));
    expect(message).toMatch(/Invariant broken after write: 2 Units are recorded as taking the rounding remainder/);
  });
});
