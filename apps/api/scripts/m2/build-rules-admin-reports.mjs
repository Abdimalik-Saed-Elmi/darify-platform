#!/usr/bin/env node
/*
 * M2 (worker `m2-admin-reports`) - BUILD THIS LANE'S NORMALISATION RULES FROM A RUN'S OWN BODIES.
 *
 * generate-resolve-id-rules.mjs is the tool this replaces for this lane, and it is replaced for two
 * measured reasons, not for taste:
 *
 *   1. it reads the comparator's HUMAN output (it regex-matches the printed difference lines). A
 *      rule is part of the verdict, and nothing that feeds a verdict is read out of prose here;
 *   2. it asks the database about a SAMPLE of six ids per pointer. A report's id column is
 *      polymorphic more often than a list's is, and a seventh id of another kind would be given
 *      the wrong model silently.
 *
 * This reads the bodies run.ts dumped (`--dump-bodies`), finds every (route, pointer) whose value
 * on the MongoDB side is a 24-hex ObjectId string, and asks THIS LANE'S MongoDB which collection
 * holds EVERY such id - all of them, not a sample. The model is therefore read out of the data, as
 * the original tool insists, and a pointer whose ids land in more than one collection becomes a
 * rule naming that LIST (the accounting lane's polymorphic form).
 *
 * THE ARRAY RULES ARE NOT DERIVED. Whether an array's order is part of the answer depends on the
 * handler's own `orderBy`, which is read by a person; those rules live in
 * array-rules-admin-reports.json with the file and line that justify each, and are merged in here.
 * An array rule for a pointer no dumped body carries is REFUSED, because a rule that matches
 * nothing fails the run anyway and is better refused where it is written.
 *
 *   node scripts/m2/build-rules-admin-reports.mjs <dump-dir> [--out rules-admin-reports.json]
 *
 * Only bodies that answered 200 on BOTH sides are read: a rule on a route one side refuses can
 * never be reached by the comparison and would be reported stale.
 * Exit 0 written - 1 an id whose model could not be established, or a refused array rule - 2 cannot answer.
 * Environment: AB_MONGO_URL.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API_ROOT = path.resolve(HERE, "..", "..");
const require = createRequire(path.join(API_ROOT, "package.json"));
const { MongoClient, ObjectId } = require("mongodb");
const { Prisma } = require(path.join(API_ROOT, "node_modules", ".prisma", "client"));

const argv = process.argv.slice(2);
const dir = argv.find((a) => !a.startsWith("--"));
const outFlag = argv.indexOf("--out");
const OUT = outFlag >= 0 ? argv[outFlag + 1] : path.join(HERE, "rules-admin-reports.json");
const ARRAY_RULES = path.join(HERE, "array-rules-admin-reports.json");
const URL_ = process.env.AB_MONGO_URL;
const cannot = (m) => {
  process.stderr.write(`BUILD-RULES CANNOT ANSWER: ${m}\n`);
  process.exit(2);
};
if (!dir || !fs.existsSync(dir)) cannot(`the dump directory does not exist: ${dir}`);
if (!URL_) cannot("AB_MONGO_URL is not set");

const OBJECT_ID = /^[0-9a-f]{24}$/;
const norm = (p) => p.replace(/\/\d+(?=\/|$)/g, "/[]");

/** `${route}\u0000${pointer}` -> Set<objectId> ; and every array pointer seen, with its longest length */
const idClasses = new Map();
const arraysSeen = new Map();
function walk(node, pointer, route) {
  if (typeof node === "string") {
    if (OBJECT_ID.test(node)) {
      const k = `${route}\u0000${norm(pointer)}`;
      if (!idClasses.has(k)) idClasses.set(k, new Set());
      idClasses.get(k).add(node);
    }
    return;
  }
  if (node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    const k = `${route}\u0000${norm(pointer)}`;
    arraysSeen.set(k, Math.max(arraysSeen.get(k) ?? 0, node.length));
    node.forEach((el, i) => walk(el, `${pointer}/${i}`, route));
    return;
  }
  for (const [key, value] of Object.entries(node)) walk(value, `${pointer}/${key}`, route);
}

const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
let read = 0;
for (const f of files) {
  const d = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  if (d.left?.status !== 200 || d.right?.status !== 200) continue;
  read += 1;
  walk(d.left.body, "", d.route);
}

const client = new MongoClient(URL_);
await client.connect();
const db = client.db();
const collections = (await db.listCollections().toArray()).map((c) => c.name).sort();
const modelOfCollection = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.dbName || m.name, m.name]));
/*
 * A model declared in the set's `sharedIdentity` carries ANOTHER model's id as its own (the letting
 * guard of a Unit is stored under the Unit's id). Such an id is held by two collections and denotes
 * ONE thing - the owner - so the dependent is dropped when its owner also holds the id. Without
 * this, 34 of the 48 Unit ids the occupancy report returns were "held by more than one".
 */
const SHARED = JSON.parse(fs.readFileSync(path.join(HERE, "model-set-admin-reports.json"), "utf8")).sharedIdentity ?? {};
const cache = new Map();
async function modelsHolding(id) {
  if (cache.has(id)) return cache.get(id);
  let found = [];
  for (const name of collections) {
    if (await db.collection(name).countDocuments({ _id: new ObjectId(id) }, { limit: 1 })) found.push(modelOfCollection.get(name) || name);
  }
  found = found.filter((m) => !(SHARED[m]?.ofModel && found.includes(SHARED[m].ofModel)));
  cache.set(id, found);
  return found;
}

