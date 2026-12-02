#!/usr/bin/env node
/*
 * Ticket 63's sweep: every `orderBy` site in apps/api/src whose sort key is a NULLABLE column on
 * PostgreSQL - the sites where MongoDB (null/missing FIRST ascending, LAST descending, measured in
 * docs/docs/findings/M2-null-ordering-1202/measure-both-directions.json) and PostgreSQL's default
 * (NULLS LAST ascending, FIRST descending) disagree. The fix is ONE seam (the orderBy walk in
 * src/lib/postgres-translated-fields.ts), so this sweep is the REACH: how many call sites that one
 * edit changes, and which of them sit in a shape the seam cannot express.
 *
 * Shaped after ticket 57's sweep-orderby-enum.mjs (values read to their balanced end, per-file
 * counts, dynamic sites counted apart and never dropped) and ticket 58's sweep-tied-order.mjs
 * (required sites, an in-memory N+1 plant, the exit code is the verdict).
 *
 * The named searches, in order:
 *   1. NULLABLE FIELDS: every `model.field` in prisma/schema.postgres.prisma declared `Type?` whose
 *      type is a scalar or an enum (not a model) - the DMMF's isRequired === false on kind "scalar"
 *      OR kind "enum", which is what the seam reads. (Until the PR #46 review the seam read kind
 *      "scalar" only, so the 9 optional enums were counted here as covered while the seam skipped
 *      them; no orderBy site sorts on one today.) Optional TO-ONE RELATIONS (`rel Model?`) are
 *      collected apart.
 *   2. ORDERBY SITES: every `orderBy` followed by `:` or `=` in a .ts file under src/ (tests reported
 *      apart), the value read to its balanced end; tagged single-line or multi-line.
 *   3. MODEL: the nearest preceding `.<model>.find*|aggregate|groupBy|count` delegate within 40 lines.
 *   4. KEYS, relation-aware: the value is walked brace by brace; a key whose value opens `{` and is a
 *      relation of the current model descends into the relation's model. Each leaf key is classified:
 *        NULLABLE      a nullable scalar of the model it belongs to - the seam writes NULLS FIRST/LAST;
 *        VIA-OPTIONAL  a REQUIRED scalar reached through an optional to-one relation - a missing
 *                      relation yields NULL that the seam CANNOT reach (Prisma has no `nulls` there);
 *        AGGREGATE     a nullable field under `_min`/`_max`/`_sum`/`_avg` - also not expressible.
 *      A value that is a bare identifier, or carries a computed key (`[sortBy]: dir`), is DYNAMIC. A
 *      computed key is RESOLVED when the same file declares `<name>: z.enum([...])`; each literal is
 *      then classified as above. An unresolved dynamic site is counted apart, with how many nullable
 *      fields its model has (the seam covers it whatever the key turns out to be).
 *
 * REQUIRED SITE: lane 52's route - AuditLogController.ts getAllAuditLogs, `{ [sortBy]: sortOrder }`
 * on auditLog, sortBy z.enum including userName - must be NULLABLE on the list, or the sweep is wrong.
 *
 * --prove: the N+1 plant, in memory (the tree is never edited). One planted site per class (NULLABLE
 * single-line, NULLABLE multi-line, NULLABLE via a resolved dynamic key, VIA-OPTIONAL, AGGREGATE) in
 * a virtual file, and one NEGATIVE per plant (the same syntax on a required key) in a second; each
 * class must rise by exactly its plants and by nothing for the negatives.
 *
 * Output: JSON (--json) or a listing. EXIT CODE IS THE VERDICT: 0 = the required site found (and,
 * with --prove, every plant counted exactly once and no negative counted), 1 = not, 2 = could not
 * answer. The JSON's `verdict` says the same.
 * Usage: node scripts/m2/sweep-orderby-nullable.mjs [--json] [--prove]
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = process.argv.slice(2);
const json = args.includes("--json");
const prove = args.includes("--prove");
const ROOT = path.join(API, "src");
const lowerFirst = (s) => s[0].toLowerCase() + s.slice(1);

// 1. NULLABLE FIELDS (and every field, for required/relation lookups)
let schema;
try {
  schema = fs.readFileSync(path.join(API, "prisma", "schema.postgres.prisma"), "utf8").replace(/\r\n/g, "\n");
} catch (e) {
  console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: String(e) }));
  process.exit(2);
}
const modelNames = new Set([...schema.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]));
const fieldsOf = new Map(); // delegate name -> Map(field -> { type, optional, list, relation })
let nullableCount = 0;
let optionalRelationCount = 0;
{
  let model = null;
  for (const l of schema.split("\n")) {
    const h = /^model (\w+) \{/.exec(l);
    if (h) { model = lowerFirst(h[1]); fieldsOf.set(model, new Map()); continue; }
    if (/^\}/.test(l)) { model = null; continue; }
    const f = /^ {2}(\w+)\s+(\w+)(\?|\[\])?/.exec(l);
    if (!model || !f) continue;
    const relation = modelNames.has(f[2]);
    const entry = { type: f[2], optional: f[3] === "?", list: f[3] === "[]", relation };
    fieldsOf.get(model).set(f[1], entry);
    if (entry.optional && !relation) nullableCount++;
    if (entry.optional && relation) optionalRelationCount++;
  }
}
const field = (model, name) => fieldsOf.get(model)?.get(name);
const isNullable = (model, name) => { const f = field(model, name); return !!f && f.optional && !f.relation && !f.list; };
const nullableNames = new Set([...fieldsOf.values()].flatMap((m) => [...m].filter(([, f]) => f.optional && !f.relation && !f.list).map(([k]) => k)));
const nullableOf = (model) => [...(fieldsOf.get(model) ?? new Map())].filter(([, f]) => f.optional && !f.relation && !f.list).map(([k]) => k);

// 2. ORDERBY SITES
function listFiles(dir) {
  const out = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== "node_modules") walk(p); }
      else if (/\.ts$/.test(e.name) && !/\.d\.ts$/.test(e.name)) out.push(p);
    }
  })(dir);
  return out.sort();
}

function readValue(text, start) {
  const open = text[start];
  if (open !== "{" && open !== "[") {
    const m = /^[^,;)\n}]*/.exec(text.slice(start));
    return { value: m[0], end: start + m[0].length };
  }
  let depth = 0, q = null;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === "\\") i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") q = c;
    else if (c === "{" || c === "[" || c === "(") depth++;
    else if (c === "}" || c === "]" || c === ")") { depth--; if (depth === 0) return { value: text.slice(start, i + 1), end: i + 1 }; }
  }
  return { value: text.slice(start), end: text.length };
}

