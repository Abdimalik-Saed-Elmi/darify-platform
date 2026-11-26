#!/usr/bin/env node
/*
 * THE PLANT FOR THE WIRING, AND IT IS A PLANT ON THE CHANNEL, NOT ON THE CONTENT.
 *
 * `check-run-evidence.mjs --prove` puts 16 synthetic fact-sets through `judge()` and gets 16 of 16.
 * That proves the JUDGEMENT. It proves nothing at all about whether `run-comparator-core-manager.sh`
 * actually calls it, passes it the right lane, hands it the comparator's real exit code, or exits
 * with its answer. A runner told one word looks exactly like a runner told everything.
 *
 * So this runs THE REAL `run-comparator-core-manager.sh`, unmodified, and reads the exit code it
 * really produces. Two substitutions make that possible without a database:
 *
 *   1. `npx` IS STUBBED. A script named `npx` is put first on PATH. It parses the real `--report=`
 *      argument the runner builds, writes a canned comparator report there, and exits with a code
 *      this harness chooses. Everything else in the runner - the winpath conversion, the lane name,
 *      the argument passing, the `--record` detection, the gate invocation, the exit - is the real
 *      thing. THE STUB STANDS IN FOR THE COMPARISON, NOT FOR ANY PART OF THE WIRING.
 *
 *   2. IT RUNS IN A REAL GIT WORKTREE whose HEAD this harness controls, made with
 *      `git worktree add --no-checkout` plus a cone sparse-checkout of `apps/api/scripts/m2` -
 *      a few files, because free disk on this box is 5.1 GB. HEAD IN THE REAL WORKTREE NEVER MOVES
 *      and no branch of it is touched; that is asserted by SHA before and after, not from a
 *      timestamp. The negative control needs a ref where the lane's report IS committed, and this
 *      is how it gets one honestly instead of by adding an override knob to the runner.
 *
 * EVERY ARM'S ASSERTION READS TWO THINGS: the exit code `bash` really returned, AND `outcome` and
 * `exitCode` by field name out of the `run-evidence.json` the runner wrote. An arm whose JSON
 * report is MISSING fails - that is the 01:18 lesson, where an arm grepped a camelCase field name
 * out of a gate's rendered human output and passed for the wrong reason.
 *
 *   node scripts/m2/plant-run-evidence-wiring.mjs [--out f.json] [--keep]
 *
 * Exit: 0 every arm as wanted - 1 an arm was not - 2 it could not run the plant at all.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "..", "..");
const REPO = path.resolve(API, "..", "..");
const LANE = "m2-core-manager";

const argv = process.argv.slice(2);
const argOf = (n) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : null;
};
const KEEP = argv.includes("--keep");

/*
 * `cannot()` TEARS THE PLANT WORKTREE DOWN BEFORE IT EXITS, and it did not on its first run. A
 * `git add` that the cone sparse-checkout refused reached `cannot()`, which called `process.exit`
 * from inside the `try` - and `process.exit` does not run a `finally`. The worktree and its branch
 * were left behind on a box with 5.1 GB free. A harness that leaks on its failure path is the same
 * fault as a run that leaves no report: the mess is only visible if you go and look.
 */
let teardown = () => {};
function cannot(msg) {
  console.error(`PLANT-CANNOT-ANSWER (2): ${msg}`);
  try {
    teardown();
  } catch (e) {
    console.error(`  and the teardown failed too: ${e.message}`);
  }
  process.exit(2);
}
function git(cwd, args) {
  const r = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) cannot(`git ${args.join(" ")} in ${cwd}: ${(r.stderr || r.stdout || "").trim()}`);
  return r.stdout;
}
const sha256 = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

// =================================================================================================
// The canned comparator report. A well-formed PASS with real comparisons, so that when an arm goes
// red it is red for the reason the arm is about and not because the report was malformed.
// =================================================================================================

const cannedReport = (requests) => ({
  lane: LANE,
  verdict: "PASS",
  takenAt: "2026-11-26T02:30:00.000Z",
  routeTable: { readRoutes: Array.from({ length: 12 }, (_, i) => `GET /plant/route/${i}`) },
  perRequest: Array.from({ length: requests }, (_, i) => ({
    key: `GET /plant/route/${i % 12} | principal${i}`,
    identical: true,
    status: { left: 200, right: 200 },
  })),
  differences: [],
});

// =================================================================================================
// Set-up: a sparse git worktree whose HEAD this harness owns.
// =================================================================================================

const realHeadBefore = git(REPO, ["rev-parse", "HEAD"]).trim();
const realBranchBefore = git(REPO, ["rev-parse", "--abbrev-ref", "HEAD"]).trim();
const runnerSrc = path.join(HERE, "run-comparator-core-manager.sh");
const checkSrc = path.join(HERE, "check-run-evidence.mjs");
const gateSrc = path.join(HERE, "check-lane-report-committed.mjs");
const hashesBefore = { runner: sha256(runnerSrc), check: sha256(checkSrc), gate: sha256(gateSrc) };

