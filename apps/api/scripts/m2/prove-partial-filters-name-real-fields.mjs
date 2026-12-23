/*
 * TICKET 81, acceptance criterion 5: no `partialFilterExpression` may name a field its model lacks.
 *
 * Why this gate exists. F14: `one_live_bill_per_unit_period` (business/utility/bill-index.ts) filters
 * on `isDeleted: false`, and `UtilityBill` HAS NO `isDeleted` field. A partial filter naming an
 * absent field matches no document, so the unique index is built over an empty set and enforces
 * NOTHING - a money guard that guards nothing. The application's own duplicate counter repeats the
 * same clause, so it answers 0 whatever the collection holds.
 *
 * Two arms, because a list that only checks what it knows about rots:
 *   1. every REGISTERED index's filter fields must exist on its model in schema.prisma;
 *   2. every FILE declaring a `partialFilterExpression` must be registered here (tests excluded),
 *      so a NEW declaration site turns this red until someone reads its fields.
 *
 * Verdict is the exit code: 0 green, 1 a filter names an absent field or a site is unregistered,
 * 2 the gate cannot answer (schema or source unreadable, or a registered model is missing).
 *
 *   node apps/api/scripts/m2/prove-partial-filters-name-real-fields.mjs [--json]
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const API = join(HERE, "..", "..");
const SRC = join(API, "src");
const SCHEMA = join(API, "prisma", "schema.prisma");

/*
 * REGISTERED SITES. Registering one is a claim that somebody read it. `model: null` means the file
 * builds filters from a caller's spec (a library) or only mentions the term in prose, so it has no
 * fixed field list of its own - its CALLERS are what must be registered.
 */
const REGISTERED = [
  { file: "business/utility/bill-index.ts",                 model: "UtilityBill",       fields: ["unitId", "billingPeriodStart", "billingPeriodEnd", "isVoided"] },
  { file: "business/pm/mandate/mandate-index.ts",           model: "ManagementMandate", fields: ["isActive", "isDeleted"] },
  { file: "lib/partial-unique-indexes.ts",               model: null, fields: [] },
  { file: "config/uniqueness-cutoff.ts",                 model: null, fields: [] },
  { file: "controller/utility/UtilityBillController.ts", model: null, fields: [] },
];

const emit = (code, verdict, extra = {}) => {
  if (process.argv.includes("--json")) console.log(JSON.stringify({ verdict, ...extra }, null, 1));
  else {
    console.log(verdict);
    for (const [k, v] of Object.entries(extra)) console.log(`  ${k}: ${Array.isArray(v) || typeof v === "object" ? JSON.stringify(v) : v}`);
  }
  process.exit(code);
};

let schema;
try { schema = readFileSync(SCHEMA, "utf8"); }
catch (e) { emit(2, "CANNOT ANSWER: schema unreadable", { error: String(e.message).split("\n")[0] }); }

/*
 * Parsed line by line on purpose. A `^model ... ^}` regex looked right and matched NOTHING on this
 * schema, and the gate then reported "model not in schema" - a gate that could not answer, dressed
 * up as an answer. Lines are unambiguous whatever the line endings.
 */
const fieldsOf = (model) => {
  let inside = false;
  const out = new Set();
  for (const raw of schema.split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, "");
    if (!inside) {
      if (line === "model " + model + " {") inside = true;
      continue;
    }
    if (line === "}") return out;
    const f = /^\s+(\w+)\s+\w+/.exec(line);
    if (f) out.add(f[1]);
  }
  return inside ? out : null;
};

const walk = (dir, acc = []) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, acc);
    else if (/\.ts$/.test(name) && !/\.test\.ts$/.test(name)) acc.push(p);
  }
  return acc;
};

let found;
try {
  found = walk(SRC)
    .filter((p) => readFileSync(p, "utf8").includes("partialFilterExpression"))
    .map((p) => relative(SRC, p).split("\\").join("/"));
} catch (e) { emit(2, "CANNOT ANSWER: source unreadable", { error: String(e.message).split("\n")[0] }); }

const registered = new Set(REGISTERED.map((r) => r.file));
const unregistered = found.filter((f) => !registered.has(f));
const stale = [...registered].filter((f) => !found.includes(f));

const absent = [], checked = [];
for (const site of REGISTERED) {
  if (!site.model) continue;
  const have = fieldsOf(site.model);
  if (!have) emit(2, "CANNOT ANSWER: model not in schema", { model: site.model, site: site.file });
  for (const f of site.fields) {
    checked.push(`${site.model}.${f}`);
    if (!have.has(f)) absent.push({ site: site.file, model: site.model, field: f });
  }
}

const detail = {
  sitesFound: found.length,
  sitesRegistered: registered.size,
  unregisteredSites: unregistered,
  staleRegistrations: stale,
  filterFieldsChecked: checked.length,
  absentFields: absent,
};

if (unregistered.length) emit(1, "RED: a partialFilterExpression site is not registered - read its fields and register it", detail);
if (stale.length) emit(1, "RED: a registered site no longer declares a partialFilterExpression - the registration is stale", detail);
if (absent.length) emit(1, "RED: a partialFilterExpression names a field its model lacks - that index guards NOTHING", detail);
emit(0, "GREEN: every registered partialFilterExpression names fields that exist", detail);
