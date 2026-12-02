#!/usr/bin/env node
/*
 * M2 ticket 59 - THE SWEEP: every inline `isSet` site in apps/api/src that utils/mongo-filters.ts
 * cannot see. On PostgreSQL `isSet` does not exist, so each such site answers 500 there.
 *
 * Three independent search shapes, each run over every .ts file under src/ except *.test.ts and the
 * helper itself (utils/mongo-filters.ts, which is where the Mongo arm is allowed to live). Comments are
 * blanked first (comment ranges from TypeScript's parsed tree, newlines kept, so line numbers hold):
 *
 *   S1 "literal"  - the text `isSet` followed by optional whitespace and `:`, per line.
 *   S2 "object"   - the object form `{ <key>: { isSet: <anything> } }`, whitespace and newlines allowed
 *                   anywhere, keys bare, quoted or computed (`[to]`). Reported at the line of `isSet`.
 *   S3 "ast"      - TypeScript AST: every property assignment whose NAME resolves to "isSet"
 *                   (identifier, 'isSet', "isSet", ["isSet"], [`isSet`]). Catches spellings S1/S2 miss.
 *
 * And one reference search, which counts no site of its own:
 *   R  "spread"   - every const / function bound to an initializer holding an isSet property, and
 *                   every place it is SPREAD (`...NAME`, `...NAME()`) or passed on, so a helper-
 *                   bypassing constant shared across files is seen at its use sites too.
 *
 * A SITE is one source line holding an `isSet` property (S3's set is the reference). The verdict is
 * the exit code: 0 = the three searches agree on the same set of sites; 1 = they disagree (each
 * search's own extra / missing sites are printed); 2 = could not run. --expect=N additionally fails
 * (exit 1) unless exactly N sites are found - used by the N+1 plant.
 *
 * Usage: node scripts/m2/sweep-inline-isset.mjs [--out=<json>] [--expect=<n>]
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "..", "..");
const SRC = path.join(API, "src");
let ts;
try {
  ts = require("typescript");
} catch (e) {
  console.error(`cannot load typescript: ${e.message}`);
  process.exit(2);
}

const flag = (n) => {
  const a = process.argv.find((x) => x.startsWith(`--${n}=`));
  return a ? a.slice(n.length + 3) : null;
};
const OUT = flag("out");
const EXPECT = flag("expect");

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [p] : [];
  });
const rel = (f) => path.relative(SRC, f).split(path.sep).join("/");
const EXCLUDED = new Set(["utils/mongo-filters.ts"]);

/**
 * Comments replaced by spaces (newlines kept), so strings are never touched. The comment ranges come
 * from the PARSED tree (leading/trailing trivia of every node and of the end-of-file token): a bare
 * scanner has no parser context, reads a regex literal such as /^[0-9a-f]{64}$/ as division, and then
 * mis-tokenizes what follows - it once left a `{ f: { isSet: false } }` inside a // comment as code.
 */
function blankComments(text, file = "x.ts") {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const ranges = new Map();
  const take = (rs) => {
    for (const r of rs || []) ranges.set(r.pos, r.end);
  };
  const visit = (n) => {
    take(ts.getLeadingCommentRanges(text, n.pos));
    take(ts.getTrailingCommentRanges(text, n.end));
    n.getChildren(sf).forEach(visit);
  };
  visit(sf);
  take(ts.getLeadingCommentRanges(text, sf.endOfFileToken.pos));
  const out = text.split("");
  for (const [pos, end] of ranges) for (let i = pos; i < end; i++) if (out[i] !== "\n" && out[i] !== "\r") out[i] = " ";
  return out.join("");
}
const lineOf = (text, idx) => text.slice(0, idx).split("\n").length;

const S1 = new Map();
const S2 = new Map();
const S3 = new Map();
const R = [];
const add = (m, key, extra) => m.set(key, extra);
const files = walk(SRC).filter((f) => !EXCLUDED.has(rel(f)));

