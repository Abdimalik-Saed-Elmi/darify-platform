#!/usr/bin/env node
// THE PROVER FOR scripts/check-ruled-writes-of-record.mjs (#168 item 1).
//
// THE CLAIM, in one sentence, because every plant has to be on the side of it:
//
//   "Every owner-ruled `writes` entry is exactly what the committed run of record it names measured,
//    that run is consistent and was served by code in this history, and the real judge says PASS."
//
// So each plant writes something that sentence says cannot stand, into a COPY of the tree, and the
// real gate - the same script CI runs, spawned as a child process with --root=<copy> - must go red
// naming the check that refused it:
//   an entry whose head no longer differs (its ruled scenario answered identically in the run)
//   an entry's checksum altered, and a run's checksum altered
//   an entry with no run behind it
//   the run of record named but absent, and not named at all
//   a report whose trees disagree with the serving trees its own identity.txt recorded
//   a run served by a head that is not in the judged head's history
//   a judged head that is not in the checked commit's history
//   a committed judge report that is not a PASS
//   an index (judge-runs.txt) that does not name the routes judged
//   a judge that cannot run: missing, a syntax error, one whose exit code and report disagree
//   (exit 1 over a PASS report; exit 0 over a FAIL report),
//   and one that exits 0 having judged nothing
// and a gate that cannot look (no differences file) must exit 2, never 0.
//
// The copy holds only what the gate and the judge read: the differences file, the judge's two files
// and apps/api/tsconfig.json, and from the run of record its index, trees, committed report and each
// route run's report, money-checksum.json and identity.txt. ts-node is the real apps/api install;
// nothing is linked into the copy. An UNPLANTED copy is run first as the control, and must agree
// with the gate run on the real tree, so that "the copy reddens" can only be the plant and not the
// location. Every plant is asserted to have landed (its file's bytes moved, or it is gone).
//
// Nothing is planted in the real tree, and that is measured: every real file the copy is built from,
// the gate and this prover are hashed with sha256 before and after, and a byte that moved fails.
//
// The verdict of every case is read from the gate's exit code AND its JSON report, never from its
// prose, and the two are required to agree (report.exit_code === the process's status).
//
//   node scripts/prove-ruled-writes-of-record.mjs
//
// Exit 0 = the real tree and the control copy are green and agree, every plant went red for its
//          own named reason, the cannot-look case said 2, and no real byte moved.
// Exit 1 = one of those did not hold.  Exit 2 = the prover could not run.
// The JSON report goes to stdout, the human case list to stderr.
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const NAME = "prove-ruled-writes-of-record";
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
// RULED_WRITES_GATE names another copy of the gate to prove (a mutant, when the prover itself is
// being tested); by default it is the real one. The report records which gate was proved.
const REAL_GATE = resolve(HERE, "check-ruled-writes-of-record.mjs");
const GATE = resolve(process.env.RULED_WRITES_GATE ?? REAL_GATE);
const SELF = fileURLToPath(import.meta.url);
const PARALLEL = 4;

function die(why) {
  process.stdout.write(JSON.stringify({ prover: NAME, pass: false, ran: false, exit_code: 2, why }) + "\n");
  process.stderr.write(`${NAME}: PROVER CANNOT RUN - ${why}\n`);
  process.exit(2);
}
// In CI the prover proves the real gate and nothing else. Otherwise a RULED_WRITES_GATE left in
// the runner's environment would have the CI step prove some other file, while a check deleted
// from the real gate went unnoticed (#184 re-review, finding 1).
if ((process.env.CI || process.env.GITHUB_ACTIONS) && GATE !== REAL_GATE)
  die(`RULED_WRITES_GATE points at ${GATE}, not the real gate ${REAL_GATE}; refused in CI`);
const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const fileSha = (f) => (existsSync(f) ? sha(readFileSync(f)) : "(absent)");
const readJson = (f) => JSON.parse(readFileSync(f, "utf8"));
const writeJson = (f, v) => writeFileSync(f, JSON.stringify(v, null, 2) + "\n");

