/**
 * Phase 0 migration round trip, on the golden-master harness's own local mongod only.
 * Proves, for a stack of up/down scripts:
 *   1. idempotence: running every up a second time changes no document anywhere;
 *   2. reversibility: running the downs in reverse order returns every collection to its exact
 *      pre-up documents (byte-identical canonical EJSON), and every collection the ups created is empty.
 *
 * Usage (GM_MONGO_PORT / GM_MONGO_DBPATH select the mongod; nothing else is ever touched):
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/phase0-roundtrip.ts <seedDir> <up1>[,<up2>...] <downN>[,...,<down1>]
 * The downs are listed in the order they run (reverse of the ups).
 */
import crypto from "crypto";
import path from "path";
import { BSON, MongoClient } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { dropDatabase, ensureReplicaSet, harnessDatabaseUrl, pushSchema } from "./golden-master/local-mongo";
import { restoreSeed } from "./golden-master/seed-store";
import { sharedPrismaClientOptions } from "../src/lib/prisma-client-options";

async function snapshot(url: string): Promise<Map<string, { count: number; sha: string }>> {
  const mc = new MongoClient(url);
  const out = new Map<string, { count: number; sha: string }>();
  try {
    await mc.connect();
    const db = mc.db();
    for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
      const docs = await db.collection(name).find({}, { sort: { _id: 1 }, promoteValues: false }).toArray();
      const h = crypto.createHash("sha256");
      for (const d of docs) h.update(BSON.EJSON.stringify(d, { relaxed: false }) + "\n");
      out.set(name, { count: docs.length, sha: h.digest("hex") });
    }
  } finally {
    await mc.close();
  }
  return out;
}

function diff(a: Map<string, { count: number; sha: string }>, b: Map<string, { count: number; sha: string }>): string[] {
  const names = new Set([...a.keys(), ...b.keys()]);
  const out: string[] = [];
  for (const n of [...names].sort()) {
    const x = a.get(n) ?? { count: 0, sha: "(absent)" };
    const y = b.get(n) ?? { count: 0, sha: "(absent)" };
    if (x.count === 0 && y.count === 0) continue; // absent and empty are the same data
    if (x.sha !== y.sha) out.push(`${n}: ${x.count} docs ${x.sha.slice(0, 12)} -> ${y.count} docs ${y.sha.slice(0, 12)}`);
  }
  return out;
}

async function runAll(client: PrismaClient, modules: string[], label: string) {
  for (const m of modules) {
    const mod = await import(path.resolve(m));
    console.log(`  ${label} ${m}`);
    await (mod.default ?? mod)(client);
  }
}

async function main() {
  const [seedDir, upsArg, downsArg] = process.argv.slice(2);
  if (!seedDir || !upsArg || !downsArg) throw new Error("usage: phase0-roundtrip.ts <seedDir> <ups> <downs>");
  const ups = upsArg.split(",");
  const downs = downsArg.split(",");
  const url = harnessDatabaseUrl("sukaan_p0_roundtrip");
  process.env.DATABASE_URL = url;
  process.env.PHASE0_LOG_DIR ??= path.join("golden-master-out", "phase0-roundtrip-logs");
  await ensureReplicaSet();
  await dropDatabase(url);
  pushSchema(url);
  await restoreSeed(url, seedDir);
  const client = new PrismaClient({ ...sharedPrismaClientOptions, datasources: { db: { url } } }) as unknown as PrismaClient;
  let failed = false;
  try {
    const before = await snapshot(url);
    await runAll(client, ups, "up");
    const afterUp = await snapshot(url);
    await runAll(client, ups, "up again");
    const afterUp2 = await snapshot(url);
    const idem = diff(afterUp, afterUp2);
    console.log(idem.length ? `IDEMPOTENCE FAILED:\n  ${idem.join("\n  ")}` : "idempotent: a second up changed no document");
    const changedByUp = diff(before, afterUp);
    console.log(`up changed ${changedByUp.length} collection(s):\n  ${changedByUp.join("\n  ")}`);
    await runAll(client, downs, "down");
    const afterDown = await snapshot(url);
    const rev = diff(before, afterDown);
    console.log(rev.length ? `REVERSIBILITY FAILED:\n  ${rev.join("\n  ")}` : "reversible: after down every collection equals its pre-up documents");
    failed = idem.length > 0 || rev.length > 0;
  } finally {
    await client.$disconnect();
  }
  if (failed) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
