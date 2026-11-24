import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";
import { changeMembership, createAssociation, previewQuotaSchedule, readAssociation } from "./association.service";

/**
 * The quota tool's stored figures against a REAL local mongod (synthetic data only), through Prisma.
 *
 * WHY THIS FILE EXISTS. `ParticipationQuota.basisInputThousandths` is a Prisma `BigInt`, which the
 * MongoDB connector stores as a 64-bit `Long`. Every other test of it runs on the in-memory client,
 * which stores whatever it is handed and hands it back: it cannot show what the real client does with
 * a number written to that column, with a document that has no such field, or with a Long on its way
 * back out. This repository has been caught by exactly that difference before (`{ acceptedAt: null }`
 * matched a missing field in the fake and not on mongod: user-invitation.service.ts), so the four
 * things below are WATCHED here rather than assumed:
 *   1. 57,000,000 round-trips: stored as the bigint 57_000_000_000n (past 32 bits), and the schedule
 *      re-derives from the stored rows alone;
 *   2. what a plain `number` written to the BigInt column becomes;
 *   3. a row from before the tool (no `basis`, no `basisInputThousandths`, no `tookRemainder`) reads
 *      as "entered by hand", with `tookRemainder` false, by every read the service makes: no backfill;
 *   4. what the service returns after a real read survives `JSON.stringify` (a BigInt does not).
 *
 * WHAT THE CLIENT DID, AND WHICH CLIENT. Cases 2, 2b and 3 are claims about a dependency, not about
 * this repository, so they carry a version: observed on 18 November 2026 with @prisma/client 6.19.2
 * (the `prisma` CLI that generated it is 6.12.0; package.json asks for ^6.19.0 and ^6.12.0) against
 * mongod 8.2. If an upgrade turns one of them red, the client's behaviour changed: read the case
 * before changing its expectation, because each one stands in front of something (2: a dropped
 * BigInt() is invisible on mongod; 2b: a fraction is never rounded into the column; 3: no backfill).
 *
 * RE-MEASURED ON THE ALIGNED PAIR (24 November 2026, item I), and the paragraph above is left exactly
 * as it was: the pair it names is the history, not a mistake to tidy away. The declaration carried the
 * skew (^6.19.0 against ^6.12.0, installed as client 6.19.2 against CLI 6.12.0); both are now pinned to
 * 6.19.2 exactly, query engine c2990dca. All six cases here were run on the SKEWED pair and then on the
 * ALIGNED pair in one session against a local replica-set mongod 8.2.5, FIVE MINUTES APART (03:23 and
 * 03:28; the first draft of this note said "an hour earlier" and the reports' own startTime fields say
 * five minutes - the figure is from the artifacts now). Green both times, so the alignment changed no
 * expectation in this file. One thing the artifacts do NOT carry is the pair itself: nothing in the JSON
 * report records a client or engine version, so this paragraph is a sentence where it ought to be a pin.
 * Asserting `Prisma.prismaVersion` in the suite would make it one.
 *
 * Runs only when ASSOC_MONGO_TEST_URL is set, and only against 127.0.0.1, e.g.
 *   ASSOC_MONGO_TEST_URL=mongodb://127.0.0.1:27141/assoc_quota_basis_test?replicaSet=rs0&directConnection=true npx vitest run src/areas/assoc/quota-basis.mongo.test.ts
 * It drops its own database before each case and at the end. The database name must end in _test.
 */
const URL = process.env.ASSOC_MONGO_TEST_URL;
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\/[a-z0-9_]+_test\?/.test(URL);
/*
 * ITS OWN DATABASE, not the one named in the URL (23 November 2026). All three
 * ASSOC_MONGO_TEST_URL suites used to share the URL's database AND drop it in `beforeEach`, so two
 * of them landing in one shard - where vitest runs files in parallel - meant one wiped the other's
 * rows mid-test. The failures read like product bugs ("Building not found", "Unit(s) not found",
 * a transaction aborted) and were nothing of the kind: run sequentially the same code passed.
 * Proved both ways before this was changed. Pattern copied from the TIER2 suites, which have always
 * each used their own database.
 */
