#!/usr/bin/env node
/*
 * M2 (worker `m2-sales-settings`) - THE MODELS A SET OF ENTRY FILES CAN REACH, by import graph.
 *
 * Earlier lanes' model-set notes cite "the closure of `prisma.<model>` over the import graph
 * reachable from the controllers" and committed no tool that computes it. This is that tool.
 *
 *   node scripts/m2/model-closure.mjs <entry.ts> [entry.ts ...]
 *
 * It follows static `import ... from` / `export ... from` / `import()` specifiers (relative and
 * `@/`), skips tests, and reports every `<anything>.<modelDelegate>.<prismaMethod>(` it meets,
 * where modelDelegate is a model of the generated MongoDB client. It OVER-approximates on purpose:
 * a model that is imported but never called on a GET path is in the answer, because being wrong in
 * that direction costs a table and being wrong in the other costs a silently empty answer.
 * Output is JSON on stdout: { files, models: { Model: [file, ...] } }.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "..", "..");
const SRC = path.join(API, "src");
const require = createRequire(path.join(API, "package.json"));
const { Prisma } = require(path.join(API, "node_modules", ".prisma", "client"));
const delegates = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name.charAt(0).toLowerCase() + m.name.slice(1), m.name]));
const METHODS = "findMany|findFirst|findUnique|findFirstOrThrow|findUniqueOrThrow|count|aggregate|groupBy|create|createMany|update|updateMany|upsert|delete|deleteMany|aggregateRaw|findRaw";

function resolve(from, spec) {
  let base;
  if (spec.startsWith("@/")) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const c of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), base]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

const seen = new Set();
const models = {};
const queue = process.argv.slice(2).map((p) => path.resolve(p));
if (!queue.length) { console.error("usage: model-closure.mjs <entry.ts> ..."); process.exit(2); }
while (queue.length) {
  const f = queue.pop();
  if (seen.has(f)) continue;
  seen.add(f);
  const text = fs.readFileSync(f, "utf8");
  for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*)["']([^"']+)["']/g)) {
    const r = resolve(f, m[1]);
    if (r && !/\.test\.tsx?$/.test(r)) queue.push(r);
  }
  for (const m of text.matchAll(new RegExp(String.raw`\.(\w+)\.(?:${METHODS})\s*[(<]`, "g"))) {
    const model = delegates.get(m[1]);
    if (model) (models[model] ||= []).push(path.relative(API, f).split(path.sep).join("/"));
  }
}
const out = {};
for (const k of Object.keys(models).sort()) out[k] = [...new Set(models[k])];
console.log(JSON.stringify({ files: seen.size, models: out }, null, 1));