// ---- what the copy is built from: exactly what the gate and the judge read -----------------------
const DIFF_REL = "scripts/owner-ruled-differences.json";
const JUDGE_REL = "apps/api/scripts/p2/write-comparator/ruled-writes.ts";
const PURE_REL = "apps/api/scripts/p2/write-comparator/ruled-writes-judge.ts";
const TSCONFIG_REL = "apps/api/tsconfig.json";
for (const f of [GATE, DIFF_REL, JUDGE_REL, PURE_REL, TSCONFIG_REL].map((p) => resolve(ROOT, p))) if (!existsSync(f)) die(`missing ${f}`);
const RUN_REL = readJson(resolve(ROOT, DIFF_REL)).writesRunOfRecord;
if (typeof RUN_REL !== "string") die(`${DIFF_REL} names no writesRunOfRecord`);
const inputs = [DIFF_REL, JUDGE_REL, PURE_REL, TSCONFIG_REL, `${RUN_REL}/judge-runs.txt`, `${RUN_REL}/judge-trees.txt`, `${RUN_REL}/ruled-writes.json`];
const runsDir = resolve(ROOT, RUN_REL, "judge-runs");
if (!existsSync(runsDir)) die(`${RUN_REL}/judge-runs does not exist`);
const SLUGS = readdirSync(runsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
for (const slug of SLUGS)
  for (const kind of ["preserved", "ruled"])
    for (const n of [1, 2])
      for (const f of [`report-run${n}.json`, "money-checksum.json", "identity.txt"]) {
        const rel = `${RUN_REL}/judge-runs/${slug}/${kind}/run${n}/${f}`;
        if (existsSync(resolve(ROOT, rel))) inputs.push(rel);
      }
const realFiles = [...inputs.map((p) => resolve(ROOT, p)), GATE, SELF];
const hashReal = () => Object.fromEntries(realFiles.map((f) => [f, fileSha(f)]));
const before = hashReal();

const TMP = mkdtempSync(join(tmpdir(), "prove-ruled-writes-"));
function makeCopy(name) {
  const dir = join(TMP, name);
  for (const rel of inputs) {
    const to = join(dir, ...rel.split("/"));
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(resolve(ROOT, rel), to);
  }
  return dir;
}

// ---- facts the plants are aimed with, read from the real run of record ---------------------------
const differences = readJson(resolve(ROOT, DIFF_REL));
const routeOf = {}; // slug -> route
for (const slug of SLUGS) routeOf[slug] = readJson(resolve(ROOT, RUN_REL, "judge-runs", slug, "ruled", "run1", "report-run1.json")).route;
const slugOf = Object.fromEntries(Object.entries(routeOf).map(([s, r]) => [r, s]));
const ENTRY = differences.writes.find((w) => slugOf[w.route]);
if (!ENTRY) die("no writes entry names a route of the run of record");
const ENTRY_SLUG = slugOf[ENTRY.route];
const JUDGED_HEAD = readFileSync(resolve(ROOT, RUN_REL, "judge-trees.txt"), "utf8").match(/^head ([0-9a-f]{40})/m)?.[1];
if (!JUDGED_HEAD) die("judge-trees.txt names no head");
const realTrees = readJson(resolve(ROOT, RUN_REL, "judge-runs", ENTRY_SLUG, "ruled", "run1", "report-run1.json")).trees;
// A real commit that is NOT in the judged head's history: the entry's own Express pin.
const OFF_HISTORY = realTrees.mongo.sha;
let offIsAncestor = true;
try {
  execFileSync("git", ["-C", ROOT, "merge-base", "--is-ancestor", OFF_HISTORY, JUDGED_HEAD], { stdio: "ignore" });
} catch {
  offIsAncestor = false;
}
if (offIsAncestor) die(`the pin ${OFF_HISTORY} is in the judged head's history; the off-history plants would aim at nothing`);
// A real commit no p3-pin/* tag points at: the judged head itself. And another tagged pin than the
// entry's own, for the two-pins plant.
const UNTAGGED = JUDGED_HEAD;
const tagged = execFileSync("git", ["-C", ROOT, "for-each-ref", "--format=%(objectname) %(*objectname)", "refs/tags/p3-pin/"], { encoding: "utf8" })
  .split("\n").filter(Boolean).map((l) => l.split(" ").filter(Boolean).at(-1));
if (tagged.includes(UNTAGGED)) die(`the judged head ${UNTAGGED} carries a p3-pin tag; the untagged-pin plant would aim at nothing`);
const OTHER_PIN = tagged.find((t) => t !== realTrees.mongo.sha);
if (!OTHER_PIN) die("no second p3-pin tag to aim the two-pins plant with");
const runFile = (dir, slug, kind, n, f) => join(dir, ...RUN_REL.split("/"), "judge-runs", slug, kind, `run${n}`, f);

// ---- the cases ---------------------------------------------------------------------------------
// plant(dir) edits the copy and returns the files it moved; want = exit, the named check, and a
// predicate on the gate's report that names the planted thing, not merely any failure.
const hasCheck = (rep, check) => rep.failures?.some((f) => f.check === check);
const judgeList = (rep, list) => (rep.judge?.runs ?? []).flatMap((r) => r[list] ?? []);
const named = (list, field) => (rep) => judgeList(rep, list).some((x) => x.route === ENTRY.route && x.scenario === ENTRY.scenario && (!field || x.field === field));
const mentions = (check, text) => (rep) => rep.failures?.some((f) => f.check === check && f.why.includes(text));
const editJson = (f, fn) => {
  const v = readJson(f);
  fn(v);
  writeJson(f, v);
  return f;
};
// Re-point one route run's pin arm, in its report AND its identity.txt, so the two still agree.
function setPin(d, slug, kind, n, to) {
  const rep = editJson(runFile(d, slug, kind, n, `report-run${n}.json`), (r) => (r.trees.mongo.sha = to));
  const idf = runFile(d, slug, kind, n, "identity.txt");
  writeFileSync(idf, readFileSync(idf, "utf8").replaceAll(realTrees.mongo.sha, to));
  return [rep, idf];
}
const flip = (hex) => (hex[0] === "0" ? "1" : "0") + hex.slice(1);

const CASES = [
  {
    name: "an entry whose head no longer differs: its ruled scenario answered identically, both runs",
    plant: (d) =>
      [1, 2].map((n) =>
        editJson(runFile(d, ENTRY_SLUG, "ruled", n, `report-run${n}.json`), (r) => {
          const s = r.scenarios.find((x) => x.name === ENTRY.scenario);
          s.verdict = "PASS";
          s.differences = [];
          for (const q of s.requests) q.status.postgres = q.status.mongo;
        }),
      ),
    want: { exit: 1, check: "judge", also: named("stale") },
  },
  {
    name: "an entry's headChecksum altered in the differences file",
    plant: (d) => [editJson(join(d, DIFF_REL), (v) => (v.writes.find((w) => w.route === ENTRY.route && w.scenario === ENTRY.scenario).headChecksum = flip(ENTRY.headChecksum)))],
    want: { exit: 1, check: "judge", also: named("changed", "headChecksum") },
  },
  {
    name: "a run's head-arm checksum altered (run 2's money-checksum.json)",
    plant: (d) => [editJson(runFile(d, ENTRY_SLUG, "ruled", 2, "money-checksum.json"), (c) => (c.postgres = flip(c.postgres)))],
    want: { exit: 1, check: "judge", also: (rep) => judgeList(rep, "changed").some((x) => x.route === ENTRY.route && x.field === "headChecksum") },
  },
  {
    name: "an entry with no run behind it",
    plant: (d) => [editJson(join(d, DIFF_REL), (v) => v.writes.push({ ...ENTRY, scenario: `${ENTRY.scenario} (planted, never run)` }))],
    want: { exit: 1, check: "judge", also: (rep) => judgeList(rep, "stale").some((x) => x.scenario.endsWith("(planted, never run)")) },
  },
  {
    name: "the entries point at a run of record that does not exist",
    plant: (d) => [editJson(join(d, DIFF_REL), (v) => (v.writesRunOfRecord = `${RUN_REL}-planted-absent`))],
    want: { exit: 1, check: "run-of-record-exists", also: mentions("run-of-record-exists", "-planted-absent") },
  },
  {
    name: "the entries name no run of record at all",
    plant: (d) => [editJson(join(d, DIFF_REL), (v) => delete v.writesRunOfRecord)],
    want: { exit: 1, check: "run-of-record-named" },
  },
  {
    name: "a report whose trees disagree with the serving trees its identity.txt recorded",
    plant: (d) => [editJson(runFile(d, ENTRY_SLUG, "ruled", 1, "report-run1.json"), (r) => (r.trees.postgres.sha = JUDGED_HEAD))],
    want: { exit: 1, check: "trees", also: mentions("trees", `${ENTRY_SLUG}/ruled/run1: the report says`) },
  },
  {
    name: "a route served by a head that is not in the judged head's history (report and identity agree)",
    plant: (d) =>
      ["preserved", "ruled"].flatMap((k) =>
        [1, 2].flatMap((n) => {
          const rep = editJson(runFile(d, ENTRY_SLUG, k, n, `report-run${n}.json`), (r) => (r.trees.postgres.sha = OFF_HISTORY));
          const idf = runFile(d, ENTRY_SLUG, k, n, "identity.txt");
          const was = readFileSync(idf, "utf8");
          writeFileSync(idf, was.replaceAll(realTrees.postgres.sha, OFF_HISTORY));
          return [rep, idf];
        }),
      ),
    want: { exit: 1, check: "trees", also: mentions("trees", `head ${OFF_HISTORY} (${ENTRY_SLUG}) is not in the history of the judged head`) },
  },
  {
    name: "a pin no p3-pin/* tag points at (a real commit, report and identity agreeing, all four runs)",
    plant: (d) => ["preserved", "ruled"].flatMap((k) => [1, 2].flatMap((n) => setPin(d, ENTRY_SLUG, k, n, UNTAGGED))),
    want: { exit: 1, check: "trees", also: mentions("trees", `pin ${UNTAGGED} (${ENTRY_SLUG}) has no p3-pin/* tag`) },
  },
  {
    name: "one route's runs served by two pins (preserved run 2 alone re-pointed to another tagged pin)",
    plant: (d) => setPin(d, ENTRY_SLUG, "preserved", 2, OTHER_PIN),
    want: { exit: 1, check: "trees", also: mentions("trees", `${ENTRY_SLUG}: its four runs were served by different trees`) },
  },
  {
    name: "a report whose trees say dirty (identity.txt still clean)",
    plant: (d) => [editJson(runFile(d, ENTRY_SLUG, "ruled", 1, "report-run1.json"), (r) => (r.trees.postgres.dirty = true))],
    want: { exit: 1, check: "trees", also: mentions("trees", `${ENTRY_SLUG}/ruled/run1: the report's trees are not two clean commits`) },
  },
  {
    name: "a route judged twice (its directory duplicated under a new slug): the judge PASSes ruling more than every entry",
    plant: (d) => {
      const runs = join(d, ...RUN_REL.split("/"), "judge-runs");
      cpSync(join(runs, ENTRY_SLUG), join(runs, `${ENTRY_SLUG}-planted-twice`), { recursive: true });
      const idx = join(d, ...RUN_REL.split("/"), "judge-runs.txt");
      writeFileSync(idx, readFileSync(idx, "utf8").trimEnd() + `\n${ENTRY_SLUG}-planted-twice\n`);
      return [join(runs, `${ENTRY_SLUG}-planted-twice`, "ruled", "run1", "report-run1.json"), idx];
    },
    want: {
      exit: 1,
      check: "judge",
      also: (rep) => rep.judge?.exit === 0 && rep.judge?.verdict === "PASS" && mentions("judge", "owner-ruled count is not the entry count")(rep),
    },
  },
  {
    name: "a committed judgement the judge no longer reproduces (committed identical count off by one, still a PASS)",
    plant: (d) => [editJson(join(d, ...RUN_REL.split("/"), "ruled-writes.json"), (r) => (r.runs[0].judgement.identical -= 1))],
    want: { exit: 1, check: "reproduced", also: (rep) => rep.failures.length === 1 },
  },
  {
    name: "a judged head that is not in the checked commit's history",
    plant: (d) => {
      const f = join(d, ...RUN_REL.split("/"), "judge-trees.txt");
      writeFileSync(f, readFileSync(f, "utf8").replace(`head ${JUDGED_HEAD}`, `head ${OFF_HISTORY}`));
      return [f];
    },
    want: { exit: 1, check: "trees", also: mentions("trees", `the judged head ${OFF_HISTORY} is not in the history`) },
  },
  {
    name: "a committed judge report that is not a PASS",
    plant: (d) => [editJson(join(d, ...RUN_REL.split("/"), "ruled-writes.json"), (r) => ((r.verdict = "FAIL"), (r.exitCode = 1)))],
    want: { exit: 1, check: "committed-verdict" },
  },
  {
    name: "an index that does not name every route judged",
    plant: (d) => {
      const f = join(d, ...RUN_REL.split("/"), "judge-runs.txt");
      writeFileSync(f, readFileSync(f, "utf8").split(/\r?\n/).filter((l) => l.trim() !== ENTRY_SLUG).join("\n"));
      return [f];
    },
    want: { exit: 1, check: "index" },
  },
  {
    name: "the judge cannot run: it is missing",
    plant: (d) => {
      const f = join(d, ...JUDGE_REL.split("/"));
      rmSync(f);
      return [f];
    },
    want: { exit: 1, check: "judge" },
  },
  {
    name: "the judge cannot run: a syntax error",
    plant: (d) => {
      const f = join(d, ...JUDGE_REL.split("/"));
      writeFileSync(f, readFileSync(f, "utf8").replace('import fs from "fs";', 'import fs from "fs"; const = ;'));
      return [f];
    },
    want: { exit: 1, check: "judge", also: (rep) => rep.judge?.exit !== 0 },
  },
  {
    name: "the judge's exit code disagrees with its PASS report (exits 1)",
    plant: (d) => {
      const f = join(d, ...JUDGE_REL.split("/"));
      const src = readFileSync(f, "utf8");
      const anchor = "process.exit(WRITE ? 3 : pass ? 0 : 1);";
      if (src.split(anchor).length !== 2) return [];
      writeFileSync(f, src.replace(anchor, "process.exit(1);"));
      return [f];
    },
    want: { exit: 1, check: "judge", also: (rep) => rep.judge?.exit === 1 && rep.judge?.verdict === "PASS" },
  },
  {
    name: "the judge's report says FAIL while it exits 0 (nothing else wrong)",
    plant: (d) => {
      const f = join(d, ...JUDGE_REL.split("/"));
      const src = readFileSync(f, "utf8");
      const anchor = ': pass ? "PASS" : "FAIL",';
      if (src.split(anchor).length !== 2) return [];
      writeFileSync(f, src.replace(anchor, ': "FAIL",'));
      return [f];
    },
    want: { exit: 1, check: "judge", also: (rep) => rep.judge?.exit === 0 && rep.judge?.verdict === "FAIL" },
  },
  {
    name: "the judge exits 0 having judged nothing (no report)",
    plant: (d) => {
      const f = join(d, ...JUDGE_REL.split("/"));
      writeFileSync(f, "process.exit(0);\n");
      return [f];
    },
    want: { exit: 1, check: "judge", also: (rep) => rep.judge?.exit === 0 },
  },
];

function runGate(root, extra = []) {
  return new Promise((res) => {
    execFile(process.execPath, [GATE, `--root=${root}`, `--git=${ROOT}`, ...extra], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 300_000 }, (err, stdout, stderr) => {
      const status = err ? (typeof err.code === "number" ? err.code : null) : 0;
      let rep = null;
      try {
        rep = JSON.parse(stdout);
      } catch {
        rep = null; // no JSON on stdout: the case fails on `agree`
      }
      res({ status, rep, stderr });
    });
  });
}
async function pool(items, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k], k);
    }
  }));
  return out;
}

