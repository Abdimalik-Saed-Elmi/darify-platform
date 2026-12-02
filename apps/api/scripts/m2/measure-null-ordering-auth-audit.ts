/*
 * Ticket 63: WHERE NULL SORTS, measured on BOTH directions and BOTH arms - not assumed symmetric.
 *
 * Run on the m2-auth-audit lane copy (retake-auth-audit.sh steps mongod..lane), with that script's
 * environment (AB_MONGO_URL, AB_POSTGRES_URL, M2_LANE_MONGO_URI):
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/measure-null-ordering-auth-audit.ts
 *
 * What it measures, each for sortOrder asc AND desc:
 *   M1  MongoDB, the application's client shape (generated @prisma/client, AB_MONGO_URL): the route's
 *       own query - auditLog.findMany({ orderBy: { userName } }) - over all 60 rows, as a run-length
 *       pattern of NULL / VALUE, plus page 1 (take 20) membership.
 *   M2  MongoDB, the raw driver on the same collection: the same sort, with null and MISSING told
 *       apart ($type), so "missing sorts like null" is a measurement, not a premise.
 *   M3  MongoDB, a SCRATCH collection on the lane mongod (database m2_aud_nullprobe, dropped after):
 *       one row each of missing / null / "" / "a" / "b", so the placement of null and missing against
 *       the empty string and real values is read directly. The lane copy has no "" row.
 *   P1  PostgreSQL, the bare generated client WITHOUT the translation extension - exactly the
 *       pre-ticket-63 query - so the default this ticket corrects is measured too.
 *   P2  PostgreSQL, the application's client (src/lib/prisma.ts, SUKAAN_DB=postgres), which applies
 *       the translation extension - the arm this ticket changes.
 *
 * VERDICT (exit code; the JSON's `verdict` says the same): 0 = P2's NULL pattern equals M1's on both
 * directions; 1 = it does not (named); 2 = could not answer. M1/M2/M3/P1 are reported, never assumed.
 */
import path from "path";
import { MongoClient } from "mongodb";

type Row = { key: string; v: string | null | undefined };
const runs = (rows: Row[]): string => {
  const out: string[] = [];
  let cur = "";
  let n = 0;
  for (const r of rows) {
    const t = r.v === undefined ? "MISSING" : r.v === null ? "NULL" : "VALUE";
    if (t === cur) n++;
    else {
      if (n) out.push(`${cur}x${n}`);
      cur = t;
      n = 1;
    }
  }
  if (n) out.push(`${cur}x${n}`);
  return out.join(" ");
};
const cannot = (m: string): never => {
  console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: m }));
  process.exit(2);
};

async function main() {
  const mongoUrl = process.env.AB_MONGO_URL ?? cannot("AB_MONGO_URL unset");
  const pgUrl = process.env.AB_POSTGRES_URL ?? cannot("AB_POSTGRES_URL unset");
  const laneUri = process.env.M2_LANE_MONGO_URI ?? cannot("M2_LANE_MONGO_URI unset");
  const dirs = ["asc", "desc"] as const;
  const report: Record<string, unknown> = { lane: "m2-auth-audit", model: "AuditLog", key: "userName" };

  // M1 - MongoDB through the generated client the application constructs on its MongoDB arm.
  const { PrismaClient: MongoPrisma } = require("@prisma/client");
  const mp = new MongoPrisma({ datasourceUrl: mongoUrl });
  const M1: Record<string, unknown> = {};
  const m1Pattern: Record<string, string> = {};
  for (const d of dirs) {
    const all: { id: string; userName: string | null }[] = await mp.auditLog.findMany({ orderBy: { userName: d }, select: { id: true, userName: true } });
    const page1: { id: string }[] = await mp.auditLog.findMany({ orderBy: { userName: d }, take: 20, select: { id: true } });
    m1Pattern[d] = runs(all.map((r) => ({ key: r.id, v: r.userName })));
    M1[d] = { rows: all.length, pattern: m1Pattern[d], page1: page1.map((r) => r.id) };
  }
  await mp.$disconnect();
  report.M1_mongo_prisma = M1;

  // M2 + M3 - the raw driver.
  const mc = new MongoClient(laneUri, { directConnection: true });
  await mc.connect();
  try {
    const dbName = new URL(mongoUrl).pathname.replace(/^\//, "");
    const col = mc.db(dbName).collection("AuditLog");
    const M2: Record<string, unknown> = {
      missing: await col.countDocuments({ userName: { $exists: false } }),
      explicitNull: await col.countDocuments({ userName: { $type: "null" } }),
      string: await col.countDocuments({ userName: { $type: "string" } }),
    };
    for (const d of dirs) {
      const rows = await col.find({}, { projection: { userName: 1 } }).sort({ userName: d === "asc" ? 1 : -1 }).toArray();
      M2[d] = runs(rows.map((r) => ({ key: String(r._id), v: "userName" in r ? (r.userName as string | null) : undefined })));
    }
    report.M2_mongo_driver = M2;

    const probe = mc.db("m2_aud_nullprobe");
    await probe.dropDatabase();
    const pc = probe.collection("p");
    await pc.insertMany([{ k: "missing" }, { k: "null", v: null }, { k: "empty", v: "" }, { k: "a", v: "a" }, { k: "b", v: "b" }]);
    const M3: Record<string, string[]> = {};
    for (const d of dirs) M3[d] = (await pc.find({}).sort({ v: d === "asc" ? 1 : -1, k: 1 }).toArray()).map((r) => r.k as string);
    await probe.dropDatabase();
    report.M3_mongo_scratch_secondary_key_k_asc = M3;
  } finally {
    await mc.close();
  }

  // P1 - PostgreSQL, the generated client with NO extension (the query as it ran before ticket 63).
  const pgMod = require(path.join(__dirname, "..", "..", "node_modules", ".prisma", "client-postgres"));
  const bare = new pgMod.PrismaClient({ datasourceUrl: pgUrl });
  const P1: Record<string, unknown> = {};
  for (const d of dirs) {
    const all: { legacyId: string; userName: string | null }[] = await bare.auditLog.findMany({ orderBy: { userName: d }, select: { legacyId: true, userName: true } });
    P1[d] = { rows: all.length, pattern: runs(all.map((r) => ({ key: r.legacyId, v: r.userName }))) };
  }
  await bare.$disconnect();
  report.P1_postgres_bare_default = P1;

  // P2 - PostgreSQL through the application's client, extension applied.
  process.env.SUKAAN_DB = "postgres";
  process.env.DATABASE_URL_POSTGRES = pgUrl;
  const app = (await import("../../src/lib/prisma")).default as unknown as typeof bare;
  const P2: Record<string, unknown> = {};
  const p2Pattern: Record<string, string> = {};
  for (const d of dirs) {
    const all: { id: string; userName: string | null }[] = await app.auditLog.findMany({ orderBy: { userName: d }, select: { id: true, userName: true } });
    p2Pattern[d] = runs(all.map((r) => ({ key: r.id, v: r.userName })));
    P2[d] = { rows: all.length, pattern: p2Pattern[d] };
  }
  await app.$disconnect();
  report.P2_postgres_app_client = P2;

  const mismatches = dirs.filter((d) => m1Pattern[d] !== p2Pattern[d]);
  report.mismatches = mismatches.map((d) => `${d}: mongo ${m1Pattern[d]} vs postgres ${p2Pattern[d]}`);
  report.verdict = mismatches.length === 0 ? "PASS" : "FAIL";
  console.log(JSON.stringify(report, null, 2));
  process.exit(mismatches.length === 0 ? 0 : 1);
}

main().catch((e) => cannot(String(e?.stack ?? e)));
