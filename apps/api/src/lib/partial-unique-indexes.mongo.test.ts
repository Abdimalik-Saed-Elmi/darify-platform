import { spawnSync } from "child_process";
import path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BSON, MongoClient, type Db } from "mongodb";
import {
  assertCutoffNotAfterReleaseWindowStart,
  assertCutoffNotBeforeReleaseWindow,
  assertCutoffNotInFuture,
  parseReleaseWindowStart,
  parseUniquenessCutoff,
} from "@/config/uniqueness-cutoff";
import { applyPartialUniqueIndexes, dropPartialUniqueIndexes, PARTIAL_UNIQUE_INDEXES, type RunCommand } from "./partial-unique-indexes";

/**
 * Tier 2 partial unique indexes against a REAL local mongod (synthetic data only).
 * Runs only when TIER2_INDEX_TEST_URL is set, and only against 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27118/?replicaSet=rs0&directConnection=true npx vitest run src/lib/partial-unique-indexes.mongo.test.ts
 * It uses its own database (tier2_index_test), dropped before each case.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "tier2_index_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);

const C = new BSON.ObjectId("000000000000000000000c01");
const at = (iso: string) => new Date(iso);
const T = at("2026-12-04T06:00:00Z");

describe.skipIf(!local)("partial unique indexes on a real mongod", () => {
  let client: MongoClient;
  let db: Db;
  let run: RunCommand;

  beforeAll(async () => {
    client = new MongoClient(URL!);
    await client.connect();
    db = client.db(DB);
    run = async (command) => BSON.EJSON.serialize(await db.command(BSON.EJSON.deserialize(command, { relaxed: false })), { relaxed: false });
  });
  afterAll(async () => {
    await db?.dropDatabase();
    await client?.close();
  });
  beforeEach(async () => {
    await db.dropDatabase();
  });

  const names = async (collection: string) => (await db.collection(collection).indexes()).map((i) => i.name);

  for (const index of PARTIAL_UNIQUE_INDEXES) {
    const field = Object.keys(index.key).find((k) => k !== "companyId") ?? "companyId";
    // A document the index covers also meets its equality filters (M14: isDeleted false), and the first
    // value of an $in; a $type filter is met by the string value itself.
    const covered = Object.fromEntries(
      Object.entries(index.extraFilter ?? {})
        .map(([k, v]) => [k, (v as { $in?: unknown[] } | null)?.$in?.[0] ?? v])
        .filter(([, v]) => v === null || typeof v !== "object"),
    );
    const doc = (value: string, createdAt: Date) => ({ companyId: C, ...covered, [field]: value, createdAt, amount: 1 });

    describe(index.name, () => {
      it("tolerates duplicates created before T: the index builds and reads are unaffected", async () => {
        await db.collection(index.collection).insertMany([doc("DUP-1", at("2026-11-01T00:00:00Z")), doc("DUP-1", at("2026-11-02T00:00:00Z"))]);
        const out = await applyPartialUniqueIndexes(run, T, { indexes: [index] });
        expect(out.ok).toBe(true);
        expect(out.reports[0].state).toBe("CREATED");
        expect(await names(index.collection)).toContain(index.name);
        expect(await db.collection(index.collection).countDocuments({ [field]: "DUP-1" })).toBe(2);
        // Idempotent: a second run leaves it alone.
        const again = await applyPartialUniqueIndexes(run, T, { indexes: [index] });
        expect(again.reports[0].state).toBe("EXISTS");
      });

      it("refuses a collision after T (E11000), and a historical value may be reused only before T", async () => {
        await db.collection(index.collection).insertOne(doc("OLD-1", at("2026-11-01T00:00:00Z")));
        await applyPartialUniqueIndexes(run, T, { indexes: [index] });
        await db.collection(index.collection).insertOne(doc("NEW-1", at("2026-12-05T00:00:00Z")));
        await expect(db.collection(index.collection).insertOne(doc("NEW-1", at("2026-12-06T00:00:00Z")))).rejects.toThrow(/E11000/);
        // The index covers only documents from T: it cannot stop a new document reusing a HISTORICAL
        // value. That is why the counters start above the historical maximum (plan D2, gap b4).
        await expect(db.collection(index.collection).insertOne(doc("OLD-1", at("2026-12-06T00:00:00Z")))).resolves.toBeTruthy();
      });

      it("REFUSES TO BUILD when T is earlier than an existing duplicate, says why, and leaves nothing behind", async () => {
        await db.collection(index.collection).insertMany([doc("DUP-2", at("2026-12-10T00:00:00Z")), doc("DUP-2", at("2026-12-11T00:00:00Z"))]);
        const out = await applyPartialUniqueIndexes(run, T, { indexes: [index] });
        expect(out.ok).toBe(false);
        expect(out.reports[0].state).toBe("DUPLICATES");
        expect(out.reports[0].detail).toMatch(/1 duplicate group\(s\) \(2 documents\).*2026-12-11T00:00:00\.000Z.*too early/);
        expect(await names(index.collection)).not.toContain(index.name);
      });
    });
  }

  it("all or nothing: when one index fails its check, no other index is created", async () => {
    if (PARTIAL_UNIQUE_INDEXES.length < 2) return; // meaningful once M2 adds the receipt index
    const [first, second] = PARTIAL_UNIQUE_INDEXES;
    const f2 = Object.keys(second.key).find((k) => k !== "companyId")!;
    await db.collection(second.collection).insertMany([
      { companyId: C, [f2]: "X", createdAt: at("2026-12-10T00:00:00Z") },
      { companyId: C, [f2]: "X", createdAt: at("2026-12-10T00:00:01Z") },
    ]);
    const out = await applyPartialUniqueIndexes(run, T);
    expect(out.ok).toBe(false);
    expect(await names(first.collection)).not.toContain(first.name);
  });

  it("a plain, non-unique index on the same key (Prisma's @@index) stands beside the partial unique one, which still refuses", async () => {
    const index = PARTIAL_UNIQUE_INDEXES.find((i) => i.name === "one_platform_waafi_attempt_per_company")!;
    await db.collection(index.collection).createIndex(index.key, { name: "platform_waafipay_transactions_companyId_idx" });
    const out = await applyPartialUniqueIndexes(run, T, { indexes: [index] });
    expect(out.reports[0].state).toBe("CREATED");
    expect(await names(index.collection)).toEqual(expect.arrayContaining(["platform_waafipay_transactions_companyId_idx", index.name]));
    const doc = (status: string) => ({ companyId: C, status, createdAt: at("2026-12-10T00:00:00Z") });
    await db.collection(index.collection).insertOne(doc("PENDING"));
    await expect(db.collection(index.collection).insertOne(doc("PROCESSING"))).rejects.toThrow(/E11000/);
    await expect(db.collection(index.collection).insertOne(doc("FAILED"))).resolves.toBeTruthy();
  });

  it("a non-partial unique on the same key (e.g. an @@unique pushed by db push) is a CONFLICT, not replaced", async () => {
    const index = PARTIAL_UNIQUE_INDEXES[0];
    await db.collection(index.collection).createIndex(index.key, { unique: true, name: "pushed_by_prisma" });
    const out = await applyPartialUniqueIndexes(run, T, { indexes: [index] });
    expect(out.ok).toBe(false);
    expect(out.reports[0].state).toBe("CONFLICT");
    expect(await names(index.collection)).toEqual(expect.arrayContaining(["pushed_by_prisma"]));
    expect(await names(index.collection)).not.toContain(index.name);
  });

  it("--down drops only its own indexes", async () => {
    const index = PARTIAL_UNIQUE_INDEXES[0];
    await db.collection(index.collection).insertOne({ companyId: C, createdAt: at("2026-11-01T00:00:00Z") });
    await db.collection(index.collection).createIndex({ createdAt: 1 }, { name: "someone_elses" });
    await applyPartialUniqueIndexes(run, T, { indexes: [index] });
    await dropPartialUniqueIndexes(run, { indexes: [index] });
    expect(await names(index.collection)).toEqual(expect.arrayContaining(["someone_elses"]));
    expect(await names(index.collection)).not.toContain(index.name);
  });

  describe("scripts/indexes-up.ts as a process", () => {
    const root = path.resolve(__dirname, "..", "..");
    const script = (env: Record<string, string | undefined>, args: string[]) =>
      spawnSync(process.execPath, [require.resolve("ts-node/dist/bin.js"), "--transpile-only", "scripts/indexes-up.ts", ...args], {
        cwd: root,
        env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env },
        encoding: "utf8",
        timeout: 120_000,
      });
    const dbUrl = () => URL!.replace(/\/(\?|$)/, `/${DB}$1`);
    /** A T the script accepts: not later than now (RC3). The synthetic duplicates below are after it. */
    const PAST_T = "2026-01-04T06:00:00Z";
    /** Q4-6: the release window opened at T (D1's default), so T is accepted. */
    const WINDOW = PAST_T;

    it("RC3: refuses (exit 2) a UNIQUENESS_CUTOFF later than now, says so, and creates nothing (also with --dry-run)", async () => {
      const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      for (const args of [["--confirm-database", DB], ["--confirm-database", DB, "--dry-run"]]) {
        const r = script({ DATABASE_URL: dbUrl(), UNIQUENESS_CUTOFF: future }, args);
        expect(r.status).toBe(2);
        expect(r.stderr).toMatch(/REFUSED: UNIQUENESS_CUTOFF=.* is later than now/);
        expect(r.stdout).not.toMatch(/CREATED|EXISTS/);
      }
      for (const index of PARTIAL_UNIQUE_INDEXES) {
        const exists = (await db.listCollections({ name: index.collection }).toArray()).length > 0;
        if (exists) expect(await names(index.collection)).not.toContain(index.name);
      }
      expect(await db.listCollections().toArray()).toEqual([]);
    }, 120_000);

    it("Q4-6: refuses (exit 2) a UNIQUENESS_CUTOFF earlier than RELEASE_WINDOW_START, says so, and creates nothing (also with --dry-run)", async () => {
      const env = { DATABASE_URL: dbUrl(), UNIQUENESS_CUTOFF: "2025-06-01T00:00:00Z", RELEASE_WINDOW_START: WINDOW };
      for (const args of [["--confirm-database", DB], ["--confirm-database", DB, "--dry-run"]]) {
        const r = script(env, args);
        expect(r.status).toBe(2);
        expect(r.stderr).toMatch(
          /REFUSED: UNIQUENESS_CUTOFF=2025-06-01T00:00:00\.000Z is earlier than the release window start RELEASE_WINDOW_START=2026-01-04T06:00:00\.000Z/,
        );
        expect(r.stdout).not.toMatch(/CREATED|EXISTS|WOULD_CREATE/);
      }
      expect(await db.listCollections().toArray()).toEqual([]);
    }, 120_000);

    it("Q4-6: refuses (exit 2) without RELEASE_WINDOW_START (no default) or with a zone-less one, and creates nothing", async () => {
      const missing = script({ DATABASE_URL: dbUrl(), UNIQUENESS_CUTOFF: PAST_T }, ["--confirm-database", DB]);
      expect(missing.status).toBe(2);
      expect(missing.stderr).toMatch(/REFUSED: RELEASE_WINDOW_START is not set/);
      const zoneless = script({ DATABASE_URL: dbUrl(), UNIQUENESS_CUTOFF: PAST_T, RELEASE_WINDOW_START: "2026-01-04T06:00:00" }, ["--confirm-database", DB, "--dry-run"]);
      expect(zoneless.status).toBe(2);
      expect(zoneless.stderr).toMatch(/RELEASE_WINDOW_START="2026-01-04T06:00:00" is not an ISO 8601 instant with an explicit zone/);
      expect(await db.listCollections().toArray()).toEqual([]);
    }, 120_000);

    it("ledger item 3 edge (D1): refuses (exit 2) a UNIQUENESS_CUTOFF LATER than RELEASE_WINDOW_START, says so, and creates nothing (also with --dry-run)", async () => {
      // One hour into the window, still before now: RC3 and Q4-6's lower bound accept it; D1 does not.
      const env = { DATABASE_URL: dbUrl(), UNIQUENESS_CUTOFF: "2026-01-04T07:00:00Z", RELEASE_WINDOW_START: WINDOW };
      for (const args of [["--confirm-database", DB], ["--confirm-database", DB, "--dry-run"]]) {
        const r = script(env, args);
        expect(r.status).toBe(2);
        expect(r.stderr).toMatch(
          /REFUSED: UNIQUENESS_CUTOFF=2026-01-04T07:00:00\.000Z is later than the release window start RELEASE_WINDOW_START=2026-01-04T06:00:00\.000Z/,
        );
        expect(r.stdout).not.toMatch(/CREATED|EXISTS|WOULD_CREATE/);
      }
      // One millisecond after the start is refused too: T must BE the start instant.
      const ms = script({ ...env, UNIQUENESS_CUTOFF: "2026-01-04T06:00:00.001Z" }, ["--confirm-database", DB, "--dry-run"]);
      expect(ms.status).toBe(2);
      expect(await db.listCollections().toArray()).toEqual([]);
    }, 120_000);

    it("D1: T equal to the window start is accepted, also written in another zone; --down needs no window", async () => {
      const env = { DATABASE_URL: dbUrl(), UNIQUENESS_CUTOFF: "2026-01-04T09:00:00+03:00", RELEASE_WINDOW_START: WINDOW };
      const r = script(env, ["--confirm-database", DB]);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toMatch(/cutoff T \(UNIQUENESS_CUTOFF\) = 2026-01-04T06:00:00\.000Z/);
      expect(r.stdout).toMatch(/release window start \(RELEASE_WINDOW_START\) = 2026-01-04T06:00:00\.000Z/);
      expect(script({ DATABASE_URL: dbUrl() }, ["--confirm-database", DB, "--down"]).status).toBe(0);
    }, 120_000);

    it("exits non-zero with a clear message when T is earlier than a duplicate, and creates nothing", async () => {
      const index = PARTIAL_UNIQUE_INDEXES[0];
      const field = Object.keys(index.key).find((k) => k !== "companyId") ?? "companyId";
      await db.collection(index.collection).insertMany([
        { companyId: C, [field]: "D", createdAt: at("2026-12-10T00:00:00Z") },
        { companyId: C, [field]: "D", createdAt: at("2026-12-10T00:00:01Z") },
      ]);
      const r = script({ DATABASE_URL: dbUrl(), UNIQUENESS_CUTOFF: PAST_T, RELEASE_WINDOW_START: WINDOW }, ["--confirm-database", DB]);
      expect(r.status).toBe(1);
      expect(r.stdout + r.stderr).toMatch(/DUPLICATES.*too early/);
      expect(r.stderr).toMatch(/FAILED/);
      expect(await names(index.collection)).not.toContain(index.name);
    }, 120_000);

    it("refuses (exit 2) without UNIQUENESS_CUTOFF, without DATABASE_URL, or with the wrong --confirm-database", () => {
      expect(script({ DATABASE_URL: dbUrl() }, ["--confirm-database", DB]).status).toBe(2);
      expect(script({ UNIQUENESS_CUTOFF: PAST_T }, ["--confirm-database", DB]).status).toBe(2);
      const wrong = script({ DATABASE_URL: dbUrl(), UNIQUENESS_CUTOFF: PAST_T }, ["--confirm-database", "production"]);
      expect(wrong.status).toBe(2);
      expect(wrong.stderr).toMatch(/--confirm-database must be "tier2_index_test"/);
    }, 120_000);

    it("builds, then reports EXISTS on a re-run (idempotent)", async () => {
      const env = { DATABASE_URL: dbUrl(), UNIQUENESS_CUTOFF: PAST_T, RELEASE_WINDOW_START: WINDOW };
      expect(script(env, ["--confirm-database", DB]).status).toBe(0);
      const again = script(env, ["--confirm-database", DB]);
      expect(again.status).toBe(0);
      expect(again.stdout).toMatch(/EXISTS/);
    }, 120_000);
  });
});

