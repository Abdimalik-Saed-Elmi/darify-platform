#!/usr/bin/env node
/*
 * Ticket 58's sweep: every site in the port whose ORDER is not total - where the order of tied (or
 * simply unordered) rows falls out of the database's physical layout, which differs between two
 * from-nothing PostgreSQL loads and can differ between two reads of ONE PostgreSQL database.
 *
 * Shaped after ticket 57's sweep (sweep-orderby-enum.mjs): named searches over apps/api/src, values
 * read to their balanced end, per-file counts, dynamic sites counted apart and never dropped.
 *
 * THE FOUR SHAPES (the ticket's text plus its three amendments - an orderBy-only sweep misses B-D):
 *   A  ORDERBY-ADMITS-TIES   an `orderBy` whose keys do not include a unique key of the model it
 *                            sorts (`id`, a single-field @unique, or every field of an @@unique).
 *   B  JS-SORT-ADMITS-TIES   `.sort(` / `.toSorted(` with a comparator that never reads an `id`:
 *                            Array.prototype.sort is stable, so tied elements keep their INPUT
 *                            order - which is the unordered read's order (amendment, PR #37).
 *   C  POSITIONAL-UNORDERED  a read with no total order consumed by position:
 *                            C1 `findFirst`/`findFirstOrThrow` with no top-level orderBy, split by
 *                               whether its `where` names a unique key (one row at most) or not;
 *                            C2 `<x>[0]` where `<x>` was assigned from an unordered findMany in the
 *                               same file;
 *                            C3 `buildingIds[0]` in apps/api/src AND apps/web - the consumers of
 *                               resolveStaffBuildingIdsForUser (amendment, PR #36), cross-module.
 *   D  UNORDERED-LIST-READ   a list read with no orderBy: D1 a top-level `findMany` without a
 *                            top-level orderBy; D2 a LIST relation (`Model[]` in the schema) under
 *                            `select`/`include` whose value carries no orderBy - including a value
 *                            that is a same-file const, which is how staffAssignmentListSelect
 *                            (amendment, PR #38) is reached.
 *
 * REQUIRED SITES: the three routes whose (order) classes moved on M2-core-manager-merged-1202 and
 * the amendment sites must be on the list, or the sweep is wrong; the verdict says so. A required site
 * marked `fixedBy` must be on the list in a tree WITHOUT the fix and OFF it in a tree with it.
 *
 * --prove: the N+1 plant. One planted site per shape (A, B, C1, C2, D1; D2 twice, one per path) is
 * added as a virtual file, and one NEGATIVE per plant (a total order of the same syntax) in a second
 * virtual file; each shape's count must rise by exactly its plants and the negatives by nothing. The plant is in memory, so the tree is never edited.
 *
 * Output: one JSON object (--json) or a readable listing. EXIT CODE IS THE VERDICT: 0 = every
 * required site found (and, with --prove, every plant counted exactly once and no negative counted),
 * 1 = not, 2 = could not answer. The JSON carries the same verdict.
 * Usage: node scripts/m2/sweep-tied-order.mjs [--json] [--prove] [--at <ref>]
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE_API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = process.argv.slice(2);
const json = args.includes("--json");
const prove = args.includes("--prove");
// --at <ref>: sweep a COMMITTED tree (git archive of apps/api/src, the schema and apps/web into a temp
// dir), so the measure-first report is taken on a clean ref while this worktree carries the fix.
const atArg = args.indexOf("--at");
const AT = atArg >= 0 ? args[atArg + 1] : null;
let API = HERE_API;
if (AT) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sweep58-"));
  const tar = path.join(tmp, "tree.tar");
  execFileSync("git", ["archive", "-o", tar, AT, "--", "apps/api/src", "apps/api/prisma/schema.postgres.prisma", "apps/web"], { cwd: path.resolve(HERE_API, "..", "..") });
  execFileSync("tar", ["-xf", "tree.tar"], { cwd: tmp });
  API = path.join(tmp, "apps", "api");
}
const WEB = path.resolve(API, "..", "web");

// ---- the schema: unique keys and list-relation fields, per model ------------------------------
const schema = fs.readFileSync(path.join(API, "prisma", "schema.postgres.prisma"), "utf8").replace(/\r\n/g, "\n");
const models = new Set([...schema.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]));
const uniqueSingle = new Map(); // delegate -> Set(field)
const uniqueCompound = new Map(); // delegate -> [[fields]]
const listRelations = new Set();
{
  let model = null;
  for (const l of schema.split("\n")) {
    const h = /^model (\w+) \{/.exec(l);
    if (h) { model = h[1][0].toLowerCase() + h[1].slice(1); uniqueSingle.set(model, new Set()); uniqueCompound.set(model, []); continue; }
    if (/^\}/.test(l)) { model = null; continue; }
    if (!model) continue;
    const f = /^ {2}(\w+)\s+(\w+)(\?|\[\])?/.exec(l);
    if (f && /@id\b|@unique\b/.test(l)) uniqueSingle.get(model).add(f[1]);
    if (f && f[3] === "[]" && models.has(f[2])) listRelations.add(f[1]);
    const c = /^\s+@@(?:unique|id)\(\s*(?:fields:\s*)?\[([^\]]+)\]/.exec(l);
    if (c) uniqueCompound.get(model).push(c[1].split(",").map((s) => s.trim().replace(/\(.*$/, "")));
  }
}
const isTotal = (model, keys) => {
  if (keys.includes("id")) return true;
  if (!model || !uniqueSingle.has(model)) return false;
  if (keys.some((k) => uniqueSingle.get(model).has(k))) return true;
  return uniqueCompound.get(model).some((fs_) => fs_.every((k) => keys.includes(k)));
};

// ---- the files ---------------------------------------------------------------------------------
function walk(d, out, re) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== ".next") walk(p, out, re); }
    else if (re.test(e.name) && !/\.d\.ts$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}
const rel = (f) => path.relative(path.resolve(API, ".."), f).split(path.sep).join("/");
const loadAll = (list) => list.sort().map((f) => ({ file: rel(f), text: fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n") }));
const apiFiles = loadAll(walk(path.join(API, "src"), [], /\.ts$/));
const webFiles = fs.existsSync(WEB) ? loadAll(walk(WEB, [], /\.(ts|tsx)$/)) : [];

// ---- text helpers ------------------------------------------------------------------------------
function readBalanced(text, start) {
  const open = text[start];
  if (open !== "{" && open !== "[" && open !== "(") {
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
/** The keys at depth 1 of an object literal `{...}`; `spread` when it carries `...x`. */
function topKeys(obj) {
  const keys = []; let depth = 0, q = null, spread = false, seg = "";
  for (let i = 0; i < obj.length; i++) {
    const c = obj[i];
    if (q) { if (c === "\\") i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; continue; }
    if ("{[(".includes(c)) { depth++; if (depth === 1) { seg = ""; continue; } }
    if ("}])".includes(c)) { depth--; }
    if (depth === 1) {
      if (c === ",") { flush(); seg = ""; } else seg += c;
    }
    if (depth === 0 && c === "}") flush();
  }
  function flush() {
    const s = seg.trim(); seg = "";
    if (!s) return;
    if (s.startsWith("...")) { spread = true; return; }
    const k = /^([A-Za-z_$][\w$]*)\s*(:|$)/.exec(s);
    if (k) keys.push(k[1]);
  }
  return { keys: [...new Set(keys)], spread };
}
const lineOf = (text, i) => text.slice(0, i).split("\n").length;
const constObject = (text, name) => {
  const m = new RegExp(`\\bconst\\s+${name}\\s*(?::[^=]+)?=\\s*`).exec(text);
  if (!m) return null;
  const start = m.index + m[0].length;
  return text[start] === "{" ? readBalanced(text, start).value : null;
};
/** The chain of keys of the object literals enclosing `idx`, innermost first. */
function enclosingKeys(text, idx) {
  const chain = []; let depth = 0;
  for (let i = idx - 1; i >= 0 && chain.length < 6; i--) {
    const c = text[i];
    if (c === "}" || c === "]" || c === ")") depth++;
    else if (c === "{" || c === "[" || c === "(") {
      if (depth > 0) { depth--; continue; }
      if (c !== "{") { chain.push(c); continue; }
      const k = /([A-Za-z_$][\w$]*)\s*:\s*$/.exec(text.slice(Math.max(0, i - 80), i));
      chain.push(k ? k[1] : "?");
    }
  }
  return chain;
}
const delegateBefore = (text, idx) => {
  const before = text.slice(Math.max(0, idx - 4000), idx);
  const d = [...before.matchAll(/\.(\w+)\s*\.\s*(?:find\w*|aggregate|groupBy|count)\s*\(/g)];
  return d.length ? d[d.length - 1][1] : null;
};
const WRITE_OR_FILTER = /\b(create|createMany|connect|connectOrCreate|disconnect|set|upsert|update|updateMany|delete|deleteMany|some|every|none|is|isNot)\s*:/;

// ---- the sweep ---------------------------------------------------------------------------------
function sweep(api, web) {
  const S = { A: [], B: [], C1: [], C2: [], C3: [], D1: [], D2: [], dynamic: [] };
  for (const { file, text } of api) {
    // A
    for (const m of text.matchAll(/\borderBy\s*(?::|=(?!=))\s*/g)) {
      const start = m.index + m[0].length;
      const { value } = readBalanced(text, start);
      const line = lineOf(text, m.index);
      const bare = !/^[{[]/.test(value.trim());
      const computed = /\[[^\]]*\]\s*:/.test(value);
      if (bare || computed) { S.dynamic.push({ shape: "A", file, line }); continue; }
      const keys = [...value.matchAll(/([A-Za-z_$][\w$]*)\s*:/g)].map((k) => k[1]).filter((k) => !["sort", "nulls"].includes(k));
      const model = delegateBefore(text, m.index);
      if (!isTotal(model, keys)) S.A.push({ file, line, keys: [...new Set(keys)], model });
    }
    // B
    for (const m of text.matchAll(/\.(sort|toSorted)\s*\(/g)) {
      const { value } = readBalanced(text, m.index + m[0].length - 1);
      const cmp = value.slice(1, -1).trim();
      if (!cmp) continue; // no comparator: equal primitives are indistinguishable
      if (/\bid\b/.test(cmp)) continue; // reads an id: total
      S.B.push({ file, line: lineOf(text, m.index), comparator: cmp.replace(/\s+/g, " ").slice(0, 100) });
    }
    // C1, D1 (and C2's candidates)
    const unorderedVars = new Map();
    for (const m of text.matchAll(/\.(\w+)\s*\.\s*(findFirst|findFirstOrThrow|findMany)\s*\(/g)) {
      const open = m.index + m[0].length - 1;
      const { value } = readBalanced(text, open);
      const inner = value.slice(1, -1).trim();
      const line = lineOf(text, m.index);
      const model = m[1];
      if (inner && !inner.startsWith("{")) { S.dynamic.push({ shape: m[2] === "findMany" ? "D1" : "C1", file, line }); continue; }
      const { keys, spread } = inner ? topKeys(inner) : { keys: [], spread: false };
      if (keys.includes("orderBy")) continue;
      if (spread) { S.dynamic.push({ shape: m[2] === "findMany" ? "D1" : "C1", file, line }); continue; }
      if (m[2] === "findMany") {
        S.D1.push({ file, line, model });
        const assign = /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?(?:[\w$.]+\s*)$/.exec(text.slice(Math.max(0, m.index - 120), m.index));
        if (assign) unorderedVars.set(assign[1], line);
      } else {
        let whereKeys = [];
        const w = /\bwhere\s*:\s*/.exec(inner);
        if (w && inner[w.index + w[0].length] === "{") whereKeys = topKeys(readBalanced(inner, w.index + w[0].length).value).keys;
        S.C1.push({ file, line, model, filter: isTotal(model, whereKeys) ? "unique-key" : "may-match-many" });
      }
    }
    // C2
    for (const [v, defLine] of unorderedVars)
      for (const m of text.matchAll(new RegExp(`\\b${v.replace(/\$/g, "\\$")}\\s*(?:\\[0\\]|\\.at\\(0\\))`, "g")))
        S.C2.push({ file, line: lineOf(text, m.index), variable: v, readAt: defLine });
    // D2
    for (const m of text.matchAll(/\b([A-Za-z_$][\w$]*)\s*:\s*/g)) {
      if (!listRelations.has(m[1])) continue;
      const start = m.index + m[0].length;
      let value = readBalanced(text, start).value.trim();
      let via = null;
      if (/^[A-Za-z_$][\w$]*$/.test(value) && value !== "true" && value !== "false") {
        const obj = constObject(text, value);
        if (!obj) continue;
        via = value; value = obj;
      }
      if (value !== "true" && !value.startsWith("{")) continue;
      const chain = enclosingKeys(text, m.index);
      if (chain.some((k) => k === "_count" || k === "where" || k === "data")) continue;
      // Under select/include by position - or, wherever it sits (a `return {...}` later passed as
      // `select`, as companyUserSelect is), a value whose own keys are exactly a relation read's.
      const readArg = value.startsWith("{") && (() => {
        const { keys } = topKeys(value);
        return keys.length > 0 && keys.some((k) => ["select", "include", "where"].includes(k)) &&
          keys.every((k) => ["where", "select", "include", "orderBy", "take", "skip", "distinct", "cursor"].includes(k));
      })();
      if (!["select", "include"].includes(chain[0]) && !readArg) continue;
      if (value.startsWith("{")) {
        const { keys, spread } = topKeys(value);
        if (keys.includes("orderBy")) continue;
        if (WRITE_OR_FILTER.test(value) && !/\b(select|include|where)\s*:/.test(value)) continue;
        if (spread) { S.dynamic.push({ shape: "D2", file, line: lineOf(text, m.index) }); continue; }
      }
      S.D2.push({ file, line: lineOf(text, m.index), relation: m[1], ...(via ? { via } : {}) });
    }
  }
  // C3: the positional consumers of resolveStaffBuildingIdsForUser's array, both apps.
  for (const { file, text } of [...api, ...web])
    for (const m of text.matchAll(/\bbuildingIds\s*\[0\]/g)) {
      const lineText = text.slice(text.lastIndexOf("\n", m.index) + 1, m.index).trim();
      if (/^(\*|\/\/|\/\*)/.test(lineText)) continue; // prose in a comment, not a read
      const pre = text.slice(Math.max(0, m.index - 60), m.index);
      S.C3.push({ file, line: lineOf(text, m.index), guardedSingle: /length\s*===\s*1\s*\?\s*$/.test(pre) });
    }
  return S;
}

const perFile = (xs) => { const o = {}; for (const s of xs) o[s.file] = (o[s.file] ?? 0) + 1; return o; };
const near = (xs, file, line) => xs.some((s) => s.file === file && (line === null || Math.abs(s.line - line) <= 3));

// The required sites, on this tree. The three moved routes, then the amendments.
const REQUIRED = [
  { shape: "A", file: "api/src/controller/admin/owner/OwnerController.ts", line: 199, why: "GET /manager/owners/:ownerId /data/ownerships (moved class)" },
  { shape: "A", file: "api/src/controller/admin/owner/OwnerFinanceController.ts", line: 226, why: "GET /manager/owners/:ownerId/ledger /data/ownerships (moved class)" },
  { shape: "A", file: "api/src/controller/property-owner/PropertyOwnerController.ts", line: 283, why: "GET /property-owner/units /data (moved class)" },
  { shape: "B", file: "api/src/services/supplier/supplier-bill.service.ts", line: 569, why: "getSupplierProfile bills sorted on billDate (amendment, PR #37)" },
  { shape: "B", file: "api/src/services/supplier/supplier-bill.service.ts", line: 603, why: "getSupplierProfile payments sorted on paidAt (amendment, PR #37)" },
  { shape: "B", file: "api/src/services/supplier/supplier-bill.service.ts", line: 640, why: "getSupplierProfile statement sorted on date, charge (amendment, PR #37)" },
  { shape: "D1", file: "api/src/services/supplier/supplier-bill.service.ts", line: 573, why: "getSupplierProfile's unordered supplierPayment read (amendment, PR #37)" },
  { shape: "D2", file: "api/src/controller/admin/user/CompanyUsers.Controller.ts", line: 158, why: "staffAssignmentListSelect (amendment, PR #38)" },
  // fixedBy: ticket 58 gives this read a total order, so it must be ON the list in a tree without the
  // fix and OFF it in a tree with it - the sweep proves the fix both ways. Its line moves with the fix's
  // doc comment, so it is matched by file alone.
  { shape: "D1", file: "api/src/utils/staff-assignment.ts", line: null, why: "resolveStaffBuildingIdsForUser (amendment, PR #36)", fixedBy: 58 },
  { shape: "C3", file: "web/app/api/auth/[...nextauth]/AuthOptions.ts", line: 369, why: "the web session's default building = buildingIds[0] (amendment, PR #36)" },
];

let ref = null, dirty = null;
try {
  ref = execFileSync("git", ["rev-parse", AT ? `${AT}^{commit}` : "HEAD"], { cwd: HERE_API, encoding: "utf8" }).trim();
  dirty = AT ? false : execFileSync("git", ["status", "--porcelain", "--", "src", "../web"], { cwd: HERE_API, encoding: "utf8" }).trim().length > 0;
} catch { /* reported as null */ }
// Is the ticket-58 fix in the swept tree? Read from the tree itself, never assumed.
const fixIn = /orderBy:\s*\[\{\s*createdAt:\s*"asc"\s*\},\s*\{\s*id:\s*"asc"\s*\}\]/.test(apiFiles.find((f) => f.file === "api/src/utils/staff-assignment.ts")?.text ?? "");

const S = sweep(apiFiles, webFiles);
const required = REQUIRED.map((r) => {
  const found = near(S[r.shape], r.file, r.line);
  const expectFound = !(r.fixedBy && fixIn);
  return { ...r, found, expectFound, ok: found === expectFound };
});

let plant = null;
if (prove) {
  const P = "api/src/__plant__/plant.ts";
  const positive = `
const a = await prisma.ownership.findMany({ where: { x: 1 }, orderBy: { startDate: "desc" } });
const b = rows.sort((x, y) => y.when.getTime() - x.when.getTime());
const c = await prisma.ownership.findFirst({ where: { ownerId: u } });
const plantedRows = await prisma.lease.findMany({ where: { unitId: u } });
const d = plantedRows[0];
const e = await prisma.user.findUnique({ where: { id: u }, select: { ownerships: { where: { isDeleted: false } } } });
const plantedListSelect = { where: { isDeleted: false }, select: { id: true } } as const;
function plantedUserSelect() { return { id: true, staffAssignments: plantedListSelect }; }
`;
  const negative = `
const a2 = await prisma.ownership.findMany({ where: { x: 1 }, orderBy: [{ startDate: "desc" }, { id: "asc" }] });
const b2 = rows.sort((x, y) => y.when.getTime() - x.when.getTime() || x.id.localeCompare(y.id));
const c2 = await prisma.ownership.findFirst({ where: { ownerId: u }, orderBy: { id: "asc" } });
const orderedRows = await prisma.lease.findMany({ where: { unitId: u }, orderBy: { id: "asc" } });
const d2 = orderedRows[0];
const e2 = await prisma.user.findUnique({ where: { id: u }, select: { ownerships: { where: { isDeleted: false }, orderBy: { id: "asc" } } } });
const orderedListSelect = { where: { isDeleted: false }, select: { id: true }, orderBy: { id: "asc" } } as const;
function orderedUserSelect() { return { id: true, staffAssignments: orderedListSelect }; }
`;
  // a2 and orderedRows/e2's inner findMany-free selects are TOTAL; each must add nothing.
  const withPos = sweep([...apiFiles, { file: P, text: positive }], webFiles);
  const withNeg = sweep([...apiFiles, { file: P, text: negative }], webFiles);
  // D1 rises by one in the positive: `plantedRows` is a top-level unordered findMany (`a` is ordered).
  const shapes = ["A", "B", "C1", "C2", "D1", "D2"];
  plant = Object.fromEntries(shapes.map((k) => [k, { base: S[k].length, planted: withPos[k].length, negative: withNeg[k].length }]));
  // D2 is planted twice - once under `select`, once as a same-file const in a `return {...}` - so it
  // must rise by two; every other shape by one.
  const expected = { D2: 2 };
  for (const k of shapes) plant[k].ok = plant[k].planted === plant[k].base + (expected[k] ?? 1) && plant[k].negative === plant[k].base;
}

const counts = Object.fromEntries(Object.entries(S).map(([k, v]) => [k, v.length]));
const verdict = required.every((r) => r.ok) && (!plant || Object.values(plant).every((p) => p.ok)) ? "PASS" : "FAIL";
const report = {
  ticket: 58,
  ref, dirty, at: AT, ticket58FixInTree: fixIn,
  filesScanned: { api: apiFiles.length, web: webFiles.length },
  listRelationFields: listRelations.size,
  counts,
  c1ByFilter: { "unique-key": S.C1.filter((s) => s.filter === "unique-key").length, "may-match-many": S.C1.filter((s) => s.filter === "may-match-many").length },
  c3Unguarded: S.C3.filter((s) => !s.guardedSingle).length,
  required,
  plant,
  verdict,
  perFile: Object.fromEntries(Object.entries(S).map(([k, v]) => [k, perFile(v)])),
  sites: S,
};
if (json) process.stdout.write(JSON.stringify(report, null, 2) + "\n");
else {
  console.log(`ref ${ref}${dirty ? " (DIRTY)" : ""}; files api ${apiFiles.length}, web ${webFiles.length}; counts ${JSON.stringify(counts)}`);
  for (const r of required) console.log(`  ${r.ok ? "ok   " : "WRONG"} ${r.found ? "found " : "absent"} ${r.shape} ${r.file}:${r.line ?? "*"} - ${r.why}${r.fixedBy ? ` (fixedBy ${r.fixedBy}: expect ${r.expectFound ? "found" : "absent"})` : ""}`);
  if (plant) for (const [k, p] of Object.entries(plant)) console.log(`  plant ${k}: base ${p.base} planted ${p.planted} negative ${p.negative} ${p.ok ? "ok" : "WRONG"}`);
  console.log(`VERDICT ${verdict}`);
}
process.exit(verdict === "PASS" ? 0 : 1);