const stamp = `${process.pid}-${Date.now()}`;
const WT = path.join(os.tmpdir(), `m2-plant-wiring-${stamp}`);
const BRANCH = `m2-plant-wiring-${stamp}`;
const STUBDIR = path.join(os.tmpdir(), `m2-plant-stub-${stamp}`);

/*
 * Teardown uses spawnSync DIRECTLY and never `git()`. `git()` calls `cannot()` on failure and
 * `cannot()` now calls teardown, so a failing teardown through `git()` would recurse into itself.
 */
function cleanup() {
  teardown = () => {};
  if (KEEP) return;
  spawnSync("git", ["-C", REPO, "worktree", "remove", "--force", WT], { encoding: "utf8" });
  spawnSync("git", ["-C", REPO, "worktree", "prune"], { encoding: "utf8" });
  spawnSync("git", ["-C", REPO, "branch", "-D", BRANCH], { encoding: "utf8" });
  try {
    fs.rmSync(STUBDIR, { recursive: true, force: true });
  } catch {
    /* the assertions below report what was left, rather than this being swallowed into a pass */
  }
}

teardown = cleanup;
git(REPO, ["worktree", "add", "--no-checkout", "-b", BRANCH, WT, "HEAD"]);
try {
  git(WT, ["sparse-checkout", "init", "--cone"]);
  git(WT, ["sparse-checkout", "set", "apps/api/scripts/m2"]);
  git(WT, ["checkout"]);
} catch (e) {
  cleanup();
  throw e;
}

const WT_HERE = path.join(WT, "apps", "api", "scripts", "m2");
const WT_RUNNER = path.join(WT_HERE, "run-comparator-core-manager.sh");
if (!fs.existsSync(WT_RUNNER)) {
  cleanup();
  cannot(`the sparse worktree does not hold ${WT_RUNNER}`);
}
/*
 * The worktree is cut from HEAD, so it holds the COMMITTED runner. The runner and the check being
 * planted are uncommitted work in progress, so they are copied in - and asserted byte-identical
 * afterwards, by hash, so what ran is provably the file under review and not the committed one.
 */
for (const f of ["run-comparator-core-manager.sh", "check-run-evidence.mjs", "check-lane-report-committed.mjs"]) {
  fs.copyFileSync(path.join(HERE, f), path.join(WT_HERE, f));
}
const wtHashes = {
  runner: sha256(path.join(WT_HERE, "run-comparator-core-manager.sh")),
  check: sha256(path.join(WT_HERE, "check-run-evidence.mjs")),
  gate: sha256(path.join(WT_HERE, "check-lane-report-committed.mjs")),
};

// The npx stub, first on PATH. It stands in for the comparison and for nothing else.
fs.mkdirSync(STUBDIR, { recursive: true });
fs.writeFileSync(
  path.join(STUBDIR, "npx"),
  `#!/usr/bin/env bash
# The stub that stands in for the comparator. It reads the REAL --report= the runner built.
set -u
REPORT=""
for a in "$@"; do case "$a" in --report=*) REPORT="\${a#--report=}" ;; esac; done
printf 'STUB npx: report=%s write=%s exit=%s\\n' "$REPORT" "\${STUB_WRITE_REPORT:-}" "\${STUB_EXIT:-0}"
if [ -n "$REPORT" ] && [ "\${STUB_WRITE_REPORT:-1}" = "1" ]; then
  printf '%s' "\$STUB_REPORT_JSON" > "$REPORT"
fi
exit "\${STUB_EXIT:-0}"
`,
  { mode: 0o755 },
);

// =================================================================================================
// The arms.
// =================================================================================================

/** Commit a PASS report for the lane into the plant worktree's HEAD. */
function commitReportForLane(requests) {
  const rel = "docs/docs/findings/plant-wiring/comparator-report.json";
  const abs = path.join(WT, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, `${JSON.stringify(cannedReport(requests), null, 2)}\n`);
  // `--sparse` is required: the cone sparse-checkout is `apps/api/scripts/m2`, and without it git
  // refuses to index a path outside the cone rather than adding it.
  git(WT, ["add", "--sparse", "-f", rel]);
  git(WT, ["-c", "user.name=plant", "-c", "user.email=plant@local", "commit", "-q", "-m", "plant: a committed report for the lane"]);
  return git(WT, ["rev-parse", "HEAD"]).trim();
}

