import { spawnSync } from "child_process";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BSON, MongoClient, type Db } from "mongodb";

/**
 * Brief 6 item 1 (round 4 Q4-3): scripts/counter-floor-survey.ts as a process, against a REAL
 * local mongod with synthetic data only. Runs only when TIER2_INDEX_TEST_URL is set, and only
 * against 127.0.0.1 (the same switch as partial-unique-indexes.mongo.test.ts), e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27125/?replicaSet=rs0&directConnection=true npx vitest run src/lib/counter-floor-survey.mongo.test.ts
 * It uses its own database (tier2_floor_survey_test), dropped before each case.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "tier2_floor_survey_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);

const SANE = new BSON.ObjectId("0000000000000000000005a1");
const TYPO = new BSON.ObjectId("0000000000000000000007b0");
const at = new Date("2025-05-01T00:00:00Z");
const payment = (companyId: BSON.ObjectId, receiptNumber: string) => ({ companyId, receiptNumber, amount: 1, isDeleted: false, createdAt: at });
const receipts = (companyId: BSON.ObjectId, n: number) =>
  Array.from({ length: n }, (_, i) => payment(companyId, `RCP-2025-${String(i + 1).padStart(5, "0")}`));

describe.skipIf(!local)("scripts/counter-floor-survey.ts on a real mongod", () => {
  let client: MongoClient;
  let db: Db;
  const tmp = mkdtempSync(path.join(os.tmpdir(), "floor-survey-"));
  const root = path.resolve(__dirname, "..", "..");
  const dbUrl = () => URL!.replace(/\/(\?|$)/, `/${DB}$1`);
  const survey = (env: Record<string, string | undefined>, args: string[]) =>
    spawnSync(process.execPath, [require.resolve("ts-node/dist/bin.js"), "--transpile-only", "scripts/counter-floor-survey.ts", ...args], {
      cwd: root,
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env },
      encoding: "utf8",
      timeout: 120_000,
    });
  const snapshot = async () => {
    const out: Record<string, unknown> = {};
    for (const c of (await db.listCollections().toArray()).map((x) => x.name).sort()) {
      out[c] = { docs: await db.collection(c).find({}).sort({ _id: 1 }).toArray(), indexes: await db.collection(c).indexes() };
    }
    return JSON.stringify(out);
  };

  beforeAll(async () => {
    client = new MongoClient(URL!);
    await client.connect();
    db = client.db(DB);
  });
  afterAll(async () => {
    await db?.dropDatabase();
    await client?.close();
    rmSync(tmp, { recursive: true, force: true });
  });
  beforeEach(async () => {
    await db.dropDatabase();
  });

  it("a sane Company passes (exit 0), and the survey changes nothing", async () => {
    await db.collection("FinancialPayment").insertMany(receipts(SANE, 600));
    await db.collection("Invoice").insertMany([{ companyId: SANE, invoiceNumber: "INV-25-0073" }, { companyId: SANE, invoiceNumber: "INV-25-000004" }]);
    const before = await snapshot();
    const r = survey({ DATABASE_URL: dbUrl() }, ["--confirm-database", DB]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(new RegExp(`OK\\t${SANE.toHexString()}\\tRECEIPT\\t2025\\t600\\t600\\t600\\t1210\\t-`));
    expect(r.stdout).toMatch(new RegExp(`OK\\t${SANE.toHexString()}\\tINVOICE\\t25\\t4\\t2\\t2\\t14\\t-`));
    expect(await snapshot()).toBe(before);
  }, 120_000);

  it("a typo floor blocks (exit 1): RCP-2025-40000 against 600 receipts; the sane Company beside it stays OK", async () => {
    await db.collection("FinancialPayment").insertMany([...receipts(SANE, 600), ...receipts(TYPO, 599), payment(TYPO, "RCP-2025-40000")]);
    const before = await snapshot();
    const r = survey({ DATABASE_URL: dbUrl() }, ["--confirm-database", DB]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(new RegExp(`FLAGGED\\t${TYPO.toHexString()}\\tRECEIPT\\t2025\\t40000\\t600\\t600\\t1210`));
    expect(r.stdout).toMatch(new RegExp(`OK\\t${SANE.toHexString()}\\tRECEIPT`));
    expect(r.stderr).toMatch(/BLOCKED: 1 flagged floor\(s\) have no explanation/);
    expect(await snapshot()).toBe(before);
  }, 120_000);

  it("an explained floor passes (exit 0); an explanation of a different floor value does not", async () => {
    await db.collection("FinancialPayment").insertMany([...receipts(TYPO, 599), payment(TYPO, "RCP-2025-40000")]);
    const entry = { companyId: TYPO.toHexString(), kind: "RECEIPT", period: "2025", floor: 40000, reason: "Typed by hand in 2025; customers hold it, so new numbers continue above it", reviewedBy: "operator A" };
    const good = path.join(tmp, "good.json");
    writeFileSync(good, JSON.stringify({ explanations: [entry] }));
    const r = survey({ DATABASE_URL: dbUrl() }, ["--confirm-database", DB, "--explanations", good]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/EXPLAINED\t.*\t40000\t/);
    expect(r.stdout).toMatch(/explained by operator A: Typed by hand/);

    const stale = path.join(tmp, "stale.json");
    writeFileSync(stale, JSON.stringify({ explanations: [{ ...entry, floor: 39999 }] }));
    const s = survey({ DATABASE_URL: dbUrl() }, ["--confirm-database", DB, "--explanations", stale]);
    expect(s.status).toBe(1);
    expect(s.stdout).toMatch(/NOTE: explanation .* floor 39999 matches no flagged floor/);
  }, 120_000);

  it("refuses (exit 2, nothing read): no DATABASE_URL, a wrong --confirm-database, a missing or malformed explanations file", async () => {
    expect(survey({}, ["--confirm-database", DB]).status).toBe(2);
    const wrong = survey({ DATABASE_URL: dbUrl() }, ["--confirm-database", "production"]);
    expect(wrong.status).toBe(2);
    expect(wrong.stderr).toMatch(/REFUSED: --confirm-database must be "tier2_floor_survey_test"/);
    expect(survey({ DATABASE_URL: dbUrl() }, ["--confirm-database", DB, "--explanations", path.join(tmp, "none.json")]).status).toBe(2);
    const bad = path.join(tmp, "bad.json");
    writeFileSync(bad, JSON.stringify([{ companyId: TYPO.toHexString(), kind: "RECEIPT", period: "2025", floor: 1, reason: "", reviewedBy: "x" }]));
    const b = survey({ DATABASE_URL: dbUrl() }, ["--confirm-database", DB, "--explanations", bad]);
    expect(b.status).toBe(2);
    expect(b.stderr).toMatch(/reason/);
    expect(await db.listCollections().toArray()).toEqual([]);
  }, 120_000);
});
