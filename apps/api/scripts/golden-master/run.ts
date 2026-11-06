/**
 * Phase 0 golden-master harness: one run (ADR-013, ADR-016, ADR-035 step 1a).
 *
 *   npm run golden-master:run -- --out <dir>          (default: golden-master-out/latest)
 *
 * From an EMPTY local database it:
 *   1. starts / initiates the local replica set if needed (local-mongo.ts), drops the harness
 *      database and recreates its indexes with `prisma db push --skip-generate`;
 *   2. installs the determinism controls (controls.ts: TZ, frozen clock, seeded randomness,
 *      engine-side defaults) — in this process only;
 *   3. seeds the demo Company through src/prisma/demo-company.ts (the services the screens use);
 *   4. optionally runs a migration hook under the same controls (GM_BEFORE_EXERCISE=<module path>,
 *      whose default export is `async (client) => void`), for Phase 0 steps to prove themselves;
 *   5. exercises invoice generation, payment allocation, the owner statement and the trial balance
 *      through their HTTP handlers (scenario.ts);
 *   6. writes one canonical JSON file per output (canonical.ts) plus manifest.json;
 *   7. checks that no real wall-clock time leaked into the database (leak check), and fails if so.
 *
 * It refuses any DATABASE_URL other than the harness's own 127.0.0.1:27117 mongod.
 */
import fs from "fs";
import path from "path";
import { assertHarnessUrl, dropDatabase, ensureReplicaSet, harnessDatabaseUrl, pushSchema } from "./local-mongo";
import { engineDefaults, FROZEN_NOW_ISO, installClock, installRandomness, RealDate, realNow, SEEDS } from "./controls";
import { canonicalize, labelsFromDatabase, type CanonicalReport } from "./canonical";

const argOut = (() => {
  const i = process.argv.indexOf("--out");
  return i > 0 ? process.argv[i + 1] : process.env.GM_OUT;
})();
const OUT = path.resolve(argOut || path.join(__dirname, "..", "..", "golden-master-out", "latest"));

/** Environment that changes behaviour: pinned, so a developer's shell cannot change a run. */
const PINNED_ENV: Record<string, string | undefined> = {
  TZ: "UTC",
  NODE_ENV: "test",
  BUSINESS_TZ: undefined,
  AUTOMATION_DISABLED: "true",
  WAAFI_MERCHANT_UID: undefined,
  WAAFI_API_USER_ID: undefined,
  WAAFI_API_KEY: undefined,
  WAAFI_ENV: undefined,
  SMS_CREDENTIALS_KEY: undefined,
  SMTP_HOST: undefined,
  RESEND_API_KEY: undefined,
};

