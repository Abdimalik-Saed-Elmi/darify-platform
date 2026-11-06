/**
 * Golden-master harness: the seeded database, captured once with BASELINE code (ledger review §5.1).
 *
 * Production order is: old data -> migration -> new code. So a candidate run must not seed with
 * candidate code. Instead:
 *   baseline:  npm run golden-master:run -- --save-seed <seedDir> --out <baselineOut>
 *   candidate: npm run golden-master:run -- --from-seed <seedDir> --out <candidateOut>
 *              (with GM_BEFORE_EXERCISE=<the step's up script> for a step that has a backfill)
 *
 * The dump is canonical Extended JSON, one file per collection, read with promoteValues:false so
 * doubles stay doubles. meta.json carries the harness state at the end of the seed (id counter,
 * audit clock, the three random streams), so a restored run continues exactly where a fresh one
 * would: a --from-seed run on unchanged code is byte-identical to a fresh run.
 *
 * RULE: a Phase 0 step may not change the seed (src/prisma/demo-company.ts) or the scenario
 * (scripts/golden-master/scenario.ts) in the same commit as product code.
 */
import fs from "fs";
import path from "path";
import { BSON, MongoClient } from "mongodb";
import { assertHarnessUrl } from "./local-mongo";

export type SeedMeta = {
  format: 1;
  frozenNow: string;
  codeRef: string;
  engine: { idCounter: number; auditTick: number };
  random: Record<string, number>;
  collections: Record<string, number>;
  summary: unknown;
};

export async function saveSeed(url: string, dir: string, meta: Omit<SeedMeta, "collections" | "format">): Promise<SeedMeta> {
  assertHarnessUrl(url);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "collections"), { recursive: true });
  const mc = new MongoClient(url);
  const collections: Record<string, number> = {};
  try {
    await mc.connect();
    const db = mc.db();
    for (const { name } of (await db.listCollections({}, { nameOnly: true }).toArray()).sort((a, b) => a.name.localeCompare(b.name))) {
      const docs = await db.collection(name).find({}, { promoteValues: false, promoteLongs: false }).sort({ _id: 1 }).toArray();
      collections[name] = docs.length;
      const lines = docs.map((d) => BSON.EJSON.stringify(d, { relaxed: false }));
      fs.writeFileSync(path.join(dir, "collections", `${name}.ejson`), lines.join("\n") + (lines.length ? "\n" : ""), "utf8");
    }
  } finally {
    await mc.close();
  }
  const full: SeedMeta = { format: 1, ...meta, collections };
  fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(full, null, 2) + "\n", "utf8");
  return full;
}

/** Restores a saved seed into an EMPTY database (indexes already pushed). */
export async function restoreSeed(url: string, dir: string): Promise<SeedMeta> {
  assertHarnessUrl(url);
  const meta = JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8")) as SeedMeta;
  if (meta.format !== 1) throw new Error(`unknown seed format in ${dir}`);
  const mc = new MongoClient(url);
  try {
    await mc.connect();
    const db = mc.db();
    for (const [name, count] of Object.entries(meta.collections)) {
      const text = fs.readFileSync(path.join(dir, "collections", `${name}.ejson`), "utf8");
      const docs = text.split("\n").filter(Boolean).map((l) => BSON.EJSON.parse(l, { relaxed: false }) as BSON.Document);
      if (docs.length !== count) throw new Error(`seed ${name}: expected ${count} documents, found ${docs.length}`);
      if (docs.length) await db.collection(name).insertMany(docs, { ordered: true });
    }
  } finally {
    await mc.close();
  }
  return meta;
}
