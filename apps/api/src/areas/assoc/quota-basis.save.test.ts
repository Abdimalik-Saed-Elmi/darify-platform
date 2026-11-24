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
/**
 * The head owner every building tick must name, and the administrator who records it (the owner's
 * ruling of 23 November 2026, 17:00 section 2). Seeded into every database this file makes - it
 * makes a fresh one in three places - and BEFORE any transaction opens, never from inside one.
 */
const HEAD_OWNER = "dddddddddddddddddddddddd";
const HEAD = { ownerPersonId: HEAD_OWNER, actor: { userId: "u1", role: "ADMIN", companyId: C } };
const withHeadOwner = (fresh: FakePrisma) => {
  fresh.seed("person", { id: HEAD_OWNER, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false });
  return fresh;
};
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
  db = withHeadOwner(new FakePrisma({ schema: true }));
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
      expect(preview.remainder?.units.map((x) => x.unitId), sent.join(",")).toEqual([low]);
      expect(preview.quotas.map((q) => q.unitId), sent.join(",")).toEqual([low, mid, high]);
    }
  });

  it("AREA: reads each Unit's recorded size, snapshots it, and the largest fractional part takes the point", async () => {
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
      // 4854.36, 3398.05, 1747.57: one point, to the largest fractional part - the least valuable Unit.
      { unitId: a, basisPoints: 4854, basis: "VALUE", basisInputThousandths: 250_000_000, tookRemainder: false },
      { unitId: b, basisPoints: 3398, basis: "VALUE", basisInputThousandths: 175_000_000, tookRemainder: false },
      { unitId: c, basisPoints: 1748, basis: "VALUE", basisInputThousandths: 90_000_000, tookRemainder: true },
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
    // RE-DERIVED from the stored rows alone: floor(10000 x kept / total kept), plus ONE point on each marked row.
    const total = stored.reduce((n, q) => n + (q.basisInputThousandths as bigint), 0n);
    const floors = stored.map((q) => Number((10_000n * (q.basisInputThousandths as bigint)) / total));
    const left = 10_000 - floors.reduce((x, y) => x + y, 0);
    expect(left).toBe(2);
    expect(stored.filter((q) => q.tookRemainder)).toHaveLength(left);
    expect(stored.map((q, i) => floors[i] + (q.tookRemainder ? 1 : 0))).toEqual(stored.map((q) => q.basisPoints));
    // 3076.92, 4615.38, 2307.69: the two points go to .92 and .69, one each (it was 4617 to the largest Unit).
    expect(stored.map((q) => q.basisPoints)).toEqual([3077, 4615, 2308]);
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

  it("the save reports every Unit that took a leftover point", async () => {
    const [a, b, c] = [unit("01"), unit("02"), unit("03")];
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Report", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: a, basisPoints: 10_000 }] }));
    const result = await tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-02-01"), attach: [b, c], quotas: [], quotaBasis: { basis: "EQUAL", units: [a, b, c].map((unitId) => ({ unitId })) } }));
    expect(result).toEqual({ version: 2, remainder: { unitIds: [a], points: 1 } });
  });
});