/*
 * POINTERS THAT ARE NOT RESOLVED, declared with the reason: array-rules-admin-reports.json's
 * `notResolved`, keyed `<route> <pointer>`. A column the migration carries VERBATIM
 * (opaqueIdColumns: false) holds the same MongoDB id on both sides, so there is nothing to resolve
 * and a resolve-id rule would report every row as UNRESOLVED. A declaration here that no body
 * carries is refused like any stale rule.
 */
const NOT_RESOLVED = fs.existsSync(ARRAY_RULES) ? (JSON.parse(fs.readFileSync(ARRAY_RULES, "utf8")).notResolved ?? {}) : {};
const rules = [];
const problems = [];
for (const k of Object.keys(NOT_RESOLVED)) {
  if (k.startsWith("$")) continue;
  const [route, pointer] = k.split(" ");
  if (!idClasses.has(`${route}\u0000${pointer}`)) problems.push(`STALE notResolved declaration (no 200/200 body carries an id there): ${k}`);
}
for (const [key, ids] of [...idClasses.entries()].sort()) {
  const [route, pointer] = key.split("\u0000");
  if (`${route} ${pointer}` in NOT_RESOLVED) continue;
  const models = new Map();
  let nowhere = 0;
  let ambiguous = 0;
  for (const id of ids) {
    const held = await modelsHolding(id);
    if (held.length === 0) nowhere += 1;
    else if (held.length > 1) ambiguous += 1;
    else models.set(held[0], (models.get(held[0]) ?? 0) + 1);
  }
  if (nowhere || ambiguous || models.size === 0) {
    problems.push(
      `${route} ${pointer}: ${ids.size} distinct id(s), ${nowhere} held by NO collection, ${ambiguous} held by more than one` +
        (models.size ? `, the rest in ${[...models.keys()].join(", ")}` : ""),
    );
    continue;
  }
  const names = [...models.keys()].sort();
  const evidence = names.map((n) => `${models.get(n)} in ${n}`).join(", ");
  rules.push({
    kind: "resolve-id",
    route,
    pointer,
    model: names.length === 1 ? names[0] : names,
    reason:
      names.length === 1
        ? `The id of a ${names[0]}. The model was read out of the data, not typed: every one of the ${ids.size} distinct id(s) the MongoDB side returned at this pointer on the run this was built from is the _id of a document in the ${names[0]} collection and of no other.`
        : `A POLYMORPHIC id: ${evidence}. Read out of the data, not typed: each of the ${ids.size} distinct id(s) at this pointer is the _id of a document in exactly one of those collections. The PostgreSQL id must resolve to one of these models AND carry the MongoDB side's value as its legacy_id, so a wrong record is still a difference.`,
  });
}
await client.close();

// ---- the array rules, written by a person, refused here if nothing carries them --------------
let arrayRules = [];
if (fs.existsSync(ARRAY_RULES)) {
  arrayRules = JSON.parse(fs.readFileSync(ARRAY_RULES, "utf8")).rules;
  for (const r of arrayRules) {
    const k = `${r.route}\u0000${r.pointer}`;
    if (!arraysSeen.has(k)) problems.push(`array rule for a pointer no 200/200 body carries as an array: ${r.route} ${r.pointer}`);
  }
}
const ruled = new Set(arrayRules.map((r) => `${r.route}\u0000${r.pointer}`));
const unruledArrays = [...arraysSeen.entries()].filter(([k]) => !ruled.has(k)).map(([k, n]) => `${k.replace("\u0000", " ")} (longest ${n})`).sort();

const out = {
  note:
    "GENERATED by scripts/m2/build-rules-admin-reports.mjs. The resolve-id rules are DERIVED from the dumped bodies of a run, with every model read out of this lane's MongoDB by asking which collection holds each id. The array rules are copied from array-rules-admin-reports.json, where each is written by a person with the file and line that justify it. Do not edit this file: edit the declaration and rebuild.",
  builtFrom: { dumpDir: dir, bodiesRead: read, of: files.length, skipped: "any comparison that did not answer 200 on both sides" },
  counts: { resolveId: rules.length, arrayRules: arrayRules.length, arraysWithNoRule: unruledArrays.length },
  arraysWithNoRule: unruledArrays,
  rules: [...rules, ...arrayRules],
};

if (problems.length) {
  for (const p of problems) process.stderr.write(`PROBLEM: ${p}\n`);
  process.stderr.write(`REFUSING to write ${OUT}: ${problems.length} problem(s)\n`);
  process.exit(1);
}
fs.writeFileSync(OUT, `${JSON.stringify(out, null, 2)}\n`);
process.stdout.write(`${rules.length} resolve-id rule(s) and ${arrayRules.length} array rule(s) from ${read} of ${files.length} bodies -> ${OUT}\n`);
process.stdout.write(`${unruledArrays.length} array pointer(s) carry no rule and are therefore compared IN ORDER, element for element:\n`);
for (const a of unruledArrays) process.stdout.write(`  ${a}\n`);
