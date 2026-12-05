/*
 * TICKET 83, measured before it is built: how many evidence citations in the findings docs fail to
 * resolve, and WHY.
 *
 * Read-only. It scans BROKEN-81-CAUSES.md and every docs/docs/findings/**\/README.md for backtick-quoted
 * tokens that look like a repository file path, and tries to resolve each one. Its verdict is its exit
 * code: 0 = every citation resolves, 1 = some do not (the census then lists them), 2 = cannot answer.
 *
 * THE TRAP THIS EXISTS TO RECORD. The first version of this measurement tried only the citing doc's own
 * folder and the repository root, and reported 566 of 1186 citations "unresolved". That figure was the
 * resolver, not the docs: these findings cite source files relative to apps/api/src
 * (`utils/mongo-filters.ts`), which is a sound and consistent convention. A citation gate built on that
 * first resolver would have been so noisy that it would either be ignored or loosened until it caught
 * nothing. The resolution roots below are the ones the docs actually use.
 */
import { readFileSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import { join, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..", "..");
const FINDINGS = join(REPO, "docs", "docs", "findings");
const ROOTS = ["", "apps/api", "apps/api/src", "apps/api/scripts", "apps/api/prisma", "apps/api/scripts/m2", "scripts"];
const EXT = /[.](json|txt|md|mjs|ts|js|sh|sql|log|csv|prisma|yml|yaml|ejson)$/;
const LINE = /:[0-9]+(-[0-9]+)?$/;
const out = process.argv.find((a) => a.startsWith("--out="))?.slice(6);

const isPath = (t) => {
  if (t.includes("://") || /^[$<-]/.test(t) || t.startsWith("http")) return false;
  if (/[*{}<>|?()=,]/.test(t)) return false;
  return EXT.test(t.replace(LINE, ""));
};
/*
 * withFileTypes, never statSync per entry. The findings tree holds tens of thousands of committed
 * evidence files; the first version stat-ed every one of them and took over five minutes on Windows.
 * A gate that slow in CI is a gate people learn to skip.
 */
const walk = (d, acc = []) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    if (e.isDirectory()) walk(join(d, e.name), acc);
    else if (e.name === "README.md") acc.push(join(d, e.name));
  }
  return acc;
};

let docs;
try { docs = [join(FINDINGS, "BROKEN-81-CAUSES.md"), ...walk(FINDINGS)]; }
catch (e) { console.error("CANNOT ANSWER: " + String(e.message).split("\n")[0]); process.exit(2); }

const rel = (p) => relative(REPO, p).split(sep).join("/");
let total = 0;
const unresolved = [];
for (const doc of docs) {
  const text = readFileSync(doc, "utf8");
  for (const m of text.matchAll(/`([^`\s]+)`/g)) {
    if (!isPath(m[1])) continue;
    const p = m[1].replace(LINE, "");
    total += 1;
    const cands = [join(dirname(doc), p), ...ROOTS.map((r) => join(REPO, r, p))];
    if (cands.some((c) => existsSync(c))) continue;
    unresolved.push({ doc: rel(doc), cited: p, kind: p.includes("/") ? "carries-a-folder" : "bare-filename" });
  }
}
const withFolder = unresolved.filter((u) => u.kind === "carries-a-folder");
const report = {
  verdict: unresolved.length ? "UNRESOLVED CITATIONS EXIST" : "EVERY CITATION RESOLVES",
  docsScanned: docs.length,
  pathShapedCitations: total,
  resolutionRoots: ["<the citing doc's own folder>", ...ROOTS.map((r) => r || "<repo root>")],
  unresolved: unresolved.length,
  bareFilenames: unresolved.length - withFolder.length,
  carryingAFolder: withFolder.length,
  carryingAFolderList: withFolder,
};
if (out) writeFileSync(out, JSON.stringify(report, null, 1) + "\n");
console.log(`${report.verdict}: ${total} citations in ${docs.length} docs; ${unresolved.length} unresolved ` +
  `(${report.bareFilenames} bare filenames, ${withFolder.length} carrying a folder)`);
process.exit(unresolved.length ? 1 : 0);
