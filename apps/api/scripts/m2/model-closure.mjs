#!/usr/bin/env node
/*
 * M2 - THE MODEL CLOSURE OF A SET OF ENTRY FILES: every `<client>.<model>` delegate named in any
 * file reachable through the import graph from the entries.
 *
 * The accounting lane's model set says it is "the closure of prisma.<model> over the import graph"
 * and names a script that was never committed. This is that script, written once so a lane's table
 * set is a measurement a second person can re-take rather than a list somebody remembers.
 *
 * WHAT IT IS AND IS NOT. It follows static `import ... from` / `export ... from` / `require()` /
 * `import()` specifiers that resolve inside `src/` (`@/x` -> `src/x`, and relative paths). It then
 * reports every `IDENT.<lowerCamelModel>` where the lowerCamel name is a model of the generated
 * PostgreSQL client. That OVER-approximates (a model named in a function the routes never call is
 * still listed) and it cannot under-approximate short of a delegate reached by a computed name,
 * which it counts and prints (`dynamicDelegates`) rather than ignoring.
 *
 *   node scripts/m2/model-closure.mjs [--json] <entry.ts> [entry.ts ...]
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "..", "..");
const SRC = path.join(API, "src");
const require = createRequire(path.join(API, "package.json"));
const { Prisma } = require(path.join(API, "node_modules", ".prisma", "client-postgres"));

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const entries = args.filter((a) => !a.startsWith("--")).map((a) => path.resolve(a));
if (!entries.length) {
  console.error("usage: model-closure.mjs [--json] <entry.ts> ...");
  process.exit(2);
}
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const modelOf = new Map(Prisma.dmmf.datamodel.models.map((m) => [lower(m.name), m.name]));

function resolve(from, spec) {
  let base;
  if (spec.startsWith("@/")) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, path.join(base, "index.ts"), path.join(base, "index.js")]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

const seen = new Set();
const queue = [...entries];
const usedBy = new Map(); // model -> Set(file)
const dynamic = [];
const SPEC = /(?:from\s+|require\(\s*|import\(\s*)["']([^"']+)["']/g;
const DELEGATE = /\b([A-Za-z_$][\w$]*)\s*\.\s*([a-z][A-Za-z0-9]*)\s*\.\s*(findMany|findFirst|findFirstOrThrow|findUnique|findUniqueOrThrow|count|aggregate|groupBy|create|createMany|update|updateMany|upsert|delete|deleteMany|aggregateRaw|findRaw)\b/g;
const DYNAMIC = /\b(prisma|tx|db|client)\s*\[\s*[^\]"']+\]/g;
while (queue.length) {
  const file = queue.pop();
  if (seen.has(file)) continue;
  seen.add(file);
  if (/\.test\.tsx?$/.test(file)) continue;
  const text = fs.readFileSync(file, "utf8");
  for (const m of text.matchAll(SPEC)) {
    const r = resolve(file, m[1]);
    if (r && !seen.has(r)) queue.push(r);
  }
  for (const m of text.matchAll(DELEGATE)) {
    const model = modelOf.get(m[2]);
    if (!model) continue;
    if (!usedBy.has(model)) usedBy.set(model, new Set());
    usedBy.get(model).add(path.relative(API, file).split(path.sep).join("/"));
  }
  for (const m of text.matchAll(DYNAMIC)) dynamic.push(`${path.relative(API, file).split(path.sep).join("/")}: ${m[0]}`);
}
const models = [...usedBy.keys()].sort();
if (asJson) {
  console.log(JSON.stringify({ entries: entries.map((e) => path.relative(API, e).split(path.sep).join("/")), files: seen.size, fileList: [...seen].map((x) => path.relative(API, x).split(path.sep).join("/")).sort(), models, usedBy: Object.fromEntries(models.map((m) => [m, [...usedBy.get(m)].sort()])), dynamicDelegates: dynamic }, null, 2));
} else {
  console.log(`# ${seen.size} files reachable from ${entries.length} entr${entries.length === 1 ? "y" : "ies"}; ${models.length} models; ${dynamic.length} computed-name delegate site(s)`);
  for (const m of models) console.log(`${m}\t${usedBy.get(m).size}\t${[...usedBy.get(m)].sort().slice(0, 3).join(", ")}`);
  for (const d of dynamic) console.log(`DYNAMIC\t${d}`);
}