function runArm(arm) {
  const out = path.join(WT, ".plantout", arm.key);
  fs.mkdirSync(out, { recursive: true });
  const env = {
    ...process.env,
    PATH: `${STUBDIR}${path.delimiter}${process.env.PATH}`,
    STUB_EXIT: String(arm.stubExit),
    STUB_WRITE_REPORT: arm.writeReport === false ? "0" : "1",
    STUB_REPORT_JSON: JSON.stringify(arm.report ?? cannedReport(12)),
  };
  const args = ["run-comparator-core-manager.sh", out];
  if (arm.record) args.push("--record");
  const r = spawnSync("bash", args, { cwd: WT_HERE, env, encoding: "utf8", maxBuffer: 1 << 28 });

  const evPath = path.join(out, "run-evidence.json");
  let ev = null;
  let evWhy = null;
  if (!fs.existsSync(evPath)) {
    evWhy = `${evPath} was not written`;
  } else {
    try {
      ev = JSON.parse(fs.readFileSync(evPath, "utf8"));
    } catch (e) {
      evWhy = `${evPath} does not parse (${e.message})`;
    }
  }

  // An arm with no JSON report FAILS. Never judged from the rendered output.
  const checks = [];
  checks.push({ what: "the runner's real exit code", want: arm.wantExit, got: r.status, ok: r.status === arm.wantExit });
  checks.push({ what: "run-evidence.json exists and parses", want: true, got: ev !== null, ok: ev !== null, why: evWhy });
  if (ev) {
    checks.push({ what: "outcome, by field name", want: arm.wantOutcome, got: ev.outcome, ok: ev.outcome === arm.wantOutcome });
    checks.push({ what: "exitCode, by field name", want: arm.wantExit, got: ev.exitCode, ok: ev.exitCode === arm.wantExit });
    checks.push({ what: "the lane it judged", want: LANE, got: ev.lane, ok: ev.lane === LANE });
    checks.push({
      what: "the comparator's exit code reached it unchanged",
      want: arm.stubExit,
      got: ev.comparatorExit,
      ok: ev.comparatorExit === arm.stubExit,
    });
    checks.push({ what: "recording flag reached it", want: Boolean(arm.record), got: ev.recording, ok: ev.recording === Boolean(arm.record) });
    if (arm.wantEvidenceInGit !== undefined) {
      checks.push({ what: "evidenceInGit", want: arm.wantEvidenceInGit, got: ev.evidenceInGit, ok: ev.evidenceInGit === arm.wantEvidenceInGit });
    }
    if (arm.wantRequests !== undefined) {
      checks.push({
        what: "the report it read, by request count",
        want: arm.wantRequests,
        got: ev.runReport?.requests ?? null,
        ok: (ev.runReport?.requests ?? null) === arm.wantRequests,
      });
    }
  }
  const ok = checks.every((c) => c.ok);
  console.log(`${ok ? "as wanted" : "NOT AS WANTED"}  ${arm.key}: ${arm.name}`);
  for (const c of checks.filter((c) => !c.ok)) {
    console.log(`    FAILED  ${c.what}: want ${JSON.stringify(c.want)} got ${JSON.stringify(c.got)}${c.why ? ` (${c.why})` : ""}`);
  }
  return { key: arm.key, name: arm.name, asWanted: ok, checks, runnerExit: r.status, outcome: ev?.outcome ?? null, stderrTail: (r.stderr || "").split("\n").slice(-6).join("\n") };
}

const ARMS = [
  {
    key: "A-the-fault",
    name: "THE FAULT: the comparator passes, the report is written to disk exactly the way the four lost ones were, and NOTHING has committed it - the runner must exit 3",
    stubExit: 0,
    wantExit: 3,
    wantOutcome: "pass-but-evidence-not-in-git",
    wantEvidenceInGit: false,
    wantRequests: 12,
  },
  {
    key: "B-fail-passes-through",
    name: "a comparator FAIL is passed through as 1 and is NOT turned into an evidence complaint",
    stubExit: 1,
    wantExit: 1,
    wantOutcome: "comparator-failed",
  },
  {
    key: "C-cannot-answer-passes-through",
    name: "a comparator that could not answer stays 2 and is never read as a pass",
    stubExit: 2,
    writeReport: false,
    wantExit: 2,
    wantOutcome: "comparator-cannot-answer",
  },
  {
    key: "D-record-is-not-a-verdict",
    name: "--record reaches the check as a flag through the real argument passing, and owes no evidence",
    stubExit: 2,
    record: true,
    writeReport: false,
    wantExit: 2,
    wantOutcome: "not-a-verdict",
  },
  {
    key: "E-pass-with-no-report",
    name: "the comparator exits 0 and writes NO report: a pass with nothing to commit is refused, not passed",
    stubExit: 0,
    writeReport: false,
    wantExit: 3,
    wantOutcome: "pass-but-the-report-is-not-evidence",
  },
  {
    key: "F-report-that-compared-nothing",
    name: "the comparator exits 0 and writes a report with an EMPTY perRequest - refused",
    stubExit: 0,
    report: cannedReport(0),
    wantExit: 3,
    wantOutcome: "pass-but-the-report-is-not-evidence",
  },
];

