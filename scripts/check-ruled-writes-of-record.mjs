#!/usr/bin/env node
// THE OWNER-RULED WRITE DIFFERENCES, JUDGED IN CI FROM THEIR COMMITTED RUN OF RECORD (#168 item 1).
//
// THE CLAIM, in one sentence:
//
//   "Every entry in scripts/owner-ruled-differences.json `writes` is exactly what the committed run
//    of record it names measured, that run is internally consistent and was served by code in this
//    history, and the real judge, run now, says PASS over it."
//
// Before this gate the judge (apps/api/scripts/p2/write-comparator/ruled-writes.ts over
// ruled-writes-judge.ts) ran only when a slice's as-run.sh was re-run by hand, so after a merge an
// entry that no longer matched its run, or an entry added with no run, failed nothing.
//
// WHAT IT READS - committed artifacts only; no mongod, no PostgreSQL, no Express pin server:
//   scripts/owner-ruled-differences.json            `writes` and `writesRunOfRecord` (a directory)
//   <run>/judge-runs/<slug>/{preserved,ruled}/run{1,2}/report-run{1,2}.json, money-checksum.json,
//                                                    identity.txt   - what the comparator reported
//   <run>/judge-runs.txt                             the route directories the judge was given
//   <run>/judge-trees.txt                            `head <sha>`: the commit whose differences file
//                                                    the committed judge judged
//   <run>/ruled-writes.json                          the committed judge's own report
//
// THE CHECKS, each failure named by its `check`:
//   run-of-record-named    `writesRunOfRecord` is a relative path under docs/docs/findings/
//   run-of-record-exists   the directory and the four things above exist
//   committed-verdict      <run>/ruled-writes.json says PASS, exit 0, over this file, every entry
//   index                  judge-runs.txt names exactly the route directories under judge-runs/
//   trees                  for every report: its `trees` are clean and equal the serving trees its
//                          own identity.txt recorded at boot; a route's four runs share one pin and
//                          one head; every head is an ancestor of (or is) the judged head; every
//                          pin is a commit in this repository that a p3-pin/* tag points at; the
//                          judged head is an ancestor of (or is) the commit being checked
//   judge                  the REAL judge, run now without --write, exits 0 and its report says
//                          PASS with exit 0, every entry owner-ruled in both runs
//   reproduced             the judge's judgement now equals the committed report's, run for run
//
// WHAT IT CANNOT PROVE.
//   - That the code at this commit still answers the way the run of record says. The heads that
//     served the run are this history's ancestors, not this commit; a later change to a ported
//     route is caught only by re-running the comparator (as-run.sh), never here.
//   - That the committed files are true. The trees checks test only that they agree with each
//     other and with git: the judged head in judge-trees.txt is self-declared (nothing proves the
//     judge ran there), identity.txt is written by the same as-run as the report, and no check ties
//     a pin's p3-pin/* tag to the route it served - any tagged pin satisfies any route.
//   - That the scenario files still say what was run. The ruled scenario files in the tree
//     (apps/api/scripts/p2/write-comparator/scenarios-*.json) are neither hashed nor tied to the
//     routes judged: an edited scenario file, or a new ruled file with no entries, stays green until
//     the comparator is re-run. Dropping a route together with its entries and the committed counts
//     also stays green; this check trusts the committed run of record.
//
// IT NEEDS MERGE COMMITS. Every head that served the run, and the judged head, must be an ancestor
// of the commit checked. A squash or rebase merge of a slice gives main new commits and leaves the
// slice's heads off main's history, and the gate turns main red until the slice is re-run from main.
//
// THE NEXT SLICE. A slice that adds or re-measures entries re-runs its as-run.sh (ruled-writes.ts
// --write, then JUDGE_ONLY=1) and repoints writesRunOfRecord at its own run of record in the same
// commit. as-run.sh's list of earlier runs of record to copy into judge-runs/ is HARD-CODED (P3-06's
// names P3-05, P3-04, P3-03 and P3-02): the next slice's copy must add the current run of record.
//
//   node scripts/check-ruled-writes-of-record.mjs [--root=<tree>] [--git=<repo>] [--json=<file>]
//     --root   the tree to judge (default: this repository). The prover hands it a copy.
//     --git    the repository whose history the commits are looked up in (default: --root).
//     --json   also write the JSON report to this file.
//
// Exit 0 = every check held. Exit 1 = one did not (each named). Exit 2 = the gate could not run.
// Never 0 otherwise. The verdict is the exit code and the JSON report on stdout, which carries the
// same exit_code; the human lines go to stderr.
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const NAME = "ruled-writes-of-record";
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const ROOT = resolve(arg("root") ?? REPO);
const GIT = resolve(arg("git") ?? ROOT);
const JSON_OUT = arg("json");
const JUDGE_TIMEOUT_MS = 180_000; // measured about 5 s; a hung judge must fail, not hold the job

