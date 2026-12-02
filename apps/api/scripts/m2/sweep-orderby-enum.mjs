#!/usr/bin/env node
/*
 * Ticket 57's sweep: every `orderBy` site in apps/api/src that sorts on an ENUM-TYPED field.
 *
 * Why it matters: PostgreSQL sorts an enum column by declaration order, MongoDB by binary string
 * order. Ticket 57 declares every enum in code-unit order, so these sites now sort alike; this sweep
 * is the measurement of how many call sites that fixes without an edit.
 *
 * The named searches, in order:
 *   1. ENUM FIELDS: every `model.field` in prisma/schema.postgres.prisma whose type is an enum
 *      declared in the same file (scalar, optional or list).
 *   2. ORDERBY SITES: every `orderBy` followed by `:` or `=` in a .ts file under src/ (tests
 *      included, reported apart). The value is read to its balanced end, so a site written over
 *      several lines is one site, the same as a site on one line; each is tagged single-line or
 *      multi-line.
 *   3. KEYS: every `identifier:` key inside that value at any depth. A site is a HIT when a key is
 *      the name of an enum-typed field on any model. A value that is a bare identifier or carries a
 *      computed key (`[field]: dir`) is DYNAMIC: its key cannot be read from the text and it is
 *      counted apart, never silently dropped.
 *   4. MODEL: the nearest preceding `.<model>.find|aggregate|groupBy` delegate within 40 lines names
 *      the model, and the hit is CONFIRMED when that model's field of that name is enum-typed. A hit
 *      whose model cannot be named, or whose model's field is not an enum, stays a NAME hit only.
 *
 * Output: one JSON object on stdout (--json) or a readable listing. Exit 0 always; it measures.
 * Usage: node scripts/m2/sweep-orderby-enum.mjs [--json] [--root <dir>]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = process.argv.slice(2);
const json = args.includes("--json");
const rootArg = args.indexOf("--root");
const ROOT = rootArg >= 0 ? path.resolve(args[rootArg + 1]) : path.join(API, "src");

// 1. ENUM FIELDS
const schema = fs.readFileSync(path.join(API, "prisma", "schema.postgres.prisma"), "utf8").replace(/\r\n/g, "\n");
const enums = new Set([...schema.matchAll(/^enum (\w+) \{/gm)].map((m) => m[1]));
const enumFields = new Map(); // model(lowerFirst) -> Set(field)
const enumFieldNames = new Set();
let fieldCount = 0;
{
  let model = null;
  for (const l of schema.split("\n")) {
    const h = /^model (\w+) \{/.exec(l);
    if (h) { model = h[1][0].toLowerCase() + h[1].slice(1); enumFields.set(model, new Set()); continue; }
    if (/^\}/.test(l)) { model = null; continue; }
    const f = /^ {2}(\w+)\s+(\w+)(\?|\[\])?/.exec(l);
    if (model && f && enums.has(f[2])) { enumFields.get(model).add(f[1]); enumFieldNames.add(f[1]); fieldCount++; }
  }
}

// 2. ORDERBY SITES
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules") walk(p); }
    else if (/\.ts$/.test(e.name) && !/\.d\.ts$/.test(e.name)) files.push(p);
  }
})(ROOT);
files.sort();

function readValue(text, start) {
  // from `start` (first non-space after : or =), read a balanced {..} / [..] value, or a bare expression to , ; ) or newline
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

const sites = [];
for (const file of files) {
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const lineOf = (i) => text.slice(0, i).split("\n").length;
  for (const m of text.matchAll(/\borderBy\s*(?::|=(?!=))\s*/g)) {
    const start = m.index + m[0].length;
    const { value, end } = readValue(text, start);
    const line = lineOf(m.index);
    const shape = value.includes("\n") ? "multi-line" : "single-line";
    const keys = [...value.matchAll(/([A-Za-z_$][\w$]*)\s*:/g)].map((k) => k[1]);
    const computed = /\[[^\]]*\]\s*:/.test(value);
    const bare = !/^[{[]/.test(value.trim());
    const hitKeys = [...new Set(keys.filter((k) => enumFieldNames.has(k)))];
    const before = text.slice(0, m.index).split("\n").slice(-40).join("\n");
    const delegates = [...before.matchAll(/\.(\w+)\s*\.\s*(?:find\w*|aggregate|groupBy|count)\s*\(/g)];
    const model = delegates.length ? delegates[delegates.length - 1][1] : null;
    const confirmed = model && enumFields.has(model) ? hitKeys.filter((k) => enumFields.get(model).has(k)) : [];
    sites.push({
      file: path.relative(API, file).split(path.sep).join("/"),
      line, endLine: lineOf(end), shape, test: /\.test\.ts$/.test(file),
      dynamic: bare || computed, hitKeys, model, confirmed,
    });
  }
}

const hits = sites.filter((s) => s.hitKeys.length);
const perFile = {};
for (const s of hits) perFile[s.file] = (perFile[s.file] ?? 0) + 1;
const tally = (xs) => ({
  total: xs.length,
  singleLine: xs.filter((s) => s.shape === "single-line").length,
  multiLine: xs.filter((s) => s.shape === "multi-line").length,
  nonTest: xs.filter((s) => !s.test).length,
});
const report = {
  root: path.relative(API, ROOT).split(path.sep).join("/") || ".",
  enums: enums.size,
  enumTypedFields: fieldCount,
  enumFieldNames: [...enumFieldNames].sort(),
  filesScanned: files.length,
  orderBySites: tally(sites),
  dynamicSites: tally(sites.filter((s) => s.dynamic)),
  nameHits: tally(hits),
  confirmedHits: tally(hits.filter((s) => s.confirmed.length)),
  hitsByKey: Object.fromEntries([...new Set(hits.flatMap((s) => s.hitKeys))].sort().map((k) => [k, hits.filter((s) => s.hitKeys.includes(k)).length])),
  perFile,
  hits,
  dynamic: sites.filter((s) => s.dynamic).map(({ file, line, shape }) => ({ file, line, shape })),
};
if (json) process.stdout.write(JSON.stringify(report, null, 2) + "\n");
else {
  console.log(`enums ${report.enums}, enum-typed fields ${report.enumTypedFields}, files ${report.filesScanned}`);
  console.log(`orderBy sites ${JSON.stringify(report.orderBySites)}; dynamic ${JSON.stringify(report.dynamicSites)}`);
  console.log(`enum-key hits ${JSON.stringify(report.nameHits)}; model-confirmed ${JSON.stringify(report.confirmedHits)}`);
  for (const s of hits) console.log(`  ${s.file}:${s.line} ${s.shape} keys=${s.hitKeys.join(",")} model=${s.model ?? "?"} confirmed=${s.confirmed.join(",") || "-"}`);
}
