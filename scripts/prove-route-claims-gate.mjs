#!/usr/bin/env node
/*
 * PROVE J'S GATE BOTH WAYS, against real git refs rather than mocked input, because the gate's
 * whole question is "is this in the commit" and a mock cannot answer that.
 *
 * Each case builds a throwaway commit on a detached temp branch, runs the gate against it, and
 * asserts the exit code AND the report's own verdict field - which must agree, because a gate whose
 * two channels disagree has no verdict.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }).trim();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "provej-"));
const GATE = path.resolve("scripts/check-route-claims-have-reports.mjs");

/*
 * THE PROVER CARRIES ITS OWN GIT IDENTITY (ticket 67's review round). A CI runner has none, and
 * `commit-tree` refuses an empty ident - so the first CI run of this prover crashed BEFORE any
 * case ran, a red that proved nothing about the gate. These are throwaway dangling test objects,
 * never referenced by a branch, so a synthetic tool identity is correct here.
 */
const IDENT = {
  GIT_AUTHOR_NAME: "prove-route-claims-gate", GIT_AUTHOR_EMAIL: "prover@localhost",
  GIT_COMMITTER_NAME: "prove-route-claims-gate", GIT_COMMITTER_EMAIL: "prover@localhost",
};

function refWith(files) {
  // A commit containing exactly `files`, built with a temp index so the working tree is untouched.
  const idx = path.join(TMP, `idx-${Math.random().toString(36).slice(2)}`);
  const env = { ...process.env, ...IDENT, GIT_INDEX_FILE: idx };
  const run = (...a) => execFileSync("git", a, { encoding: "utf8", env, maxBuffer: 32 * 1024 * 1024 }).trim();
  for (const [p, content] of Object.entries(files)) {
    const hash = execFileSync("git", ["hash-object", "-w", "--stdin"], { input: content, encoding: "utf8" }).trim();
    run("update-index", "--add", "--cacheinfo", `100644,${hash},${p}`);
  }
  const tree = run("write-tree");
  return execFileSync("git", ["commit-tree", tree, "-m", "prove-j case"], { encoding: "utf8", env: { ...process.env, ...IDENT } }).trim();
}

function runGate(ref, cwd = process.cwd()) {
  const out = path.join(TMP, `r-${Math.random().toString(36).slice(2)}.json`);
  let code = 0;
  try { execFileSync("node", [GATE, "--ref", ref, "--json", out], { encoding: "utf8", stdio: "pipe", cwd }); }
  catch (e) { code = e.status ?? 99; }
  const rep = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : null;
  return { code, verdict: rep?.verdict ?? "NO REPORT", why: rep?.why };
}

const REPORT = JSON.stringify({ verdict: "pass", routes: 23 });
const cases = [
  {
    name: "a claim whose named report IS in the commit -> pass",
    files: { "docs/findings/x.md": "# lane\n\n23 read routes compared, 0 unreached.\nReport: apps/api/scripts/m2/out/comparator-report.json\n", "apps/api/scripts/m2/out/comparator-report.json": REPORT },
    want: { code: 0, verdict: "pass" },
  },
  {
    name: "a claim naming a report that is NOT in the commit -> fail",
    files: { "docs/findings/x.md": "# lane\n\n23 read routes compared, 0 unreached.\nReport: apps/api/scripts/m2/out/comparator-report.json\n" },
    want: { code: 1, verdict: "fail" },
  },
  {
    name: "a claim naming no report at all -> fail",
    files: { "docs/findings/x.md": "# lane\n\n144 read routes compared, 32 reviewer-free.\n" },
    want: { code: 1, verdict: "fail" },
  },
  {
    name: "a claim the document itself WITHDRAWS by name -> pass",
    files: { "docs/findings/x.md": "# lane\n\n144 read routes compared.\n\nNOT A CLAIM: the reports are not in git, so this number cannot be recomputed.\n" },
    want: { code: 0, verdict: "pass" },
  },
  {
    name: "a count under the threshold is a sentence, not a coverage claim -> pass",
    files: { "docs/findings/x.md": "# lane\n\n6 routes compared on the smoke lane.\n" },
    want: { code: 0, verdict: "pass" },
  },
  {
    name: "a commit with no documents at all -> CANNOT RUN (2), never a pass",
    files: { "apps/api/README.txt": "nothing to scan\n" },
    want: { code: 2, verdict: "could_not_run" },
  },
  /*
   * TICKET 67's CASES. The four below pin the doc-relative resolution: revert `resolveCited` to
   * root-only (or re-demand the dir/ prefix) and at least one of them goes red.
   */
  {
    name: "ticket 67: a BARE filename citation, report beside the doc -> pass",
    files: { "docs/findings/lane-a/README.md": "# lane-a\n\n23 read routes compared.\nReport: comparator-report-run1.json\n", "docs/findings/lane-a/comparator-report-run1.json": REPORT },
    want: { code: 0, verdict: "pass" },
  },
  {
    name: "ticket 67: a doc-relative subdir citation (plant/...) beside the doc -> pass",
    files: { "docs/findings/lane-a/README.md": "# lane-a\n\n23 read routes compared.\nPlant: plant/x-comparator-report.json\n", "docs/findings/lane-a/plant/x-comparator-report.json": REPORT },
    want: { code: 0, verdict: "pass" },
  },
  {
    name: "ticket 67: a bare filename existing only in ANOTHER lane's directory -> fail",
    files: { "docs/findings/lane-a/README.md": "# lane-a\n\n23 read routes compared.\nReport: comparator-report-run1.json\n", "docs/findings/lane-b/comparator-report-run1.json": REPORT },
    want: { code: 1, verdict: "fail" },
  },
  {
    name: "ticket 67: a planted ref judged from a SUBDIRECTORY cwd -> fail, not a shrunken pass",
    files: { "docs/findings/lane-a/README.md": "# lane-a\n\n23 read routes compared.\nReport: comparator-report-run1.json\n" },
    cwd: path.resolve("docs"),
    want: { code: 1, verdict: "fail" },
  },
];

let pass = 0;
for (const c of cases) {
  const ref = refWith(c.files);
  const got = runGate(ref, c.cwd);
  const ok = got.code === c.want.code && got.verdict === c.want.verdict;
  console.log(`${ok ? "PASS" : "FAIL"}  ${c.name}`);
  if (!ok) console.log(`        wanted exit ${c.want.code}/${c.want.verdict}, got exit ${got.code}/${got.verdict}  ${got.why ?? ""}`);
  if (ok) pass += 1;
}
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${pass} of ${cases.length} cases pass`);
process.exit(pass === cases.length ? 0 : 1);