const report = { gate: NAME, pass: false, ran: false, exit_code: 2, root: ROOT, failures: [] };
function finish(code) {
  report.exit_code = code;
  report.pass = code === 0;
  const text = JSON.stringify(report, null, 2) + "\n";
  if (JSON_OUT) writeFileSync(JSON_OUT, text);
  process.stdout.write(text);
  for (const f of report.failures) process.stderr.write(`${NAME}: FAIL [${f.check}] ${f.why}\n`);
  process.stderr.write(
    `${NAME}: ${code === 0 ? "PASS" : code === 1 ? "FAIL" : "CANNOT RUN"} - ${report.failures.length} failure(s)` +
      (report.judge ? `; judge exit ${report.judge.exit}, ${report.judge.verdict}` : "") +
      (report.why ? ` - ${report.why}` : "") +
      "\n",
  );
  process.exit(code);
}
function cannotRun(why) {
  report.why = why;
  finish(2);
}
const fail = (check, why, extra = {}) => report.failures.push({ check, why, ...extra });
function readJson(f) {
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch (e) {
    return { __unreadable: e.message };
  }
}
const git = (...a) => execFileSync("git", ["-C", GIT, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const gitOk = (...a) => spawnSync("git", ["-C", GIT, ...a], { stdio: "ignore" }).status === 0;

// ---- the toolchain the judge runs under: ts-node, exactly as as-run.sh runs it ------------------
const DIFFERENCES = join(ROOT, "scripts", "owner-ruled-differences.json");
const JUDGE = join(ROOT, "apps", "api", "scripts", "p2", "write-comparator", "ruled-writes.ts");
let TS_NODE;
try {
  // From the repository the commits are read in (--git), not from this script's own directory, so a
  // mutated copy of this gate can be run from anywhere against the real install.
  TS_NODE = createRequire(join(GIT, "apps", "api", "package.json")).resolve("ts-node/dist/bin.js");
} catch (e) {
  cannotRun(`ts-node is not installed for apps/api (pnpm install first): ${e.message}`);
}
if (!existsSync(DIFFERENCES)) cannotRun(`${DIFFERENCES} does not exist`);
let HEAD;
try {
  HEAD = git("rev-parse", "HEAD");
} catch (e) {
  cannotRun(`${GIT} is not a git repository with a HEAD: ${e.message}`);
}
report.ran = true;
report.checked_commit = HEAD;

const differences = readJson(DIFFERENCES);
if (differences.__unreadable) cannotRun(`${DIFFERENCES} is not JSON: ${differences.__unreadable}`);
if (!Array.isArray(differences.writes)) cannotRun(`${DIFFERENCES} has no writes list`);
const entries = differences.writes.length;
report.entries = entries;

// ---- run-of-record-named, run-of-record-exists ----------------------------------------------------
const named = differences.writesRunOfRecord;
report.run_of_record = named ?? null;
if (typeof named !== "string" || isAbsolute(named) || named.includes("..") || named.includes("\\") || !named.startsWith("docs/docs/findings/")) {
  fail("run-of-record-named", `writesRunOfRecord must be a relative path under docs/docs/findings/; found ${JSON.stringify(named ?? null)}`);
  finish(1);
}
const RUN = join(ROOT, ...named.split("/"));
const RUNS = join(RUN, "judge-runs");
const need = { "judge-runs/": RUNS, "judge-runs.txt": join(RUN, "judge-runs.txt"), "judge-trees.txt": join(RUN, "judge-trees.txt"), "ruled-writes.json": join(RUN, "ruled-writes.json") };
const missing = Object.entries(need).filter(([, p]) => !existsSync(p)).map(([k]) => k);
if (missing.length) {
  fail("run-of-record-exists", `the run of record ${named} has no ${missing.join(", ")}`);
  finish(1);
}

// ---- committed-verdict ----------------------------------------------------------------------------
const committed = readJson(need["ruled-writes.json"]);
if (committed.__unreadable) fail("committed-verdict", `${named}/ruled-writes.json is not JSON`);
else {
  const bad = [];
  if (committed.verdict !== "PASS") bad.push(`verdict ${JSON.stringify(committed.verdict)}`);
  if (committed.exitCode !== 0) bad.push(`exitCode ${JSON.stringify(committed.exitCode)}`);
  if (committed.differences !== "scripts/owner-ruled-differences.json") bad.push(`differences ${JSON.stringify(committed.differences)}`);
  if (committed.entries !== entries)
    bad.push(
      `entries ${JSON.stringify(committed.entries)}, the file holds ${entries} - re-measure (as-run.sh: ruled-writes.ts --write, then JUDGE_ONLY=1) and repoint writesRunOfRecord at the new run of record`,
    );
  const runs = Array.isArray(committed.runs) ? committed.runs : [];
  if (runs.length !== 2 || !runs.every((r) => r?.judgement?.verdict === "PASS" && r.judgement.ownerRuled === entries))
    bad.push(`its two runs do not each judge PASS with ${entries} owner-ruled`);
  if (bad.length) fail("committed-verdict", `${named}/ruled-writes.json is not a PASS over this file: ${bad.join("; ")}`);
}

// ---- index --------------------------------------------------------------------------------------
const slugs = readdirSync(RUNS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const indexed = readFileSync(need["judge-runs.txt"], "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).sort();
if (JSON.stringify(slugs) !== JSON.stringify(indexed))
  fail("index", `judge-runs.txt names [${indexed.join(", ")}] but judge-runs/ holds [${slugs.join(", ")}]`);
report.routes = slugs.length;

// ---- trees --------------------------------------------------------------------------------------
const treesTxt = Object.fromEntries(
  readFileSync(need["judge-trees.txt"], "utf8").split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((p) => p.length === 2),
);
const judgedHead = treesTxt.head;
report.judged_head = judgedHead ?? null;
const isSha = (s) => typeof s === "string" && /^[0-9a-f]{40}$/.test(s);
const commitExists = (s) => isSha(s) && gitOk("cat-file", "-e", `${s}^{commit}`);
const ancestorOrSelf = (a, b) => a === b || gitOk("merge-base", "--is-ancestor", a, b);
if (!commitExists(judgedHead)) fail("trees", `judge-trees.txt names no head commit in this repository (found ${JSON.stringify(judgedHead ?? null)})`);
else if (!ancestorOrSelf(judgedHead, HEAD)) fail("trees", `the judged head ${judgedHead} is not in the history of the checked commit ${HEAD}`);

let pinTags = new Map();
try {
  for (const line of git("for-each-ref", "--format=%(objectname) %(*objectname) %(refname)", "refs/tags/p3-pin/").split("\n").filter(Boolean)) {
    const [obj, peeled, ref] = line.split(" "); // a lightweight tag has no peeled object: "<obj>  <ref>"
    const target = peeled || obj;
    pinTags.set(target, [...(pinTags.get(target) ?? []), ref]);
  }
} catch (e) {
  cannotRun(`cannot list the p3-pin tags: ${e.message}`);
}
const heads = new Map(); // head sha -> routes
const pins = new Map();
for (const slug of slugs) {
  const seen = new Set();
  for (const kind of ["preserved", "ruled"]) {
    for (const n of [1, 2]) {
      const dir = join(RUNS, slug, kind, `run${n}`);
      const where = `${slug}/${kind}/run${n}`;
      const rep = readJson(join(dir, `report-run${n}.json`));
      if (rep.__unreadable) {
        fail("trees", `${where}/report-run${n}.json is missing or not JSON`);
        continue;
      }
      const t = rep.trees ?? {};
      if (!isSha(t.mongo?.sha) || !isSha(t.postgres?.sha) || t.mongo.dirty !== false || t.postgres.dirty !== false) {
        fail("trees", `${where}: the report's trees are not two clean commits: ${JSON.stringify(t)}`);
        continue;
      }
      // identity.txt: one line per arm, "<pid> <json>", written at boot by the serving process.
      let ids = [];
      if (existsSync(join(dir, "identity.txt"))) {
        ids = readFileSync(join(dir, "identity.txt"), "utf8").split(/\r?\n/).filter(Boolean).map((l) => {
          try {
            return JSON.parse(l.slice(l.indexOf("{")));
          } catch {
            return null;
          }
        });
      }
      const mg = ids.find((x) => x?.provider === "mongodb")?.servingTree;
      const pg = ids.find((x) => x?.provider === "postgresql")?.servingTree;
      if (!mg || !pg) fail("trees", `${where}: identity.txt does not record both arms' serving trees`);
      else if (mg.sha !== t.mongo.sha || pg.sha !== t.postgres.sha || mg.dirty !== false || pg.dirty !== false)
        fail("trees", `${where}: the report says pin ${t.mongo.sha} head ${t.postgres.sha}, but the arms booted from pin ${mg.sha}${mg.dirty ? " (dirty)" : ""} head ${pg.sha}${pg.dirty ? " (dirty)" : ""} (identity.txt)`);
      seen.add(`${t.mongo.sha} ${t.postgres.sha}`);
      heads.set(t.postgres.sha, [...new Set([...(heads.get(t.postgres.sha) ?? []), slug])]);
      pins.set(t.mongo.sha, [...new Set([...(pins.get(t.mongo.sha) ?? []), slug])]);
    }
  }
  if (seen.size > 1) fail("trees", `${slug}: its four runs were served by different trees: ${[...seen].join(" | ")}`);
}
for (const [h, routes] of heads) {
  if (!commitExists(h)) fail("trees", `head ${h} (${routes.join(", ")}) is not a commit in this repository`);
  else if (commitExists(judgedHead) && !ancestorOrSelf(h, judgedHead))
    fail("trees", `head ${h} (${routes.join(", ")}) is not in the history of the judged head ${judgedHead}`);
}
for (const [p, routes] of pins) {
  if (!commitExists(p)) fail("trees", `pin ${p} (${routes.join(", ")}) is not a commit in this repository`);
  else if (!pinTags.has(p)) fail("trees", `pin ${p} (${routes.join(", ")}) has no p3-pin/* tag pointing at it`);
}
report.heads = Object.fromEntries(heads);
report.pins = Object.fromEntries([...pins].map(([p, r]) => [p, { routes: r, tags: pinTags.get(p) ?? [] }]));

// ---- judge: the real one, no --write ------------------------------------------------------------
if (!existsSync(JUDGE)) {
  fail("judge", `the judge ${JUDGE} does not exist`);
  finish(1);
}
const tmp = mkdtempSync(join(tmpdir(), "ruled-writes-gate-"));
const judgeReport = join(tmp, "ruled-writes.json");
const r = spawnSync(process.execPath, [TS_NODE, "--transpile-only", JUDGE, `--runs=${RUNS}`, `--report=${judgeReport}`, `--differences=${DIFFERENCES}`], {
  cwd: join(ROOT, "apps", "api"),
  encoding: "utf8",
  timeout: JUDGE_TIMEOUT_MS,
  env: { ...process.env, TS_NODE_TRANSPILE_ONLY: "true" },
});
const fresh = existsSync(judgeReport) ? readJson(judgeReport) : { __unreadable: "the judge wrote no report" };
rmSync(tmp, { recursive: true, force: true });
report.judge = {
  exit: r.status,
  signal: r.signal ?? null,
  verdict: fresh.verdict ?? null,
  reported_exit: fresh.exitCode ?? null,
  runs: Array.isArray(fresh.runs) ? fresh.runs.map((x) => ({ run: x.run, ...summary(x.judgement) })) : null,
  stderr_tail: (r.stderr ?? "").split(/\r?\n/).filter(Boolean).slice(-6),
};
function summary(j) {
  if (!j) return {};
  return {
    verdict: j.verdict, identical: j.identical, ownerRuled: j.ownerRuled,
    unexplained: j.unexplained, stale: j.stale, changed: j.changed, noRuling: j.noRuling,
    identicalInRuledFile: j.identicalInRuledFile, duplicateEntries: j.duplicateEntries,
  };
}
if (r.error) fail("judge", `the judge could not be run: ${r.error.message}`);
else if (r.status !== 0 || fresh.__unreadable || fresh.verdict !== "PASS" || fresh.exitCode !== 0)
  fail("judge", `the judge said exit ${r.status}${r.signal ? ` (${r.signal})` : ""}, report ${fresh.__unreadable ? `unreadable: ${fresh.__unreadable}` : `${JSON.stringify(fresh.verdict)} exit ${JSON.stringify(fresh.exitCode)}`}; both must be PASS and 0`);
else if (fresh.entries !== entries || !fresh.runs?.every((x) => x.judgement?.ownerRuled === entries))
  fail(
    "judge",
    `the judge PASSed but its owner-ruled count is not the entry count: entries ${fresh.entries}, owner-ruled ${fresh.runs?.map((x) => x.judgement?.ownerRuled).join("/")} of ${entries}` +
      (fresh.entries !== entries ? " - re-measure and repoint writesRunOfRecord at the new run of record" : ""),
  );

// ---- reproduced ---------------------------------------------------------------------------------
if (!fresh.__unreadable && !committed.__unreadable && Array.isArray(fresh.runs) && Array.isArray(committed.runs)) {
  const strip = (runs) => JSON.stringify(runs.map((x) => ({ run: x.run, judgement: x.judgement })));
  if (strip(fresh.runs) !== strip(committed.runs))
    fail("reproduced", `the judge's judgement now differs from the committed ${named}/ruled-writes.json`);
}

finish(report.failures.length ? 1 : 0);