describe("the building tick takes a basis too (the whole building in one save)", () => {
  it("attaches every Unit named under the basis and stores how the figures were reached", async () => {
    db.seed("building", { id: BUILDING, companyId: C, propertyId: property, name: "Hodan Towers", isDeleted: false });
    const [a, b, c] = [unit("01"), unit("02"), unit("03")];
    const done = await tx((t) =>
      attachAssocBuilding(t, { ...HEAD, companyId: C, buildingId: BUILDING, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA", quotas: [], quotaBasis: { basis: "EQUAL", units: [a, b, c].map((unitId) => ({ unitId })) } }, { isModuleOn: () => true }),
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
        { ...HEAD, companyId: C, buildingId: BUILDING, associationId: id, effectiveFrom: d("2026-03-01"), votingRule: "BY_QUOTA", quotas: [], quotaBasis: { basis: "AREA", units: [a, b, c].map((unitId) => ({ unitId })) } },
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

  it("shows the figures, names the Unit that took the point and the rule with its tie-break, and writes no row of any kind", async () => {
    const [a, b, c] = [unit("01"), unit("02"), unit("03")];
    const before = JSON.stringify([db.all("participationQuota"), db.all("assocUnit"), db.all("association")]);
    const preview = await previewQuotaSchedule(readOnlyClient(db.direct, NO_WRITES), { companyId: C, quotaBasis: { basis: "EQUAL", units: [c, b, a].map((unitId) => ({ unitId })) } });
    expect(preview).toEqual({
      basis: "EQUAL",
      basisInputUnit: "EQUAL_SHARE",
      quotas: [
        { unitId: a, unitNumber: "01", label: "01", basisInputThousandths: 1000, basisPoints: 3334, percent: "33.34%", tookRemainder: true },
        { unitId: b, unitNumber: "02", label: "02", basisInputThousandths: 1000, basisPoints: 3333, percent: "33.33%", tookRemainder: false },
        { unitId: c, unitNumber: "03", label: "03", basisInputThousandths: 1000, basisPoints: 3333, percent: "33.33%", tookRemainder: false },
      ],
      sum: 10_000,
      remainder: {
        points: 1,
        percent: "0.01%",
        rule: "LARGEST_REMAINDER_TIES_BY_UNIT_NUMBER_ASCENDING",
        units: [{ unitId: a, unitNumber: "01", label: "01" }],
        // ONE Unit: "takes it" (the whole 0.01%), not "one point of it"; the rule in the singular, and its
        // tie clause with an antecedent of its own ("where fractional parts tie", not "where those are equal").
        sentence: "Rounding left 0.01% over, and one Unit takes it: Unit 01. The leftover goes to the Unit with the largest fractional part; where fractional parts tie, to the first in order of unit number, ascending.",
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
    expect(whole.remainder?.units.map((x) => x.unitNumber)).toEqual(["01"]);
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

  describe("THE COUNT CHECK after the write: the rows marked `tookRemainder` are EXACTLY as many as the points rounding left over", () => {
    const equal = (ids: string[]) => ({ basis: "EQUAL" as const, units: ids.map((unitId) => ({ unitId })) });
    const create = (name: string, ids: string[]) => tx((t) => createAssociation(t, { companyId: C, name, effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: equal(ids) }));

    it("ONE TOO MANY: three equal Units leave 1 point; two rows marked is refused, and nothing is kept", async () => {
      const ids = [unit("01"), unit("02"), unit("03")];
      h.wrong = (real) => ({ ...real, quotas: real.quotas.map((q, i) => ({ ...q, tookRemainder: i < 2 })) });
      expect(await refused(create("Too many", ids))).toBe("Invariant broken after write: 2 Unit(s) are recorded as taking a leftover point on 2026-01-01, and rounding left 1 point(s) over; the two must be equal");
      expect(db.all("participationQuota")).toEqual([]);
      expect(db.all("association")).toEqual([]);
    });

    it("ONE TOO FEW: seven equal Units leave 4 points; three rows marked is refused (a point somebody holds with nobody named)", async () => {
      const ids = ["01", "02", "03", "04", "05", "06", "07"].map((n) => unit(n));
      // The figures are left right (1429 x 4 + 1428 x 3 = 10000), so the sum check passes: only the count can catch it.
      h.wrong = (real) => ({ ...real, quotas: real.quotas.map((q, i) => ({ ...q, tookRemainder: i < 3 })) });
      expect(await refused(create("Too few", ids))).toBe("Invariant broken after write: 3 Unit(s) are recorded as taking a leftover point on 2026-01-01, and rounding left 4 point(s) over; the two must be equal");
      expect(db.all("participationQuota")).toEqual([]);
    });

    it("NONE MARKED where a point was left: 3334 + 3333 + 3333 with no row marked is refused (the old silent remainder)", async () => {
      const ids = [unit("01"), unit("02"), unit("03")];
      h.wrong = (real) => ({ ...real, quotas: real.quotas.map((q) => ({ ...q, tookRemainder: false })), remainder: null });
      expect(await refused(create("Silent", ids))).toMatch(/0 Unit\(s\) are recorded as taking a leftover point on 2026-01-01, and rounding left 1 point\(s\) over/);
      expect(db.all("participationQuota")).toEqual([]);
    });

    it("ONE MARKED where NOTHING was left: four equal Units divide exactly; a marked row is refused (somebody named who took nothing)", async () => {
      const ids = ["01", "02", "03", "04"].map((n) => unit(n));
      h.wrong = (real) => ({ ...real, quotas: real.quotas.map((q, i) => ({ ...q, tookRemainder: i === 0 })) });
      expect(await refused(create("Named for nothing", ids))).toMatch(/1 Unit\(s\) are recorded as taking a leftover point on 2026-01-01, and rounding left 0 point\(s\) over/);
      expect(db.all("participationQuota")).toEqual([]);
    });

    it("THE COUNT IS TAKEN FROM THE STORED ROWS, not from what the computation said it left: a computation that lies about its own remainder is still held to the rows", async () => {
      // Sixty of seventy marked is right; the computation's own report says 1. The check does not read the report.
      const ids = Array.from({ length: 70 }, (_, i) => unit(String(i + 1)));
      h.wrong = (real) => ({ ...real, remainder: { unitIds: [real.quotas[0].unitId], points: 1 } });
      const { id } = await create("Seventy", ids);
      expect(rows(id).filter((r) => r.tookRemainder)).toHaveLength(60);
      // And the old rule's schedule - all sixty points on one Unit, one row marked - is refused by the same count.
      const [first] = ids;
      h.wrong = (real) => ({ ...real, quotas: real.quotas.map((q) => ({ ...q, basisPoints: 142 + (q.unitId === first ? 60 : 0), tookRemainder: q.unitId === first })) });
      const message = await refused(tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-02-01"), quotas: [], quotaBasis: equal(ids) })));
      expect(message).toBe("Invariant broken after write: 1 Unit(s) are recorded as taking a leftover point on 2026-02-01, and rounding left 60 point(s) over; the two must be equal");
      expect(db.all("participationQuota").filter((q) => q.version === 2)).toEqual([]);
    });

    it("a computed row that stores NO figure it was computed from is refused by name: the count cannot be taken from a row with nothing to count from", async () => {
      const ids = [unit("01"), unit("02"), unit("03")];
      h.wrong = (real) => ({ ...real, quotas: real.quotas.map((q, i) => (i === 2 ? { ...q, basisInputThousandths: undefined as unknown as number } : q)) });
      expect(await refused(create("No figure", ids))).toBe("Invariant broken after write: 1 quota(s) in force on 2026-01-01 were computed from a basis and store no figure it was computed from");
      expect(db.all("participationQuota")).toEqual([]);
    });

    it("a schedule typed as figures marks nobody and is not held to a count: 3334 + 3333 + 3333 by hand saves", async () => {
      const [a, b, c] = [unit("01"), unit("02"), unit("03")];
      const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "By hand", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: a, basisPoints: 3334 }, { unitId: b, basisPoints: 3333 }, { unitId: c, basisPoints: 3333 }] }));
      expect(rows(id).map((r) => [r.basisPoints, r.tookRemainder])).toEqual([[3334, false], [3333, false], [3333, false]]);
    });

    it("a re-base closes the old marked rows: version 1's sixty flags are not counted against version 2", async () => {
      const ids = Array.from({ length: 70 }, (_, i) => unit(String(i + 1), { sizeSqm: 50 }));
      const { id } = await create("Rebase seventy", ids);
      // Seven of the seventy are detached: 63 equal Units are 158 each, 46 left.
      const result = await tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-03-01"), detach: ids.slice(63), quotas: [], quotaBasis: equal(ids.slice(0, 63)) }));
      expect(result.remainder?.points).toBe(46);
      expect(rows(id, 1).filter((r) => r.tookRemainder)).toHaveLength(60);
      expect(rows(id, 2).filter((r) => r.tookRemainder)).toHaveLength(46);
    });
  });
});

describe("THE OWNER'S RULING, 18 November 2026 20:15: largest remainder, one point to a Unit, ties by unit number ascending", () => {
  const equal = (ids: string[]) => ({ basis: "EQUAL" as const, units: ids.map((unitId) => ({ unitId })) });
  const SENTENCE_RULE = "The leftover goes to the Units with the largest fractional parts; where those are equal, in order of unit number, ascending.";

  it("HIS 70-UNIT CASE, saved: 142 each and 60 left; sixty rows carry a point, the shares are 143 and 142, and the worst gap between two owners is ONE basis point", async () => {
    // Sent in reverse, so the order of the payload is not what hands the points out.
    const ids = Array.from({ length: 70 }, (_, i) => unit(String(i + 1)));
    const quotaBasis = equal([...ids].reverse());
    const preview = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis });
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Seventy flats", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis }));
    const stored = rows(id);
    const got = stored.map((r) => r.basisPoints);
    expect(got.reduce((x, y) => x + y, 0)).toBe(10_000);
    expect([...new Set(got)].sort()).toEqual([142, 143]);
    expect(stored.filter((r) => r.tookRemainder)).toHaveLength(60);
    expect(stored.every((r) => r.basisPoints === (r.tookRemainder ? 143 : 142))).toBe(true);
    // THE NUMBER THE RULING IS ABOUT: one, not sixty.
    expect(Math.max(...got) - Math.min(...got)).toBe(1);
    // Units 1 to 60 took a point and 61 to 70 did not: by unit number, ascending, read as a number.
    expect(stored.filter((r) => r.tookRemainder).map((r) => r.unitId)).toEqual(ids.slice(0, 60));

    // THE PREVIEW NAMES EVERY ONE OF THEM, keeps the size of the whole leftover, and says the rule and its tie-break.
    expect(preview.sum).toBe(10_000);
    expect(preview.balanced).toBe(true);
    expect(preview.remainder).toMatchObject({ points: 60, percent: "0.6%", rule: "LARGEST_REMAINDER_TIES_BY_UNIT_NUMBER_ASCENDING" });
    // EVERY ONE of the sixty is in `units` - that is "the screen says which units".
    expect(preview.remainder?.units).toEqual(ids.slice(0, 60).map((unitId, i) => ({ unitId, unitNumber: String(i + 1), label: String(i + 1) })));
    // THE SENTENCE is bounded: the count, the size, six names, the rest counted, and the rule. Not sixty names.
    expect(preview.remainder?.sentence).toBe(`Rounding left 0.6% over. 60 Units take 0.01% each: Unit 1, Unit 2, Unit 3, Unit 4, Unit 5, Unit 6 and 54 others. ${SENTENCE_RULE}`);
    expect(preview.remainder?.sentence).not.toContain("Unit 7");
    expect(preview.quotas.map((q) => [q.unitId, q.basisPoints, q.tookRemainder])).toEqual(stored.map((r) => [r.unitId, r.basisPoints, r.tookRemainder]));
    // And the read names them too: the screen that shows a saved schedule has the same sixty.
    const view = await readAssociation(db.direct, C, id, d("2026-01-01"));
    expect(view.units.filter((x) => x.tookRemainder).map((x) => x.unitNumber)).toEqual(Array.from({ length: 60 }, (_, i) => String(i + 1)));
    expect(view.history.quotaSchedules[0].quotas.filter((q) => q.tookRemainder)).toHaveLength(60);
  });

  it("SEVEN Units, saved: 1428 each and 4 left; four rows carry a point, and the sum is exactly 10000", async () => {
    const ids = ["1", "2", "3", "4", "5", "6", "7"].map((n) => unit(n));
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Seven", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: equal(ids) }));
    expect(rows(id).map((r) => [r.basisPoints, r.tookRemainder])).toEqual([[1429, true], [1429, true], [1429, true], [1429, true], [1428, false], [1428, false], [1428, false]]);
    expect(rows(id).reduce((n, r) => n + r.basisPoints, 0)).toBe(10_000);
  });

  it("THE TIE-BREAK IS UNIT NUMBER, ASCENDING, READ AS A NUMBER: of 2, 9 and 10 with two points to give, 2 and 9 take them", async () => {
    // Sizes 1, 1 and 4: 1666.67, 1666.67, 6666.67 - three equal fractional parts and two points. (10, 2, 1
    // could not tell the orders apart: 1 is first as a number and as text.) Here every other order gives
    // a different pair: as text "10" < "2" < "9" gives 10 and 2; descending gives 10 and 9; by size gives
    // 10 first; by the payload gives 9 and 10; by id gives 9 and 10.
    const [u9, u10, u2] = [unit("9", { sizeSqm: 10 }), unit("10", { sizeSqm: 40 }), unit("2", { sizeSqm: 10 })];
    const quotaBasis = { basis: "AREA" as const, units: [u9, u10, u2].map((unitId) => ({ unitId })) };
    const preview = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis });
    expect(preview.quotas.map((q) => [q.unitNumber, q.basisPoints, q.tookRemainder])).toEqual([["2", 1667, true], ["9", 1667, true], ["10", 6666, false]]);
    expect(preview.remainder?.units.map((x) => x.unitNumber)).toEqual(["2", "9"]);
    expect(preview.remainder?.rule).toBe("LARGEST_REMAINDER_TIES_BY_UNIT_NUMBER_ASCENDING");
    expect(preview.remainder?.sentence).toBe(`Rounding left 0.02% over. 2 Units take 0.01% each: Unit 2, Unit 9. ${SENTENCE_RULE}`);
    const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Two nine ten", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis }));
    expect(rows(id).filter((r) => r.tookRemainder).map((r) => r.unitId)).toEqual([u2, u9]);
    expect(rows(id).reduce((n, r) => n + r.basisPoints, 0)).toBe(10_000);
  });

  it("THE SENTENCE NAMES AT MOST SIX and counts the rest; `units` always has them all", async () => {
    const reset = () => {
      db = withHeadOwner(new FakePrisma({ schema: true }));
      property = db.seed("property", { companyId: C, name: "Hodan Towers", isDeleted: false }).id as string;
    };
    const equalOf = async (count: number) => {
      reset();
      const preview = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis: equal(Array.from({ length: count }, (_, i) => unit(String(i + 1)))) });
      return { sentence: preview.remainder?.sentence, points: preview.remainder?.points, listed: preview.remainder?.units.length };
    };
    // 19 equal Units leave 6: all six are named and nobody is "others".
    expect(await equalOf(19)).toEqual({ points: 6, listed: 6, sentence: `Rounding left 0.06% over. 6 Units take 0.01% each: Unit 1, Unit 2, Unit 3, Unit 4, Unit 5, Unit 6. ${SENTENCE_RULE}` });
    // 27 equal Units leave 10: six names and "4 others", and all ten in the list.
    expect(await equalOf(27)).toEqual({ points: 10, listed: 10, sentence: `Rounding left 0.1% over. 10 Units take 0.01% each: Unit 1, Unit 2, Unit 3, Unit 4, Unit 5, Unit 6 and 4 others. ${SENTENCE_RULE}` });
    // SEVEN points, for "1 other" in the singular. No equal-share building leaves exactly seven (the
    // count would have to divide 9993), so by area: seven Units of 10 beside one of 340 are 243.90 x 7
    // and 8292.68 - seven points, and the seven small Units have the larger fractional part.
    reset();
    const ids = [...Array.from({ length: 7 }, (_, i) => unit(String(i + 1), { sizeSqm: 10 })), unit("8", { sizeSqm: 340 })];
    const seven = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis: { basis: "AREA", units: ids.map((unitId) => ({ unitId })) } });
    expect(seven.quotas.map((q) => q.basisPoints)).toEqual([244, 244, 244, 244, 244, 244, 244, 8292]);
    expect(seven.remainder?.units.map((x) => x.unitNumber)).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
    expect(seven.remainder?.sentence).toBe(`Rounding left 0.07% over. 7 Units take 0.01% each: Unit 1, Unit 2, Unit 3, Unit 4, Unit 5, Unit 6 and 1 other. ${SENTENCE_RULE}`);
  });

  describe("TWO UNITS OF ONE NUMBER are never named alike", () => {
    const BLOCK_D = "dddddddddddddddddddddddd";
    const seedBuildings = () => {
      db.seed("building", { id: BUILDING, companyId: C, propertyId: property, name: "Hodan Towers", isDeleted: false });
      db.seed("building", { id: BLOCK_D, companyId: C, propertyId: property, name: "Block D", isDeleted: false });
    };

    it("two A-1s in two Buildings, both taking a point: each is named with its Building, and the sentence says what orders them", async () => {
      seedBuildings();
      // Sizes 10, 10 and 40: three equal fractional parts, two points - both A-1s take one, the lower id first.
      const first = unit("A-1", { id: "111111111111111111111111", buildingId: BLOCK_D, sizeSqm: 10 });
      const second = unit("A-1", { id: "222222222222222222222222", buildingId: BUILDING, sizeSqm: 10 });
      const big = unit("B-9", { sizeSqm: 40 });
      const preview = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis: { basis: "AREA", units: [big, second, first].map((unitId) => ({ unitId })) } });
      expect(preview.remainder?.units).toEqual([
        { unitId: first, unitNumber: "A-1", label: "A-1 in Block D" },
        { unitId: second, unitNumber: "A-1", label: "A-1 in Hodan Towers" },
      ]);
      expect(preview.remainder?.sentence).toBe(
        "Rounding left 0.02% over. 2 Units take 0.01% each: Unit A-1 in Block D, Unit A-1 in Hodan Towers. The leftover goes to the Units with the largest fractional parts; where those are equal, in order of unit number, ascending; Units with the same number, in order of their record id.",
      );
      expect(preview.remainder?.sentence).not.toContain("Unit A-1, Unit A-1");
      // The rows carry the same names; a Unit whose number nobody shares keeps its plain number.
      expect(preview.quotas.map((q) => [q.unitNumber, q.label])).toEqual([["A-1", "A-1 in Block D"], ["A-1", "A-1 in Hodan Towers"], ["B-9", "B-9"]]);
    });

    it("two of one number in the SAME Building fall back to the record id: the Building would not tell them apart", async () => {
      seedBuildings();
      const first = unit("A-1", { id: "111111111111111111111111", sizeSqm: 10 });
      const second = unit("A-1", { id: "222222222222222222222222", sizeSqm: 10 });
      const big = unit("B-9", { sizeSqm: 40 });
      const preview = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis: { basis: "AREA", units: [big, second, first].map((unitId) => ({ unitId })) } });
      expect(preview.remainder?.units.map((x) => x.label)).toEqual(["A-1 (record 111111111111111111111111)", "A-1 (record 222222222222222222222222)"]);
    });

    it("ONE read of Buildings, however many Buildings share the number: three A-1s in three Buildings are named from a single findMany", async () => {
      seedBuildings();
      const BLOCK_E = "eeeeeeeeeeeeeeeeeeeeeeee";
      db.seed("building", { id: BLOCK_E, companyId: C, propertyId: property, name: "Block E", isDeleted: false });
      const ids = [unit("A-1", { buildingId: BLOCK_D }), unit("A-1", { buildingId: BUILDING }), unit("A-1", { buildingId: BLOCK_E })];
      let buildingReads = 0;
      const counting = new Proxy(db.direct, {
        get: (target, prop, receiver) => {
          if (prop === "building") buildingReads += 1;
          return Reflect.get(target, prop, receiver);
        },
      });
      const preview = await previewQuotaSchedule(counting, { companyId: C, quotaBasis: equal(ids) });
      expect(preview.quotas.map((q) => q.label)).toEqual(["A-1 in Block D", "A-1 in Hodan Towers", "A-1 in Block E"]);
      // Not one a Building (3), and not once for the refusals and again for the sentence (2).
      expect(buildingReads).toBe(1);
    });

    it("THE SAVE'S REFUSALS name them apart too: a caller that skips the preview is not told 'Unit A-1' about one of two", async () => {
      seedBuildings();
      const sized = unit("A-1", { id: "111111111111111111111111", buildingId: BLOCK_D, sizeSqm: 50 });
      const unsized = unit("A-1", { id: "222222222222222222222222", buildingId: BUILDING });
      // (a) the computation's refusal, through create: WHICH A-1 has no size.
      const byArea = { basis: "AREA" as const, units: [sized, unsized].map((unitId) => ({ unitId })) };
      const noSize = await refused(tx((t) => createAssociation(t, { companyId: C, name: "No size", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: byArea })));
      expect(noSize).toBe("Participation Quotas refused: Unit A-1 in Hodan Towers has no size recorded, so its share by area cannot be worked out. Record its size, or choose another basis.");
      // The preview says the same thing in the same words.
      expect(await refused(previewQuotaSchedule(db.direct, { companyId: C, quotaBasis: byArea }))).toBe(noSize);
      // (b) "no value is typed" on a basis that takes none, through create.
      const typed = await refused(tx((t) => createAssociation(t, { companyId: C, name: "Typed", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: { basis: "EQUAL", units: [{ unitId: sized }, { unitId: unsized, value: 5 }] } })));
      expect(typed).toBe("Participation Quotas refused: Equal shares need no number, so no value is typed (Unit A-1 in Hodan Towers). Choose the VALUE basis to type values.");
      // (c) the RULE's refusal, through a membership change: a re-base that leaves one of the two off.
      const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Both", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: equal([sized, unsized]) }));
      const leftOff = await refused(tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-02-01"), quotas: [], quotaBasis: equal([unsized]) })));
      expect(leftOff).toBe("Participation Quotas refused: Unit A-1 in Block D is in the Association but has no quota.");
      // (d) and the same refusal for figures typed by hand: the label is the rule's, not the basis's.
      const byHand = await refused(tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-02-01"), quotas: [{ unitId: sized, basisPoints: 10_000 }] })));
      expect(byHand).toBe("Participation Quotas refused: Unit A-1 in Hodan Towers is in the Association but has no quota.");
    });

    it("THE BUILDING TICK's refusal names them apart: two A-1s in one Building, by their record ids", async () => {
      seedBuildings();
      const sized = unit("A-1", { id: "111111111111111111111111", sizeSqm: 50 });
      unit("A-1", { id: "222222222222222222222222" });
      const message = await refused(
        tx((t) => attachAssocBuilding(t, { ...HEAD, companyId: C, buildingId: BUILDING, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA", quotas: [], quotaBasis: { basis: "AREA", units: [sized, "222222222222222222222222"].map((unitId) => ({ unitId })) } }, { isModuleOn: () => true })),
      );
      expect(message).toContain("Unit A-1 (record 222222222222222222222222) has no size recorded");
      expect(message).not.toContain("Unit A-1 has no size recorded");
    });

    it("a Building of ANOTHER company gives no name: the label falls to the record id, and that company's Building name is not read out", async () => {
      seedBuildings();
      const THEIRS = "ffffffffffffffffffffffff";
      db.seed("building", { id: THEIRS, companyId: OTHER, propertyId: property, name: "Their Secret Tower", isDeleted: false });
      const first = unit("A-1", { id: "111111111111111111111111", buildingId: THEIRS });
      const second = unit("A-1", { id: "222222222222222222222222", buildingId: BLOCK_D });
      const preview = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis: equal([first, second]) });
      expect(preview.quotas.map((q) => q.label)).toEqual(["A-1 (record 111111111111111111111111)", "A-1 in Block D"]);
      expect(JSON.stringify(preview)).not.toContain("Their Secret Tower");
    });

    it("the two are found though they do NOT arrive side by side: another Unit sits between them in the ids, in storage and in the payload", async () => {
      seedBuildings();
      // The save's rule-refusal reads its Units by id (`unitLabelsFor`), in whatever order the store
      // returns them: here A-1, B-9, A-1. Finding a repeat by looking at a Unit's neighbours is only
      // right once they have been put in unit-number order.
      const first = unit("A-1", { id: "111111111111111111111111", buildingId: BLOCK_D });
      const between = unit("B-9", { id: "222222222222222222222222" });
      const second = unit("A-1", { id: "333333333333333333333333", buildingId: BUILDING });
      const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Apart", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: equal([first, between, second]) }));
      const message = await refused(tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-02-01"), quotas: [{ unitId: first, basisPoints: 5000 }, { unitId: between, basisPoints: 5000 }] })));
      expect(message).toBe("Participation Quotas refused: Unit A-1 in Hodan Towers is in the Association but has no quota.");
      // And through the basis door, where the refusal comes before anything is sorted for the tie-break.
      const typed = await refused(previewQuotaSchedule(db.direct, { companyId: C, quotaBasis: { basis: "EQUAL", units: [{ unitId: first }, { unitId: between }, { unitId: second, value: 9 }] } }));
      expect(typed).toBe("Participation Quotas refused: Equal shares need no number, so no value is typed (Unit A-1 in Hodan Towers). Choose the VALUE basis to type values.");
    });

    it("an ordinary building reads no Building at all: the extra read happens only when a number repeats", async () => {
      seedBuildings();
      const ids = [unit("1"), unit("2"), unit("3")];
      let buildingReads = 0;
      const counting = new Proxy(db.direct, {
        get: (target, prop, receiver) => {
          if (prop === "building") buildingReads += 1;
          return Reflect.get(target, prop, receiver);
        },
      });
      const preview = await previewQuotaSchedule(counting, { companyId: C, quotaBasis: equal(ids) });
      expect(buildingReads).toBe(0);
      expect(preview.remainder?.sentence).toBe("Rounding left 0.01% over, and one Unit takes it: Unit 1. The leftover goes to the Unit with the largest fractional part; where fractional parts tie, to the first in order of unit number, ascending.");
    });
  });

  describe("ONE ORDER: 'unit number, ascending' is the house order (compareUnitNumbers), then the id - in the tie-break and in the read", () => {
    // Seven equal Units, four points. The house order lists letter-prefixed numbers FIRST (G01, G02, 1,
    // 2, 10, 11, 20); the comparator this replaced read them LAST (1, 2, 10, 11, 20, G01, G02).
    const LETTERED = ["10", "G02", "2", "20", "G01", "11", "1"];
    it("A LETTER-PREFIXED BUILDING: G01 and G02 are first, so they take points - and the read lists the Units in that same order", async () => {
      const ids = Object.fromEntries(LETTERED.map((n) => [n, unit(n)]));
      const quotaBasis = equal(LETTERED.map((n) => ids[n]));
      const preview = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis });
      expect(preview.quotas.map((q) => q.unitNumber)).toEqual(["G01", "G02", "1", "2", "10", "11", "20"]);
      expect(preview.remainder?.units.map((x) => x.unitNumber)).toEqual(["G01", "G02", "1", "2"]);
      const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Shops below", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis }));
      expect(rows(id).filter((r) => r.tookRemainder).map((r) => r.unitId)).toEqual(["G01", "G02", "1", "2"].map((n) => ids[n]));
      // THE READ: the same order, so the four listed first are the four that took a point.
      const view = await readAssociation(db.direct, C, id, d("2026-01-01"));
      expect(view.units.map((x) => [x.unitNumber, x.tookRemainder])).toEqual([["G01", true], ["G02", true], ["1", true], ["2", true], ["10", false], ["11", false], ["20", false]]);
    });

    it("AN ALL-NUMERIC BUILDING: nothing moves - the house order and the comparator it replaced agree, in the tie-break and in the read", async () => {
      // The old comparator, written out here so the claim is checked and not remembered.
      const old = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
      const numbers = ["1", "2", "9", "10", "11", "20", "99", "100", "101", "1001", "70", "7", "33"];
      const ids = Object.fromEntries(numbers.map((n) => [n, unit(n)]));
      const quotaBasis = equal([...numbers].reverse().map((n) => ids[n]));
      const preview = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis });
      const byOld = [...numbers].sort(old);
      expect(preview.quotas.map((q) => q.unitNumber)).toEqual(byOld);
      // 13 Units: 769 each, 3 left - the same three under either order.
      expect(preview.remainder?.units.map((x) => x.unitNumber)).toEqual(byOld.slice(0, 3));
      expect(byOld.slice(0, 3)).toEqual(["1", "2", "7"]);
      const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Numbers only", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis }));
      const view = await readAssociation(db.direct, C, id, d("2026-01-01"));
      expect(view.units.map((x) => x.unitNumber)).toEqual(byOld);
    });

    it("THE READ falls to the id for two Units of one number: its order does not depend on the order the rows were stored in", async () => {
      const high = unit("5", { id: "999999999999999999999999" });
      const low = unit("5", { id: "111111111111111111111111" });
      const other = unit("4");
      const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Fives", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: equal([high, low, other]) }));
      const view = await readAssociation(db.direct, C, id, d("2026-01-01"));
      expect(view.units.map((x) => x.unitId)).toEqual([other, low, high]);
      expect(view.units.map((x) => x.tookRemainder)).toEqual([true, false, false]);
    });

    it("numbers that differ only in CASE are one number to the house order, and the id settles them", async () => {
      const upper = unit("A1", { id: "222222222222222222222222" });
      const lower = unit("a1", { id: "111111111111111111111111" });
      const third = unit("B1", { id: "333333333333333333333333" });
      for (const sent of [[upper, lower, third], [third, lower, upper]]) {
        const preview = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis: equal(sent) });
        expect(preview.remainder?.units.map((x) => x.unitId), sent.join(",")).toEqual([lower]);
      }
    });
  });

  it("a LARGER fractional part still comes before a lower unit number: the tie-break only breaks ties", async () => {
    // 33, 70, 70 of 173: 1907.51, 4046.24, 4046.24. One point; Unit 3 has the largest fraction and takes it over Units 1 and 2.
    const [u1, u2, u3] = [unit("1", { sizeSqm: 70 }), unit("2", { sizeSqm: 70 }), unit("3", { sizeSqm: 33 })];
    const preview = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis: { basis: "AREA", units: [u1, u2, u3].map((unitId) => ({ unitId })) } });
    expect(preview.quotas.map((q) => [q.unitNumber, q.basisPoints, q.tookRemainder])).toEqual([["1", 4046, false], ["2", 4046, false], ["3", 1908, true]]);
  });

  describe("DETERMINISM THROUGH ALL FOUR DOORS: the same Units in three payload orders, and the same Units take the points every time", () => {
    // Seven equal Units: 1428 each, 4 points, seven identical fractional parts - the tie-break decides
    // all four. The numbers are chosen so that every wrong order names a different four:
    //   as numbers, ascending (the rule):  1, 2, 9, 10
    //   as text:                           1, 10, 100, 11
    //   descending:                        100, 20, 11, 10
    //   by id (ids run AGAINST the numbers): 100, 20, 11, 10
    const NUMBERS = ["1", "2", "9", "10", "11", "20", "100"];
    const idOf = (n: string) => `7${String(999 - Number(n)).padStart(23, "0")}`;
    const ORDERS: Record<string, string[]> = {
      "as numbered": ["1", "2", "9", "10", "11", "20", "100"],
      reversed: ["100", "20", "11", "10", "9", "2", "1"],
      shuffled: ["11", "100", "2", "20", "10", "1", "9"],
    };
    const EXPECTED = ["1", "2", "9", "10"];
    /** A fresh database each time: a Unit is in one Association at a time, so a door cannot be walked through twice on one. */
    const fresh = (seedOrder: string[]) => {
      db = withHeadOwner(new FakePrisma({ schema: true }));
      property = db.seed("property", { companyId: C, name: "Hodan Towers", isDeleted: false }).id as string;
      db.seed("building", { id: BUILDING, companyId: C, propertyId: property, name: "Hodan Towers", isDeleted: false });
      // Seeded in the payload's order too, so neither the order of the request nor the order of the rows in the collection can be what decides.
      for (const n of seedOrder) unit(n, { id: idOf(n) });
    };
    const basis = (order: string[]) => equal(order.map(idOf));
    const numberOf = (unitId: string) => NUMBERS.find((n) => idOf(n) === unitId)!;
    const storedHolders = (associationId: string, version = 1) => rows(associationId, version).filter((r) => r.tookRemainder).map((r) => numberOf(r.unitId));
    const storedFigures = (associationId: string, version = 1) => Object.fromEntries(rows(associationId, version).map((r) => [numberOf(r.unitId), r.basisPoints]));
    const FIGURES = { "1": 1429, "2": 1429, "9": 1429, "10": 1429, "11": 1428, "20": 1428, "100": 1428 };

    for (const [name, order] of Object.entries(ORDERS)) {
      it(`the PREVIEW, sent ${name}`, async () => {
        fresh(order);
        const preview = await previewQuotaSchedule(db.direct, { companyId: C, quotaBasis: basis(order) });
        expect(preview.remainder?.units.map((x) => x.unitNumber)).toEqual(EXPECTED);
        expect(Object.fromEntries(preview.quotas.map((q) => [q.unitNumber, q.basisPoints]))).toEqual(FIGURES);
        expect(preview.sum).toBe(10_000);
      });

      it(`CREATE, sent ${name}`, async () => {
        fresh(order);
        const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Create", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: basis(order) }));
        expect(storedHolders(id)).toEqual(EXPECTED);
        expect(storedFigures(id)).toEqual(FIGURES);
      });

      it(`a MEMBERSHIP CHANGE, sent ${name}`, async () => {
        fresh(order);
        // One Unit by a typed figure first; the other six are attached and the whole schedule re-based, in the payload's order.
        const first = idOf(order[0]);
        const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Change", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: first, basisPoints: 10_000 }] }));
        const result = await tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-02-01"), attach: order.slice(1).map(idOf), quotas: [], quotaBasis: basis(order) }));
        expect(result.remainder?.unitIds.map(numberOf)).toEqual(EXPECTED);
        expect(storedHolders(id, 2)).toEqual(EXPECTED);
        expect(storedFigures(id, 2)).toEqual(FIGURES);
      });

      it(`the BUILDING TICK, sent ${name}`, async () => {
        fresh(order);
        const done = await tx((t) => attachAssocBuilding(t, { ...HEAD, companyId: C, buildingId: BUILDING, effectiveFrom: d("2026-01-01"), votingRule: "BY_QUOTA", quotas: [], quotaBasis: basis(order) }, { isModuleOn: () => true }));
        expect(storedHolders(done.associationId)).toEqual(EXPECTED);
        expect(storedFigures(done.associationId)).toEqual(FIGURES);
      });
    }

    it("and the same save twice gives the same figures: nothing moves between two identical saves", async () => {
      fresh(ORDERS.shuffled);
      const { id } = await tx((t) => createAssociation(t, { companyId: C, name: "Twice", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: basis(ORDERS.shuffled) }));
      await tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-02-01"), quotas: [], quotaBasis: basis(ORDERS.reversed) }));
      await tx((t) => changeMembership(t, { companyId: C, associationId: id, effectiveFrom: d("2026-03-01"), quotas: [], quotaBasis: basis(ORDERS["as numbered"]) }));
      for (const version of [1, 2, 3]) {
        expect(storedHolders(id, version), `version ${version}`).toEqual(EXPECTED);
        expect(storedFigures(id, version), `version ${version}`).toEqual(FIGURES);
      }
    });
  });
});