async function main() {
  const t0 = realNow();
  for (const [k, v] of Object.entries(PINNED_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const url = process.env.GM_DATABASE_URL || harnessDatabaseUrl();
  assertHarnessUrl(url);
  process.env.DATABASE_URL = url;

  console.log("Golden-master run");
  console.log(`  database ${url}`);
  console.log(`  output   ${OUT}`);
  await ensureReplicaSet((m) => console.log(m));
  await dropDatabase(url);
  pushSchema(url);
  console.log(`  database dropped and indexes pushed (${((realNow() - t0) / 1000).toFixed(1)}s)`);

  // ------------------------------------------------------------ controls
  const realStart = realNow();
  const frozen = installClock(FROZEN_NOW_ISO);
  installRandomness();
  const { PrismaClient } = await import("@prisma/client");
  const base = new PrismaClient({ datasources: { db: { url } }, transactionOptions: { maxWait: 10_000, timeout: 20_000 } });
  const engine = engineDefaults(frozen);
  const client = engine.extend(base);
  // src/lib/prisma.ts reuses globalThis.__prisma, so every service shares the controlled client.
  (globalThis as { __prisma?: unknown }).__prisma = client;

  // Same locality guard as scripts/seed-demo-company.ts, then the seed itself.
  const { decideDemoSeedRun } = await import("../../src/prisma/demo-seed-guard");
  const decision = decideDemoSeedRun({ databaseUrl: url, productionUrl: undefined, confirmed: true, allowRemote: false });
  if (!decision.ok) throw new Error(`demo seed guard refused: ${decision.reason}`);
  const { seedDemoCompany } = await import("../../src/prisma/demo-company");
  const lib = (await import("../../src/lib/prisma")).default;
  if ((lib as unknown) !== client) throw new Error("src/lib/prisma did not pick up the harness client");

  const log = (m: string) => console.log(m);
  console.log(`  seeding demo Company at frozen now ${FROZEN_NOW_ISO}`);
  const tSeed = realNow();
  const summary = await seedDemoCompany({ client: client as never, log: () => {} });
  console.log(`  seeded (${((realNow() - tSeed) / 1000).toFixed(1)}s): books start ${summary.booksStartDate}, history ${summary.months.join(", ")}`);

  if (process.env.GM_BEFORE_EXERCISE) {
    const hook = await import(path.resolve(process.env.GM_BEFORE_EXERCISE));
    console.log(`  running GM_BEFORE_EXERCISE ${process.env.GM_BEFORE_EXERCISE}`);
    const before = await collectionCounts(url);
    await (hook.default ?? hook)(client);
    const after = await collectionCounts(url);
    // R1 numbers ids by creation order within a collection: a hook that inserts into an EXISTING
    // collection shifts the labels of everything the scenario creates there afterwards. That is a
    // signal to review, so it fails unless the collection is named in GM_ALLOW_EXISTING_INSERTS.
    const allowed = new Set((process.env.GM_ALLOW_EXISTING_INSERTS ?? "").split(",").map((x) => x.trim()).filter(Boolean));
    const grew = [...before].filter(([c, n]) => n > 0 && (after.get(c) ?? 0) > n && !allowed.has(c));
    if (grew.length) {
      throw new Error(
        `GM_BEFORE_EXERCISE inserted into existing collection(s): ${grew.map(([c, n]) => `${c} ${n}->${after.get(c)}`).join(", ")}. ` +
          "Review, then list them in GM_ALLOW_EXISTING_INSERTS to accept.",
      );
    }
  }

  const { runScenario } = await import("./scenario");
  const outputs = await runScenario(client, log);

  // ------------------------------------------------------------ real clock again, then write
  await client.$disconnect();
  (globalThis as { Date: unknown }).Date = RealDate;
  const labels = await labelsFromDatabase(url);
  fs.rmSync(OUT, { recursive: true, force: true });
  const manifest: {
    frozenNow: string;
    seeds: typeof SEEDS;
    register: Record<string, string>;
    files: Array<{ file: string; endpoint: string; screen: string; register: CanonicalReport }>;
  } = {
    frozenNow: FROZEN_NOW_ISO,
    seeds: SEEDS,
    register: {
      R1: "ObjectIds -> <collection>#<n>, n = creation ordinal (rank by _id) within the collection; also inside strings",
      R2: "createdAt/updatedAt written by the harness (>= frozenNow) -> t#<rank> among those stamps in the file; earlier stamps raw",
    },
    files: [],
  };
  for (const o of outputs) for (const r of o.sorts ?? []) manifest.register[r.register] = r.describe;
  const unknown: string[] = [];
  for (const o of outputs) {
    const { json, report } = canonicalize(o.value, labels, o.sorts ?? [], FROZEN_NOW_ISO);
    unknown.push(...report.unknownIds.map((id) => `${o.file}: ${id}`));
    const file = path.join(OUT, o.file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, json, "utf8");
    manifest.files.push({ file: o.file, endpoint: o.endpoint, screen: o.screen, register: report });
  }
  fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");

  // ------------------------------------------------------------ leak check
  const realEnd = realNow();
  const leaks = await leakCheck(url, realStart - 10 * 60_000, realEnd + 10 * 60_000);
  console.log(`  engine defaults supplied: ${engine.stats.ids} ids, ${engine.stats.audit} audit stamps, ${engine.stats.now} business 'now' stamps`);
  console.log(`  wrote ${outputs.length} outputs + manifest.json (${((realEnd - t0) / 1000).toFixed(1)}s total)`);
  if (unknown.length) {
    console.error(`FAIL: ${unknown.length} ObjectId(s) in the outputs match no document in the database:`);
    for (const u of unknown.slice(0, 20)) console.error(`  ${u}`);
    process.exitCode = 1;
  }
  if (leaks.length) {
    console.error(`FAIL: real wall-clock time leaked into ${leaks.length} stored field(s):`);
    for (const l of leaks.slice(0, 30)) console.error(`  ${l}`);
    process.exitCode = 1;
  } else {
    console.log("  leak check: no stored Date or ObjectId timestamp falls in the real run window");
  }
}

async function collectionCounts(url: string): Promise<Map<string, number>> {
  const { MongoClient } = await import("mongodb");
  const mc = new MongoClient(url);
  try {
    await mc.connect();
    const db = mc.db();
    const out = new Map<string, number>();
    for (const c of await db.listCollections({}, { nameOnly: true }).toArray()) out.set(c.name, await db.collection(c.name).countDocuments());
    return out;
  } finally {
    await mc.close();
  }
}

/** Every Date and ObjectId timestamp in the database must be outside the real run window. */
async function leakCheck(url: string, from: number, to: number): Promise<string[]> {
  const { MongoClient, ObjectId } = await import("mongodb");
  const mc = new MongoClient(url);
  const found = new Map<string, number>();
  try {
    await mc.connect();
    const dbh = mc.db();
    for (const c of await dbh.listCollections({}, { nameOnly: true }).toArray()) {
      const cursor = dbh.collection(c.name).find({});
      for await (const doc of cursor) {
        const visit = (v: unknown, p: string) => {
          if (v instanceof RealDate) {
            const t = v.getTime();
            if (t >= from && t <= to) found.set(`${c.name}.${p} (Date)`, (found.get(`${c.name}.${p} (Date)`) ?? 0) + 1);
          } else if (v instanceof ObjectId) {
            const t = v.getTimestamp().getTime();
            if (t >= from && t <= to) found.set(`${c.name}.${p} (ObjectId)`, (found.get(`${c.name}.${p} (ObjectId)`) ?? 0) + 1);
          } else if (Array.isArray(v)) v.forEach((x) => visit(x, `${p}[]`));
          else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) visit(x, p ? `${p}.${k}` : k);
        };
        visit(doc, "");
      }
    }
  } finally {
    await mc.close();
  }
  return [...found.entries()].map(([k, n]) => `${k}: ${n} value(s)`);
}

main().catch((err) => {
  console.error("Golden-master run failed:", err);
  process.exit(1);
});