const AGG = new Set(["_min", "_max", "_sum", "_avg"]);
/** Walk an orderBy value's text; return leaf keys as { key, model, via, agg }. */
function leafKeys(value, model) {
  const leaves = [];
  // stack frames: { model, via (optional relation crossed), agg }
  const stack = [{ model, via: false, agg: false }];
  const re = /([A-Za-z_$][\w$]*)\s*:\s*(\{)?|(\{)|(\})|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g;
  let m;
  while ((m = re.exec(value))) {
    const top = stack[stack.length - 1];
    if (m[1]) {
      const key = m[1];
      if (m[2]) {
        const f = top.model ? field(top.model, key) : undefined;
        if (AGG.has(key)) stack.push({ model: top.model, via: top.via, agg: true });
        else if (f && f.relation) stack.push({ model: lowerFirst(f.type), via: top.via || (f.optional && !f.list), agg: false });
        else if (key === "_count") stack.push({ model: null, via: false, agg: false });
        else { leaves.push({ key, model: top.model, via: top.via, agg: top.agg }); stack.push({ model: null, via: false, agg: false, sortInput: true }); }
      } else if (key !== "sort" && key !== "nulls") leaves.push({ key, model: top.model, via: top.via, agg: top.agg });
    } else if (m[3]) stack.push({ model: top.model, via: top.via, agg: top.agg });
    else if (m[4]) { if (stack.length > 1) stack.pop(); }
  }
  return leaves;
}
function classify(leaf) {
  if (!leaf.model) return null;
  const f = field(leaf.model, leaf.key);
  if (!f || f.relation) return null;
  if (leaf.agg) return isNullable(leaf.model, leaf.key) ? "AGGREGATE" : null;
  if (isNullable(leaf.model, leaf.key)) return "NULLABLE";
  if (leaf.via) return "VIA-OPTIONAL";
  return null;
}

function sweepText(rel, text) {
  const sites = [];
  const lineOf = (i) => text.slice(0, i).split("\n").length;
  for (const m of text.matchAll(/\borderBy\s*(?::|=(?!=))\s*/g)) {
    const start = m.index + m[0].length;
    const { value, end } = readValue(text, start);
    const before = text.slice(0, m.index).split("\n").slice(-40).join("\n");
    const delegates = [...before.matchAll(/\.(\w+)\s*\.\s*(?:find\w*|aggregate|groupBy|count)\s*\(/g)];
    const model = delegates.length && fieldsOf.has(delegates[delegates.length - 1][1]) ? delegates[delegates.length - 1][1] : null;
    const computed = [...value.matchAll(/\[\s*([A-Za-z_$][\w$]*)\s*\]\s*:/g)].map((c) => c[1]);
    const bare = !/^[{[]/.test(value.trim());
    const classes = new Map();
    const add = (cls, key) => { if (!classes.has(cls)) classes.set(cls, new Set()); classes.get(cls).add(key); };
    for (const leaf of leafKeys(value, model)) { const c = classify(leaf); if (c) add(c, leaf.key); }
    const resolved = {};
    for (const name of computed) {
      const e = new RegExp(`\\b${name}\\s*:\\s*z\\s*\\.\\s*enum\\(\\s*\\[([^\\]]*)\\]`).exec(text);
      if (!e) continue;
      const lits = [...e[1].matchAll(/["'`]([\w$]+)["'`]/g)].map((x) => x[1]);
      resolved[name] = lits;
      for (const k of lits) { const c = classify({ key: k, model, via: false, agg: false }); if (c) add(c, k); }
    }
    const unresolved = computed.filter((c) => !resolved[c]);
    // No model named: a leaf key that is nullable on ANY model is a NAME hit, counted apart, never dropped.
    const nameOnly = model ? [] : [...new Set(leafKeys(value, null).map((l) => l.key).filter((k) => nullableNames.has(k)))].sort();
    const dynamic = bare || computed.length > 0;
    sites.push({
      file: rel, line: lineOf(m.index), endLine: lineOf(end),
      shape: value.includes("\n") ? "multi-line" : "single-line",
      test: /\.test\.ts$/.test(rel), model, dynamic,
      dynamicResolved: computed.length > 0 && unresolved.length === 0 ? resolved : undefined,
      dynamicUnresolved: bare || unresolved.length > 0,
      modelNullableFields: (bare || unresolved.length > 0) && model ? nullableOf(model).length : undefined,
      classes: Object.fromEntries([...classes].map(([k, v]) => [k, [...v].sort()])),
      nameOnly: nameOnly.length ? nameOnly : undefined,
    });
  }
  return sites;
}

function sweep(extra = []) {
  const all = [];
  for (const file of listFiles(ROOT)) {
    const rel = path.relative(API, file).split(path.sep).join("/");
    all.push(...sweepText(rel, fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n")));
  }
  for (const [rel, text] of extra) all.push(...sweepText(rel, text));
  return all;
}

const CLASSES = ["NULLABLE", "VIA-OPTIONAL", "AGGREGATE"];
const tally = (xs) => ({ total: xs.length, singleLine: xs.filter((s) => s.shape === "single-line").length, multiLine: xs.filter((s) => s.shape === "multi-line").length, nonTest: xs.filter((s) => !s.test).length });
const byClass = (sites) => Object.fromEntries(CLASSES.map((c) => [c, sites.filter((s) => s.classes[c])]));

const sites = sweep();
const cls = byClass(sites);
const onList = sites.filter((s) => Object.keys(s.classes).length);

// REQUIRED SITE
const required = [{
  site: "lane 52: AuditLogController.ts getAllAuditLogs { [sortBy]: sortOrder } on auditLog.userName",
  ok: cls.NULLABLE.some((s) => s.file === "src/controller/global/audit/AuditLogController.ts" && s.model === "auditLog" && s.classes.NULLABLE.includes("userName") && s.dynamicResolved),
}];

// --prove: the N+1 plant
let plant = null;
if (prove) {
  // Plant targets read from the schema, so the plant cannot name a field that does not exist.
  const viaPair = (() => {
    for (const [m, fs_] of fieldsOf) for (const [rel, f] of fs_) {
      if (!f.relation || !f.optional || f.list) continue;
      const target = lowerFirst(f.type);
      const req = [...(fieldsOf.get(target) ?? new Map())].find(([k, tf]) => !tf.optional && !tf.relation && !tf.list && k !== "id");
      if (req) return { m, rel, req: req[0] };
    }
    return null;
  })();
  if (!isNullable("auditLog", "userName") || isNullable("auditLog", "timestamp") || !viaPair) {
    console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: "plant targets not in the schema" }));
    process.exit(2);
  }
  const { m: vm, rel: vrel, req: vreq } = viaPair;
  const P = `
const a = await prisma.auditLog.findMany({ orderBy: { userName: "asc" } });
const b = await prisma.auditLog.findMany({
  orderBy: [
    { userName: "desc" },
  ],
});
const Q = z.object({ plantKey: z.enum(["userName", "action"]) });
const c = await prisma.auditLog.findMany({ orderBy: { [plantKey]: dir } });
const d = await prisma.${vm}.findMany({ orderBy: { ${vrel}: { ${vreq}: "asc" } } });
const e = await prisma.auditLog.groupBy({ by: ["action"], orderBy: { _max: { userName: "asc" } } });
`;
  const N = `
const a = await prisma.auditLog.findMany({ orderBy: { timestamp: "asc" } });
const b = await prisma.auditLog.findMany({
  orderBy: [
    { timestamp: "desc" },
  ],
});
const Q = z.object({ negKey: z.enum(["timestamp", "action"]) });
const c = await prisma.auditLog.findMany({ orderBy: { [negKey]: dir } });
const d = await prisma.${vm}.findMany({ orderBy: { id: "asc" } });
const e = await prisma.auditLog.groupBy({ by: ["action"], orderBy: { _max: { timestamp: "asc" } } });
`;
  const withPos = byClass(sweep([["src/__plant__/positive.ts", P]]));
  const withNeg = byClass(sweep([["src/__plant__/negative.ts", N]]));
  const expected = { NULLABLE: 3, "VIA-OPTIONAL": 1, AGGREGATE: 1 };
  plant = { viaTarget: `${vm}.${vrel}.${vreq}` };
  for (const k of CLASSES) {
    const p = { base: cls[k].length, planted: withPos[k].length, negative: withNeg[k].length, expectedRise: expected[k] };
    p.ok = p.planted === p.base + expected[k] && p.negative === p.base;
    plant[k] = p;
  }
}

const verdict = required.every((r) => r.ok) && (!plant || CLASSES.every((k) => plant[k].ok)) ? "PASS" : "FAIL";
let ref = null, dirty = null;
try {
  ref = execFileSync("git", ["rev-parse", "HEAD"], { cwd: API }).toString().trim();
  dirty = execFileSync("git", ["status", "--porcelain", "--", "src", "prisma/schema.postgres.prisma", "scripts/m2/sweep-orderby-nullable.mjs"], { cwd: API }).toString().trim().length > 0;
} catch { /* not a checkout */ }
const perFile = {};
for (const s of onList) perFile[s.file] = (perFile[s.file] ?? 0) + 1;
const report = {
  verdict, ref, dirty,
  nullableFields: nullableCount,
  optionalToOneRelations: optionalRelationCount,
  filesScanned: listFiles(ROOT).length,
  orderBySites: tally(sites),
  dynamicSites: tally(sites.filter((s) => s.dynamic)),
  dynamicResolved: tally(sites.filter((s) => s.dynamicResolved)),
  dynamicUnresolved: tally(sites.filter((s) => s.dynamicUnresolved)),
  noModelNamed: tally(sites.filter((s) => !s.model)),
  noModelNamedNullableNameHits: sites.filter((s) => s.nameOnly).map(({ file, line, nameOnly, test }) => ({ file, line, nameOnly, test })),
  onList: tally(onList),
  byClass: Object.fromEntries(CLASSES.map((c) => [c, tally(cls[c])])),
  keysByClass: Object.fromEntries(CLASSES.map((c) => [c, Object.fromEntries([...new Set(cls[c].flatMap((s) => s.classes[c]))].sort().map((k) => [k, cls[c].filter((s) => s.classes[c].includes(k)).length]))])),
  required, plant, perFile,
  sites: onList,
  dynamicUnresolvedSites: sites.filter((s) => s.dynamicUnresolved).map(({ file, line, model, modelNullableFields }) => ({ file, line, model, modelNullableFields })),
};
if (json) process.stdout.write(JSON.stringify(report, null, 2) + "\n");
else {
  console.log(`verdict ${verdict} at ${ref}${dirty ? " (DIRTY)" : ""}; nullable fields ${nullableCount}, optional to-one relations ${optionalRelationCount}, files ${report.filesScanned}`);
  console.log(`orderBy sites ${JSON.stringify(report.orderBySites)}; on the list ${JSON.stringify(report.onList)}`);
  for (const c of CLASSES) console.log(`  ${c}: ${JSON.stringify(report.byClass[c])}`);
  console.log(`no model named ${JSON.stringify(report.noModelNamed)}; of them a nullable NAME hit: ${report.noModelNamedNullableNameHits.length}`);
  console.log(`dynamic ${JSON.stringify(report.dynamicSites)}; resolved ${JSON.stringify(report.dynamicResolved)}; unresolved ${JSON.stringify(report.dynamicUnresolved)}`);
  for (const r of required) console.log(`  required: ${r.site} ${r.ok ? "FOUND" : "MISSING"}`);
  if (plant) for (const c of CLASSES) console.log(`  plant ${c}: base ${plant[c].base} planted ${plant[c].planted} (+${plant[c].expectedRise} expected) negative ${plant[c].negative} ${plant[c].ok ? "ok" : "WRONG"}`);
}
process.exit(verdict === "PASS" ? 0 : 1);