for (const file of files) {
  const r = rel(file);
  const raw = fs.readFileSync(file, "utf8");
  const code = blankComments(raw, file);
  const lines = code.split("\n");
  // S1
  lines.forEach((l, i) => {
    if (/isSet\s*:/.test(l)) add(S1, `${r}:${i + 1}`, raw.split("\n")[i].trim());
  });
  // S2
  const OBJ = /(?:[A-Za-z_$][\w$]*|"[^"\n]*"|'[^'\n]*'|\[[^\]\n]*\])\s*:\s*\{\s*(?:isSet|"isSet"|'isSet')\s*:/g;
  for (const m of code.matchAll(OBJ)) {
    const at = m.index + m[0].search(/isSet/);
    add(S2, `${r}:${lineOf(code, at)}`, null);
  }
  // S3 + R
  const sf = ts.createSourceFile(file, raw, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const nameText = (n) => {
    if (ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text;
    if (ts.isComputedPropertyName(n)) {
      const e = n.expression;
      if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
    }
    return null;
  };
  const holders = new Set();
  const visit = (n, binding) => {
    let b = binding;
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) b = n.name.text;
    if (ts.isFunctionDeclaration(n) && n.name) b = n.name.text;
    if ((ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n)) && nameText(n.name) === "isSet") {
      const line = sf.getLineAndCharacterOfPosition(n.name.getStart(sf)).line + 1;
      add(S3, `${r}:${line}`, b || null);
      if (b) holders.add(b);
    }
    ts.forEachChild(n, (c) => visit(c, b));
  };
  visit(sf, null);
  for (const h of holders) {
    const USE = new RegExp(`(\\.\\.\\.\\s*${h}\\b(?:\\s*\\(\\))?)|(\\b${h}\\s*\\()|([(,\\[]\\s*${h}\\s*[),\\]])|(:\\s*${h}\\s*[,}])`, "g");
    for (const m of code.matchAll(USE)) R.push({ binding: h, definedIn: r, use: `${r}:${lineOf(code, m.index)}`, text: m[0].trim() });
  }
}
// R across files: an exported holder used elsewhere.
const exported = R.length ? [...new Set(R.map((x) => `${x.definedIn}|${x.binding}`))] : [];
for (const key of exported) {
  const [definedIn, binding] = key.split("|");
  if (!new RegExp(`export\\s+(const|function)\\s+${binding}\\b`).test(fs.readFileSync(path.join(SRC, definedIn), "utf8"))) continue;
  for (const file of files) {
    const r = rel(file);
    if (r === definedIn) continue;
    const code = blankComments(fs.readFileSync(file, "utf8"), file);
    if (!new RegExp(`\\b${binding}\\b`).test(code)) continue;
    for (const m of code.matchAll(new RegExp(`\\b${binding}\\b`, "g"))) R.push({ binding, definedIn, use: `${r}:${lineOf(code, m.index)}`, text: "imported" });
  }
}

const keys = (m) => [...m.keys()].sort();
const diff = (a, b) => a.filter((x) => !b.includes(x));
const s1 = keys(S1);
const s2 = keys(S2);
const s3 = keys(S3);
const perFile = {};
for (const k of s3) {
  const f = k.slice(0, k.lastIndexOf(":"));
  perFile[f] = (perFile[f] || 0) + 1;
}
let ref = null;
try {
  ref = execSync("git rev-parse HEAD", { cwd: API }).toString().trim();
} catch {
  /* not a git checkout */
}
const dirty = (() => {
  try {
    return execSync("git status --porcelain -- src", { cwd: API }).toString().trim().split("\n").filter(Boolean);
  } catch {
    return null;
  }
})();
const agree = diff(s1, s3).length === 0 && diff(s3, s1).length === 0 && diff(s2, s3).length === 0 && diff(s3, s2).length === 0;
const expectOk = EXPECT === null || Number(EXPECT) === s3.length;
const report = {
  note: "COMPUTED by scripts/m2/sweep-inline-isset.mjs over apps/api/src (*.test.ts and utils/mongo-filters.ts excluded, comments blanked).",
  ref,
  srcChangesAgainstRef: dirty,
  filesScanned: files.length,
  searches: {
    S1_literal: { sites: s1.length, files: new Set(s1.map((k) => k.slice(0, k.lastIndexOf(":")))).size, notInAst: diff(s1, s3), astNotFound: diff(s3, s1) },
    S2_object: { sites: s2.length, files: new Set(s2.map((k) => k.slice(0, k.lastIndexOf(":")))).size, notInAst: diff(s2, s3), astNotFound: diff(s3, s2) },
    S3_ast: { sites: s3.length, files: Object.keys(perFile).length },
  },
  sites: s3.map((k) => ({ site: k, binding: S3.get(k), line: S1.get(k) || null })),
  perFile,
  references: R,
  agree,
  expect: EXPECT === null ? null : Number(EXPECT),
  verdict: agree && expectOk ? "AGREE" : "DISAGREE",
};
if (OUT) fs.writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
console.log(`ref ${ref}  files ${files.length}  S1 ${s1.length}  S2 ${s2.length}  S3 ${s3.length}  agree=${agree}${EXPECT === null ? "" : ` expect=${EXPECT}`}`);
for (const s of report.sites) console.log(`  ${s.site}  ${s.line ?? ""}`);
for (const [n, v] of Object.entries(report.searches)) {
  if (v.notInAst?.length || v.astNotFound?.length) console.log(`  ${n}: extra ${JSON.stringify(v.notInAst)} missing ${JSON.stringify(v.astNotFound)}`);
}
process.exit(agree && expectOk ? 0 : 1);
