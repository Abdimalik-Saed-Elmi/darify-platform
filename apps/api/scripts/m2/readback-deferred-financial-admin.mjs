#!/usr/bin/env node
/*
 * TICKET 71 - THE READ-BACK CHECK for the lane's declared deferred edges, from the DATABASES, not
 * from the loader's memory. For every `deferredEdges` entry of the model set it reads BOTH ENDS:
 *
 *   - the SOURCE (the live old system, READ ONLY): every document of the edge's model holding a
 *     value in the deferred column, with that value's ObjectId hex;
 *   - the lane's PostgreSQL side: the landed row's deferred column, and the TARGET row that id
 *     names, with ITS legacy_id.
 *
 * The claim: source count == PostgreSQL non-null count, and for EVERY source document the landed
 * value names exactly the target row whose legacy_id is the source's ObjectId. The spot checksum
 * is a sha256 over the sorted match lines (`sourceLegacy|sourceValueHex|pgValue|targetLegacy`), so
 * a later reader can recompute it from the committed output.
 *
 *   node scripts/m2/readback-deferred-financial-admin.mjs [--set=<model-set.json>]
 *   env: M2_SOURCE_MONGO_URL (default mongodb://127.0.0.1:27017), M2_SOURCE_MONGO_DB (default
 *   sukaan_b23_test), DATABASE_URL_POSTGRES (required)
 *
 * Exit 0 = every deferred value read back equal; 1 = a mismatch; 2 = cannot answer.
 */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API_ROOT = path.resolve(HERE, "..", "..");
const require = createRequire(path.join(API_ROOT, "package.json"));
const { MongoClient } = require("mongodb");
const { PrismaClient: PgClient } = require(path.join(API_ROOT, "node_modules", ".prisma", "client-postgres"));
const { Prisma: MongoPrisma } = require("@prisma/client");

const argv = process.argv.slice(2);
const flag = (n) => (argv.find((a) => a.startsWith(`--${n}=`)) || "").split("=").slice(1).join("=");
const SET_PATH = flag("set") || path.join(HERE, "model-set-financial-admin.json");
const SET = JSON.parse(fs.readFileSync(SET_PATH, "utf8"));
const EDGES = Object.entries(SET.deferredEdges ?? {}).filter(([k]) => !k.startsWith("$"));
if (!EDGES.length) {
  process.stderr.write(`READBACK-DEFERRED-CANNOT-ANSWER: ${SET_PATH} declares no deferredEdges\n`);
  process.exit(2);
}
const PG_URL = process.env.DATABASE_URL_POSTGRES;
if (!PG_URL) {
  process.stderr.write("READBACK-DEFERRED-CANNOT-ANSWER: DATABASE_URL_POSTGRES is not set\n");
  process.exit(2);
}
const SRC_URL = process.env.M2_SOURCE_MONGO_URL || "mongodb://127.0.0.1:27017";
const SRC_DB = process.env.M2_SOURCE_MONGO_DB || "sukaan_b23_test";

const mongoModels = new Map(MongoPrisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const hex = (v) => (v == null ? null : typeof v === "object" && typeof v.toHexString === "function" ? v.toHexString() : String(v));

async function main() {
  const src = new MongoClient(SRC_URL);
  await src.connect();
  const sdb = src.db(SRC_DB);
  const pg = new PgClient({ datasources: { db: { url: PG_URL } } });
  const out = { gate: "readback-deferred", modelSet: SET_PATH, source: `${SRC_DB} (read only)`, edges: [] };
  let bad = 0;
  try {
    for (const [key, spec] of EDGES) {
      const [model, field] = key.split(".");
      const coll = mongoModels.get(model)?.dbName || model;
      const docs = await sdb.collection(coll).find({ [field]: { $ne: null } }).sort({ _id: 1 }).toArray();
      const pgRows = await pg[lower(model)].findMany({ where: { [field]: { not: null } }, select: { legacyId: true, [field]: true } });
      const byLegacy = new Map(pgRows.map((r) => [r.legacyId, r[field]]));
      const lines = [];
      const mismatches = [];
      for (const d of docs) {
        const srcLegacy = hex(d._id);
        const srcValue = hex(d[field]);
        const pgValue = byLegacy.get(srcLegacy);
        if (!pgValue) {
          mismatches.push(`${model} ${srcLegacy}: source holds ${srcValue} and the landed row's ${field} is null or the row is absent`);
          continue;
        }
        const target = await pg[lower(spec.target)].findUnique({ where: { id: pgValue }, select: { legacyId: true } });
        if (!target || target.legacyId !== srcValue) {
          mismatches.push(`${model} ${srcLegacy}: ${field}=${pgValue} names ${spec.target} legacy ${target?.legacyId ?? "(no row)"}, source holds ${srcValue}`);
          continue;
        }
        lines.push(`${srcLegacy}|${srcValue}|${pgValue}|${target.legacyId}`);
      }
      const edge = {
        column: key,
        target: spec.target,
        sourceDocsHoldingValue: docs.length,
        pgRowsNonNull: pgRows.length,
        matched: lines.length,
        mismatches,
        matchLines: lines.sort(),
        spotChecksum: createHash("sha256").update(lines.sort().join("\n")).digest("hex"),
      };
      out.edges.push(edge);
      if (mismatches.length || pgRows.length !== docs.length || lines.length !== docs.length) bad += 1;
    }
  } finally {
    await pg.$disconnect();
    await src.close();
  }
  out.verdict = bad === 0 ? "PASS" : "FAIL";
  process.stdout.write(JSON.stringify(out, null, 2) + "\n");
  process.exit(bad === 0 ? 0 : 1);
}

main().catch((e) => {
  process.stderr.write(`READBACK-DEFERRED-CANNOT-ANSWER: ${String(e.stack || e)}\n`);
  process.exit(2);
});