describe("UNIQUENESS_CUTOFF parsing (no default)", () => {
  it("refuses a missing, zone-less or invalid value", () => {
    expect(() => parseUniquenessCutoff(undefined)).toThrow(/not set/);
    expect(() => parseUniquenessCutoff("")).toThrow(/not set/);
    expect(() => parseUniquenessCutoff("2026-12-04T06:00:00")).toThrow(/explicit zone/);
    expect(() => parseUniquenessCutoff("2026-12-04")).toThrow(/explicit zone/);
    expect(() => parseUniquenessCutoff("2026-13-45T06:00:00Z")).toThrow(/not a valid date/);
  });
  it("RC3: a T later than now is refused; now itself and earlier are accepted", () => {
    const now = new Date("2026-11-06T12:00:00Z");
    expect(() => assertCutoffNotInFuture(new Date("2026-11-06T12:00:00.001Z"), now)).toThrow(/later than now/);
    expect(() => assertCutoffNotInFuture(new Date("2026-12-04T06:00:00Z"), now)).toThrow(/later than now/);
    expect(() => assertCutoffNotInFuture(now, now)).not.toThrow();
    expect(() => assertCutoffNotInFuture(new Date("2026-11-01T00:00:00Z"), now)).not.toThrow();
  });
  it("Q4-6: RELEASE_WINDOW_START has no default; T earlier than it is refused, T at or after it accepted", () => {
    expect(() => parseReleaseWindowStart(undefined)).toThrow(/RELEASE_WINDOW_START is not set/);
    expect(() => parseReleaseWindowStart("2026-12-04")).toThrow(/explicit zone/);
    expect(() => parseReleaseWindowStart("2026-13-45T06:00:00Z")).toThrow(/not a valid date/);
    const start = parseReleaseWindowStart("2026-12-04T09:00:00+03:00");
    expect(start.toISOString()).toBe("2026-12-04T06:00:00.000Z");
    expect(() => assertCutoffNotBeforeReleaseWindow(new Date("2026-12-04T05:59:59.999Z"), start)).toThrow(/earlier than the release window start/);
    expect(() => assertCutoffNotBeforeReleaseWindow(new Date("2025-01-01T00:00:00Z"), start)).toThrow(/earlier than the release window start/);
    expect(() => assertCutoffNotBeforeReleaseWindow(start, start)).not.toThrow();
    expect(() => assertCutoffNotBeforeReleaseWindow(new Date("2026-12-04T06:30:00Z"), start)).not.toThrow();
  });
  it("ledger item 3 edge (D1): T later than RELEASE_WINDOW_START is refused, so with the lower bound T must equal it", () => {
    const start = parseReleaseWindowStart("2026-12-04T09:00:00+03:00");
    expect(() => assertCutoffNotAfterReleaseWindowStart(new Date("2026-12-04T06:00:00.001Z"), start)).toThrow(
      /later than the release window start/,
    );
    expect(() => assertCutoffNotAfterReleaseWindowStart(new Date("2026-12-04T06:30:00Z"), start)).toThrow(/later than the release window start/);
    expect(() => assertCutoffNotAfterReleaseWindowStart(parseUniquenessCutoff("2026-12-04T06:00:00Z"), start)).not.toThrow();
    // Both checks together: exactly one instant passes.
    const both = (t: string) => {
      const cutoff = new Date(t);
      assertCutoffNotBeforeReleaseWindow(cutoff, start);
      assertCutoffNotAfterReleaseWindowStart(cutoff, start);
    };
    expect(() => both("2026-12-04T05:59:59.999Z")).toThrow(/earlier/);
    expect(() => both("2026-12-04T06:00:00.000Z")).not.toThrow();
    expect(() => both("2026-12-04T06:00:00.001Z")).toThrow(/later/);
  });
  it("accepts an ISO instant with Z or an offset", () => {
    expect(parseUniquenessCutoff("2026-12-04T06:00:00Z").toISOString()).toBe("2026-12-04T06:00:00.000Z");
    expect(parseUniquenessCutoff("2026-12-04T09:00:00+03:00").toISOString()).toBe("2026-12-04T06:00:00.000Z");
  });
});