const results = [];
let headAfterCommit = null;
try {
  for (const arm of ARMS) results.push(runArm(arm));

  // ---- THE NEGATIVE CONTROL, and it needs a ref that really holds the report --------------------
  headAfterCommit = commitReportForLane(174);
  results.push(
    runArm({
      key: "G-negative-control",
      name: "THE NEGATIVE CONTROL: the same passing run, with a PASS report for this lane COMMITTED in the tree the gate reads - exit 0",
      stubExit: 0,
      wantExit: 0,
      wantOutcome: "pass-and-backed",
      wantEvidenceInGit: true,
      wantRequests: 12,
    }),
  );
  results.push(
    runArm({
      key: "H-committed-report-does-not-rescue-a-fail",
      name: "with the report committed, a comparator FAIL is STILL a 1 - committed evidence never turns a red run green",
      stubExit: 1,
      wantExit: 1,
      wantOutcome: "comparator-failed",
    }),
  );
} finally {
  cleanup();
}

// =================================================================================================
// The verdict, and the assertions about what this plant itself touched.
// =================================================================================================

const hashesAfter = { runner: sha256(runnerSrc), check: sha256(checkSrc), gate: sha256(gateSrc) };
const realHeadAfter = git(REPO, ["rev-parse", "HEAD"]).trim();
const realBranchAfter = git(REPO, ["rev-parse", "--abbrev-ref", "HEAD"]).trim();

const invariants = [
  { what: "the real worktree's HEAD did not move", want: realHeadBefore, got: realHeadAfter, ok: realHeadBefore === realHeadAfter },
  { what: "the real worktree's branch did not change", want: realBranchBefore, got: realBranchAfter, ok: realBranchBefore === realBranchAfter },
  { what: "run-comparator-core-manager.sh is unaltered", want: hashesBefore.runner, got: hashesAfter.runner, ok: hashesBefore.runner === hashesAfter.runner },
  { what: "check-run-evidence.mjs is unaltered", want: hashesBefore.check, got: hashesAfter.check, ok: hashesBefore.check === hashesAfter.check },
  { what: "check-lane-report-committed.mjs is unaltered", want: hashesBefore.gate, got: hashesAfter.gate, ok: hashesBefore.gate === hashesAfter.gate },
  { what: "what ran was the runner under review, by hash", want: hashesBefore.runner, got: wtHashes.runner, ok: hashesBefore.runner === wtHashes.runner },
  { what: "what ran was the check under review, by hash", want: hashesBefore.check, got: wtHashes.check, ok: hashesBefore.check === wtHashes.check },
  /*
   * The plant cleans up after itself, ASSERTED rather than assumed - its first run leaked a
   * worktree and a branch through `cannot()`, on a box with 5.1 GB free.
   */
  ...(KEEP
    ? []
    : [
        {
          what: "the plant worktree was removed",
          want: "absent",
          got: git(REPO, ["worktree", "list"]).includes(WT) ? "still listed" : "absent",
          ok: !git(REPO, ["worktree", "list"]).includes(WT),
        },
        {
          what: "the plant branch was deleted",
          want: "absent",
          got: git(REPO, ["branch", "--list", BRANCH]).trim() === "" ? "absent" : "still there",
          ok: git(REPO, ["branch", "--list", BRANCH]).trim() === "",
        },
      ]),
];
for (const i of invariants) {
  if (!i.ok) console.log(`    INVARIANT FAILED  ${i.what}: want ${i.want} got ${i.got}`);
}

const asWanted = results.filter((r) => r.asWanted).length;
const allOk = asWanted === results.length && invariants.every((i) => i.ok);
console.log(`\n${asWanted} of ${results.length} arms as wanted; ${invariants.filter((i) => i.ok).length} of ${invariants.length} invariants held`);

const report = {
  plant: "m2-run-evidence-wiring",
  verdict: allOk ? "PASS" : "REFUTED",
  arms: results.length,
  asWanted,
  allAsWanted: asWanted === results.length,
  invariants,
  hashes: { before: hashesBefore, inTheTreeThatRan: wtHashes, after: hashesAfter },
  realWorktree: { headBefore: realHeadBefore, headAfter: realHeadAfter, branch: realBranchBefore },
  plantWorktree: { path: WT, branch: BRANCH, headWithCommittedReport: headAfterCommit, removed: !KEEP },
  results,
};
const outPath = argOf("out");
if (outPath) {
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`report: ${path.resolve(outPath)}`);
}
process.exit(allOk ? 0 : 1);