const results = [];
const record = (name, ok, detail) => {
  results.push({ case: name, ok, ...detail });
  process.stderr.write(`${ok ? "ok  " : "BAD "} ${name}${ok ? "" : ` - ${JSON.stringify(detail)}`}\n`);
};
const agree = (g) => g.rep && g.rep.exit_code === g.status;

// The real tree and the control copy first, together.
const controlDir = makeCopy("control");
const [real, control] = await Promise.all([runGate(ROOT), runGate(controlDir)]);
const pick = (rep) => rep && JSON.stringify({ entries: rep.entries, routes: rep.routes, run: rep.run_of_record, judged: rep.judged_head, heads: rep.heads, pins: rep.pins, judge: rep.judge?.runs });
record("the real tree is green", real.status === 0 && agree(real) && real.rep.pass === true, { status: real.status, failures: real.rep?.failures });
record("the unplanted copy is green and agrees with the real tree", control.status === 0 && agree(control) && pick(control.rep) === pick(real.rep), { status: control.status, failures: control.rep?.failures });

const outcomes = await pool(CASES, async (c, k) => {
  const dir = makeCopy(`case-${k}`);
  const snap = {};
  // Snapshot every candidate file's bytes before the plant, then require each planted file to move.
  for (const rel of [...inputs]) snap[join(dir, ...rel.split("/"))] = fileSha(join(dir, ...rel.split("/")));
  const files = c.plant(dir);
  const landed = files.length > 0 && files.every((f) => fileSha(f) !== (snap[f] ?? "(not in the copy)"));
  const g = await runGate(dir);
  return { c, g, landed };
});
for (const { c, g, landed } of outcomes) {
  const ok =
    landed &&
    g.status === c.want.exit &&
    agree(g) &&
    hasCheck(g.rep, c.want.check) &&
    (!c.want.also || c.want.also(g.rep));
  record(`red: ${c.name}`, ok, ok ? { status: g.status, check: c.want.check } : { landed, status: g.status, want: c.want.exit, reportExit: g.rep?.exit_code, checks: g.rep?.failures?.map((f) => f.check), failures: g.rep?.failures, judge: g.rep?.judge && { exit: g.rep.judge.exit, verdict: g.rep.judge.verdict, stderr: g.rep.judge.stderr_tail } });
}

// A gate that cannot look says 2.
const empty = join(TMP, "empty");
mkdirSync(empty, { recursive: true });
const blind = await runGate(empty);
record("cannot look: a tree with no differences file exits 2, never 0", blind.status === 2 && agree(blind) && blind.rep.pass === false, { status: blind.status });

rmSync(TMP, { recursive: true, force: true });
const after = hashReal();
const movedReal = realFiles.filter((f) => before[f] !== after[f]);
record("no byte of the real tree moved (sha256 before and after)", movedReal.length === 0, { moved: movedReal });

const pass = results.every((r) => r.ok);
process.stdout.write(
  JSON.stringify({ prover: NAME, pass, ran: true, exit_code: pass ? 0 : 1, gate: GATE, entry_planted: { route: ENTRY.route, scenario: ENTRY.scenario }, real_files_hashed: realFiles.length, cases: results }, null, 2) + "\n",
);
process.stderr.write(`${NAME}: ${pass ? "PASS" : "FAIL"} - ${results.filter((r) => r.ok).length}/${results.length} cases\n`);
process.exit(pass ? 0 : 1);