const DB = "b_assoc_quota_test";
const dbUrl = () => {
  // `URL` is shadowed in this module by the env constant above, so the global is named explicitly.
  const u = new globalThis.URL(URL!);
  u.pathname = "/" + DB;
  return u.toString();
};

const C = "665f0000000000000000c001";
const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
/** The case that made the column a BigInt: a flat in Somali shillings. 57,000,000 is 57,000,000,000 thousandths. */
const VALUES = [57_000_000, 85_500_000, 42_750_000];
const KEPT = [57_000_000_000n, 85_500_000_000n, 42_750_000_000n];
/** The three fields the quota tool added. A row written before it has none of them. */
const TOOL_FIELDS = { basis: "", basisInputThousandths: "", tookRemainder: "" };

describe.skipIf(!local)("the quota tool's stored figures on a real mongod", { timeout: 120_000 }, () => {
  let prisma: PrismaClient;
  let units: string[];

  beforeAll(async () => {
    prisma = new PrismaClient({ ...sharedPrismaClientOptions, transactionOptions: { maxWait: 60_000, timeout: 120_000 }, datasourceUrl: dbUrl() });
    await prisma.$connect();
  }, 60_000);
  afterAll(async () => {
    await prisma?.$runCommandRaw({ dropDatabase: 1 });
    await prisma?.$disconnect();
  }, 60_000);
  beforeEach(async () => {
    await prisma.$runCommandRaw({ dropDatabase: 1 });
    units = [];
    for (let i = 1; i <= 3; i++) {
      const u = await prisma.unit.create({ data: { companyId: C, unitNumber: `0${i}`, floorNumber: i }, select: { id: true } });
      units.push(u.id);
    }
  }, 60_000);

  const byValue = () => ({ basis: "VALUE" as const, units: units.map((unitId, i) => ({ unitId, value: VALUES[i] })) });
  const saveByValue = (name = "Shillings") => prisma.$transaction((tx) => createAssociation(tx, { companyId: C, name, effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis: byValue() }));
  /** The stored BSON type of a field, straight from mongod ("long", "int", "double", "missing", ...). */
  const storedTypes = async (field: string): Promise<string[]> => {
    const out = (await prisma.$runCommandRaw({
      aggregate: "assoc_quotas",
      pipeline: [{ $sort: { version: 1, unitId: 1 } }, { $project: { _id: 0, t: { $type: `$${field}` } } }],
      cursor: {},
    })) as unknown as { cursor: { firstBatch: Array<{ t: string }> } };
    return out.cursor.firstBatch.map((r) => r.t);
  };

  it("1. 57,000,000 ROUND-TRIPS: stored as a 64-bit Long, read back as the bigint 57_000_000_000n, and the schedule re-derives from the stored rows alone", async () => {
    const { id } = await saveByValue();
    const stored = await prisma.participationQuota.findMany({ where: { associationId: id }, orderBy: [{ unitId: "asc" }] });
    expect(stored.map((q) => q.unitId)).toEqual(units);
    expect(stored.map((q) => q.basisInputThousandths)).toEqual(KEPT);
    expect(stored.every((q) => typeof q.basisInputThousandths === "bigint")).toBe(true);
    // In the database itself it is a Long: 57,000,000,000 does not fit the 32-bit int the column once was.
    expect(await storedTypes("basisInputThousandths")).toEqual(["long", "long", "long"]);
    expect(stored.every((q) => (q.basisInputThousandths as bigint) > 2_147_483_647n)).toBe(true);

    // The audit's arithmetic, from the stored rows and nothing else.
    const total = stored.reduce((n, q) => n + (q.basisInputThousandths as bigint), 0n);
    const floors = stored.map((q) => Number((10_000n * (q.basisInputThousandths as bigint)) / total));
    const left = 10_000 - floors.reduce((x, y) => x + y, 0);
    expect(left).toBe(2);
    // 3076.92, 4615.38, 2307.69: two points, one each to the two largest fractional parts. As many
    // rows are marked as points were left, and each marked row holds its floor plus ONE.
    expect(stored.filter((q) => q.tookRemainder).map((q) => q.unitId)).toEqual([units[0], units[2]]);
    expect(stored.map((q, i) => floors[i] + (q.tookRemainder ? 1 : 0))).toEqual(stored.map((q) => q.basisPoints));
    expect(stored.map((q) => [q.basisPoints, q.basis])).toEqual([
      [3077, "VALUE"],
      [4615, "VALUE"],
      [2308, "VALUE"],
    ]);
    // And what the preview showed before the save is what the save stored.
    const preview = await previewQuotaSchedule(prisma, { companyId: C, quotaBasis: byValue() });
    expect(preview.quotas.map((q) => [q.basisPoints, BigInt(q.basisInputThousandths), q.tookRemainder])).toEqual(stored.map((q) => [q.basisPoints, q.basisInputThousandths, q.tookRemainder]));
  });

  it("2. a plain NUMBER written to the BigInt column is SILENTLY COERCED by the real client: stored as a Long and read back as a bigint, with no error", async () => {
    // The service writes BigInt(...). This is what happens if somebody drops that conversion: nothing
    // refuses it. So a test on the real client cannot catch the missing conversion by a thrown error,
    // and the in-memory client (which keeps the number as a number) is the one that shows it.
    const associationId = "665f0000000000000000a001";
    const row = (unitId: string, basisInputThousandths: number | bigint) => ({ companyId: C, associationId, unitId, basisPoints: 5000, version: 1, effectiveFrom: d("2026-01-01"), effectiveTo: null, basis: "VALUE", basisInputThousandths });
    await prisma.participationQuota.create({ data: row(units[0], 57_000_000_000), select: { id: true } }); // a number, past 32 bits
    await prisma.participationQuota.create({ data: row(units[1], 1000), select: { id: true } }); // a number that would fit an int32
    await prisma.participationQuota.create({ data: row(units[2], 57_000_000_000n), select: { id: true } }); // the bigint the service writes
    const stored = await prisma.participationQuota.findMany({ where: { associationId }, orderBy: [{ unitId: "asc" }] });
    expect(stored.map((q) => q.basisInputThousandths)).toEqual([57_000_000_000n, 1000n, 57_000_000_000n]);
    expect(stored.every((q) => typeof q.basisInputThousandths === "bigint")).toBe(true);
    // Stored alike whichever was written, small figures included: never an int or a double beside the Longs.
    expect(await storedTypes("basisInputThousandths")).toEqual(["long", "long", "long"]);
  });

  it("2b. a number with a FRACTION written to the BigInt column is refused by the real client, not rounded", async () => {
    const data = { companyId: C, associationId: "665f0000000000000000a001", unitId: units[0], basisPoints: 10_000, version: 1, effectiveFrom: d("2026-01-01"), effectiveTo: null, basis: "VALUE", basisInputThousandths: 85_500.5 };
    await expect(prisma.participationQuota.create({ data, select: { id: true } })).rejects.toThrow();
    expect(await prisma.participationQuota.count()).toBe(0);
  });

  it("3. A ROW FROM BEFORE THE TOOL (no basis, no basisInputThousandths, no tookRemainder) reads as 'entered by hand' by every read the service makes: no backfill is needed", async () => {
    // Written by the service as typed figures, then the three fields are REMOVED from the stored
    // documents, which is how every quota row written before 18 November 2026 looks.
    //
    // WHAT THIS RESTS ON, and it is a deliberate choice in the schema: `tookRemainder` is a REQUIRED
    // `Boolean @default(false)`. This repository's more common way to add a flag to an existing
    // collection is the optional `Boolean? @default(false)` (isUtilityOnly, fromSecurityDeposit), and
    // with that the client hands back NULL for a missing field, not false. The reviewer of this item
    // proved it: with `Boolean?` and a regenerated client, the whole-document read below returned
    // [6000, null, null, null] against the [6000, null, null, false] expected, and this case went red.
    // So the required Boolean with a default is what makes "no backfill is needed" true. Do not relax
    // it to `Boolean?` to match the neighbours without backfilling every existing quota row first. (I
    // had reported this case as impossible to plant because no line of this repository stands behind
    // it; the line is in prisma/schema.prisma.)
    const { id } = await prisma.$transaction((tx) =>
      createAssociation(tx, { companyId: C, name: "Before the tool", effectiveFrom: d("2026-01-01"), quotas: [{ unitId: units[0], basisPoints: 6000 }, { unitId: units[1], basisPoints: 4000 }] }),
    );
    await prisma.$runCommandRaw({ update: "assoc_quotas", updates: [{ q: {}, u: { $unset: TOOL_FIELDS }, multi: true }] });
    for (const field of Object.keys(TOOL_FIELDS)) expect(await storedTypes(field), field).toEqual(["missing", "missing"]);

    // (a) the whole-document read (readAssociation, periodOwnersForAssociation)
    const whole = await prisma.participationQuota.findMany({ where: { associationId: id }, orderBy: [{ unitId: "asc" }] });
    expect(whole.map((q) => [q.basisPoints, q.basis, q.basisInputThousandths, q.tookRemainder])).toEqual([
      [6000, null, null, false],
      [4000, null, null, false],
    ]);
    // (b) the select of changeMembership's post-write re-proof
    const reproof = await prisma.participationQuota.findMany({ where: { associationId: id }, orderBy: [{ unitId: "asc" }], select: { unitId: true, basisPoints: true, tookRemainder: true, effectiveFrom: true, effectiveTo: true } });
    expect(reproof.map((q) => [q.basisPoints, q.tookRemainder])).toEqual([
      [6000, false],
      [4000, false],
    ]);
    // (c) the narrow select of the levy run
    const narrow = await prisma.participationQuota.findMany({ where: { associationId: id }, orderBy: [{ unitId: "asc" }], select: { unitId: true, basisPoints: true } });
    expect(narrow).toEqual([
      { unitId: units[0], basisPoints: 6000 },
      { unitId: units[1], basisPoints: 4000 },
    ]);
    // A filter on the flag does not find a row that never had it, and does not lose one either.
    expect(await prisma.participationQuota.count({ where: { associationId: id, tookRemainder: true } })).toBe(0);

    // The service's own read of them, and as JSON.
    const view = await readAssociation(prisma, C, id, d("2026-02-01"));
    expect(view.quotaSum).toBe(10_000);
    expect(view.units.map((u) => [u.quotaBasisPoints, u.quotaBasis, u.quotaBasisInputThousandths, u.tookRemainder])).toEqual([
      [6000, null, null, false],
      [4000, null, null, false],
    ]);
    expect(view.history.quotaSchedules.map((s) => [s.version, s.basis, s.sum])).toEqual([[1, null, 10_000]]);
    expect(() => JSON.stringify(view)).not.toThrow();

    // And a schedule BY BASIS is written on top of them: the old rows are closed and re-proved with the
    // new ones (the post-write check reads every row of the Association, the legacy ones included).
    const result = await prisma.$transaction((tx) =>
      changeMembership(tx, { companyId: C, associationId: id, effectiveFrom: d("2026-06-01"), attach: [units[2]], quotas: [], quotaBasis: { basis: "EQUAL", units: units.map((unitId) => ({ unitId })) } }),
    );
    expect(result).toEqual({ version: 2, remainder: { unitIds: [units[0]], points: 1 } });
    const after = await readAssociation(prisma, C, id, d("2026-06-01"));
    expect(after.units.map((u) => [u.quotaBasisPoints, u.quotaBasis, u.quotaBasisInputThousandths, u.tookRemainder])).toEqual([
      [3334, "EQUAL", 1000, true],
      [3333, "EQUAL", 1000, false],
      [3333, "EQUAL", 1000, false],
    ]);
    expect(after.history.quotaSchedules.map((s) => [s.version, s.basis, s.sum])).toEqual([
      [1, null, 10_000],
      [2, "EQUAL", 10_000],
    ]);
    // Version 1 is still without the three fields: closed, never edited, never backfilled.
    expect(await storedTypes("tookRemainder")).toEqual(["missing", "missing", "bool", "bool", "bool"]);
  });

  it("4. what the service returns after a REAL read survives JSON.stringify, with the kept figure as a plain number", async () => {
    const { id } = await saveByValue();
    // The trap, shown: the rows as Prisma returns them cannot be made into JSON at all.
    const raw = await prisma.participationQuota.findMany({ where: { associationId: id } });
    expect(() => JSON.stringify(raw)).toThrow(/BigInt/);

    const view = await readAssociation(prisma, C, id, d("2026-01-01"));
    const kept = KEPT.map(Number);
    expect(view.units.map((u) => u.quotaBasisInputThousandths)).toEqual(kept);
    expect(view.units.every((u) => typeof u.quotaBasisInputThousandths === "number")).toBe(true);
    const wire = JSON.parse(JSON.stringify(view)) as { units: Array<{ quotaBasisInputThousandths: number; quotaBasisPoints: number }>; history: { quotaSchedules: Array<{ quotas: Array<{ basisInputThousandths: number }> }> } };
    expect(wire.units.map((u) => u.quotaBasisInputThousandths)).toEqual(kept);
    expect(wire.units.map((u) => u.quotaBasisPoints)).toEqual([3077, 4615, 2308]);
    expect(wire.history.quotaSchedules[0].quotas.map((q) => q.basisInputThousandths)).toEqual(kept);
  });

  it("5. THE OWNER'S 70-UNIT CASE on the real client: sixty rows marked, 143 and 142, one basis point between any two, and the post-write count read the stored Longs", async () => {
    // WHY HERE AS WELL: the count check after the write re-reads `basisInputThousandths` and counts the
    // leftover from it. On the in-memory client that is whatever was handed in; on mongod it is a Long
    // that comes back as a bigint. This is the check running on what the real client returns.
    await prisma.$runCommandRaw({ dropDatabase: 1 });
    const seventy: string[] = [];
    // Created in reverse, and sent in reverse, so neither the ids nor the payload run with the numbers.
    for (let n = 70; n >= 1; n--) seventy.push((await prisma.unit.create({ data: { companyId: C, unitNumber: String(n), floorNumber: 1 }, select: { id: true } })).id);
    const quotaBasis = { basis: "EQUAL" as const, units: seventy.map((unitId) => ({ unitId })) };
    const { id } = await prisma.$transaction((tx) => createAssociation(tx, { companyId: C, name: "Seventy flats", effectiveFrom: d("2026-01-01"), quotas: [], quotaBasis }));
    const stored = await prisma.participationQuota.findMany({ where: { associationId: id } });
    const got = stored.map((q) => q.basisPoints);
    expect(got.reduce((x, y) => x + y, 0)).toBe(10_000);
    expect([...new Set(got)].sort()).toEqual([142, 143]);
    expect(Math.max(...got) - Math.min(...got)).toBe(1);
    expect(stored.filter((q) => q.tookRemainder)).toHaveLength(60);
    expect(stored.every((q) => q.basisPoints === (q.tookRemainder ? 143 : 142))).toBe(true);
    // Units 1 to 60, by unit number ascending: `seventy` was created 70 down to 1, so number n is seventy[70 - n].
    const holders = new Set(stored.filter((q) => q.tookRemainder).map((q) => q.unitId));
    expect([...holders].sort()).toEqual(seventy.slice(10).sort());
    const view = await readAssociation(prisma, C, id, d("2026-01-01"));
    expect(view.units.filter((u) => u.tookRemainder).map((u) => u.unitNumber)).toEqual(Array.from({ length: 60 }, (_, i) => String(i + 1)));
    const preview = await previewQuotaSchedule(prisma, { companyId: C, quotaBasis });
    expect(preview.remainder).toMatchObject({ points: 60, percent: "0.6%", rule: "LARGEST_REMAINDER_TIES_BY_UNIT_NUMBER_ASCENDING" });
    expect(preview.remainder?.units.map((u) => u.unitNumber)).toEqual(Array.from({ length: 60 }, (_, i) => String(i + 1)));
  });
});
