#!/usr/bin/env node
/*
 * Ticket 92 - did ticket 78's backfill change how MongoDB orders GET /api/v1/admin/units?
 * listCompanyUnits sorts by [buildingId, floorNumber, unitNumber] asc. This measures, for the Unit
 * collection, how many documents hold each sort key ABSENT, as an explicit NULL or set, and whether
 * the three keys together are UNIQUE (then the order is total and no tie can be broken differently).
 * It reads two states: BEFORE, the pre-write EJSON backup of the fixture (a file; nothing restored
 * anywhere), and AFTER, the live shared fixture, READ ONLY (one find()).
 *
 *   node scripts/m2/measure-92-unit-sort-keys.mjs --before=<ejson dir>/Unit.ejson
 *        [--after-uri=mongodb://127.0.0.1:27017] [--after-db=sukaan_b23_test]
 * Exit 0: in BOTH states no sort key is absent or null and the triple is unique (the backfill cannot
 * have moved the order). Exit 1: otherwise. Exit 2: could not answer.
 */
import fs from "node:fs";
import { MongoClient } from "mongodb";
import { EJSON } from "bson";
const arg = (n, d) => (process.argv.find((a) => a.startsWith(`--${n}=`)) || `--${n}=${d ?? ""}`).split("=").slice(1).join("=");
const cannot = (m) => { console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: m })); process.exit(2); };
const KEYS = ["buildingId", "floorNumber", "unitNumber"];
const shape = (docs) => {
  const keys = {};
  for (const k of KEYS) {
    keys[k] = { absent: 0, null: 0, set: 0 };
    for (const d of docs) keys[k][!(k in d) ? "absent" : d[k] === null ? "null" : "set"]++;
  }
  const triples = new Map();
  for (const d of docs) { const t = JSON.stringify(KEYS.map((k) => String(d[k]))); triples.set(t, (triples.get(t) ?? 0) + 1); }
  const ties = [...triples.values()].filter((n) => n > 1).length;
  return { units: docs.length, keys, tiedTriples: ties };
};
const beforePath = arg("before") || cannot("--before missing");
let before;
try {
  before = fs.readFileSync(beforePath, "utf8").split("\n").filter((l) => l.trim()).map((l) => EJSON.parse(l, { relaxed: false }));
} catch (e) { cannot(`cannot read ${beforePath}: ${e.message}`); }
const mc = new MongoClient(arg("after-uri", "mongodb://127.0.0.1:27017"), { directConnection: true });
let after;
try {
  await mc.connect();
  after = await mc.db(arg("after-db", "sukaan_b23_test")).collection("Unit").find({}).toArray();
} catch (e) { cannot(`cannot read the fixture: ${e.message}`); } finally { await mc.close(); }
const b = shape(before), a = shape(after);
const clean = (s) => s.tiedTriples === 0 && KEYS.every((k) => s.keys[k].absent === 0 && s.keys[k].null === 0);
const ok = clean(b) && clean(a);
console.log(JSON.stringify({ verdict: ok ? "ORDER-UNMOVED-BY-THE-BACKFILL" : "SORT-KEYS-NOT-CLEAN", sortKeys: KEYS, before: b, after: a }, null, 2));
process.exit(ok ? 0 : 1);
