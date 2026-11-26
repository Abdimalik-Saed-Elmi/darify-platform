#!/usr/bin/env node
/*
 * THE PLANT FOR check-lane-report-committed.mjs, and it goes ON THE SIDE OF THE CLAIM.
 *
 * The gate's claim is: "A LANE THAT PUBLISHES A COVERAGE CLAIM WITH NO COMMITTED REPORT BESIDE IT
 * IS REFUSED." So the plant is a lane that publishes a claim with no report, IN A REAL GIT TREE,
 * and the gate must go red. `--prove` already puts synthetic facts through `judge()`; this proves
 * the OTHER half - that the collector in front of `judge()` actually finds a planted claim in a
 * repository, and that the exit code moves.
 *
 * HOW THE TREE IS PLANTED WITHOUT TOUCHING ANYTHING. A temporary index (`GIT_INDEX_FILE`),
 * `git read-tree HEAD`, `git hash-object -w` for each planted blob, `git update-index --cacheinfo`,
 * `git write-tree`, `git commit-tree`. HEAD does not move, no branch moves, and NO FILE IN THE
 * WORKING TREE IS WRITTEN - which is checked at the end with `git hash-object` against
 * `git rev-parse HEAD:<path>`, because a timestamp proves nothing in either direction.
 *
 * THE ARMS. Every verdict is an exit code from the gate's own process, never grepped prose:
 *
 *   1. PLANT              a claim for a lane nobody has a report for          must exit 1
 *   2. NEGATIVE CONTROL   the same claim WITH its report committed            must exit 0
 *   3. PLANT              the report is a tracked file that is not a report    must exit 1
 *   4. PLANT              the report is committed but compared nothing         must exit 1
 *   5. THE ONE THAT MATTERS: the report is REAL AND CORRECT but UNTRACKED -
 *      written into the working tree exactly the way the four lost `.m2out/`
 *      reports were, and the planted commit does not hold it                   must exit 1
 *   6. --require-all over the real HEAD: an exemption with a reason is
 *      ignored, so the done-when cannot be met by writing prose                must exit 1
 *   7. RULING D: the DEFAULT path over the real HEAD honours nothing           must exit 1
 *      (before D this very run answered PASS, exit 0, with no report in git)
 *   8. RULING D: the exemption asked for BY NAME - green, number still shown   must exit 0
 *   9. RULING D: a lane named with no written reason behind it                 must exit 2
 *
 * Arm 5 is the whole reason this gate exists. The four lanes' reports were on disk when their
 * commits were written; they were never in git, and then they were gone. A gate that looked at the
 * filesystem would have been green on 25 November and useless by midnight.
 *
 *   node scripts/m2/plant-lane-report-gate.mjs [--out f.json]
 *
 * Exit: 0 every arm as wanted - 1 an arm did not move as the gate's claim says it must - 2 the
 * script could not answer. 2 is never a verdict.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: HERE, encoding: "utf8" }).trim();
const GATE = path.join(HERE, "check-lane-report-committed.mjs");
const GATE_REL = path.relative(REPO, GATE).split(path.sep).join("/");
const EXEMPTIONS_REL = "apps/api/scripts/m2/lane-report-exemptions.json";

function cannot(msg) {
  console.error(`CANNOT ANSWER (2): ${msg}`);
  process.exit(2);
}

function git(args, opts = {}) {
  try {
    return execFileSync("git", ["-C", REPO, ...args], { encoding: "utf8", maxBuffer: 1 << 28, ...opts });
  } catch (e) {
    cannot(`git ${args.slice(0, 3).join(" ")}: ${(e.stderr || e.message || "").toString().trim()}`);
  }
}

/** Build a commit that is HEAD plus/minus the given paths. Nothing in the repository moves. */
function plantCommit(files, message) {
  const idx = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "m2-plant-idx-")), "index");
  const env = { ...process.env, GIT_INDEX_FILE: idx };
  git(["read-tree", "HEAD"], { env });
  for (const [p, content] of Object.entries(files)) {
    if (content === null) {
      git(["update-index", "--force-remove", p], { env });
      continue;
    }
    const blob = git(["hash-object", "-w", "--stdin"], { env, input: content }).trim();
    git(["update-index", "--add", "--cacheinfo", `100644,${blob},${p}`], { env });
  }
  const tree = git(["write-tree"], { env }).trim();
  const commit = git(["commit-tree", tree, "-p", "HEAD", "-m", message], { env }).trim();
  return commit;
}

/*
 * Run the gate. THE VERDICT IS THE EXIT CODE, and every fact an arm asserts about the run comes
 * out of the gate's own JSON report - never out of its human output. `--out` is always passed, so
 * an arm that wanted to grep prose has nothing to grep: that is the standing rule applied to this
 * harness itself, and arm 7 was WRONG the first time this ran because it looked for a camelCase
 * field name in a rendered table. The instrument was changed, not the assertion.
 */
/**
 * `cwdRel` exists because the answer must not depend on which directory inside the repository the
 * gate is invoked from. `run-comparator-<lane>.sh` invokes it from `apps/api`, and until 26 Nov
 * 02:18 that produced ZERO claims, ZERO reports and `allClaimsBacked: true` - see the two arms at
 * the bottom of this list.
 */
function runGate(extra, cwdRel = ".") {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "m2-plant-out-")), "gate.json");
  const args = [GATE, ...extra, "--out", out];
  let code;
  let stdout = "";
  let stderr = "";
  try {
    stdout = execFileSync(process.execPath, args, { cwd: path.join(REPO, cwdRel), encoding: "utf8", maxBuffer: 1 << 26 });
    code = 0;
  } catch (e) {
    code = e.status ?? null;
    stdout = (e.stdout || "").toString();
    stderr = (e.stderr || "").toString();
  }
  let json = null;
  try {
    json = JSON.parse(fs.readFileSync(out, "utf8"));
  } catch {
    /* left null: an arm that needed the report will fail on its absence, which is the point */
  }
  return { code, stdout, stderr, json, reportPath: out };
}

// ---- the planted artifacts ----------------------------------------------------------------------

const PLANT_CLAIM_REL = "apps/api/scripts/m2/expected-differences-plantlane.json";
const PLANT_REPORT_REL = "docs/docs/findings/M2-plant/m2-plantlane-comparator-report.json";
const PLANT_CLAIM = `${JSON.stringify(
  {
    note: "PLANTED by scripts/m2/plant-lane-report-gate.mjs. Never committed to any branch: it exists only inside a temporary git index for the length of one arm.",
    differences: {},
    classes: {
      "GET /api/v1/plantlane/things /data/[]/legacyId": { reason: "planted", keyPattern: "planted", membersSha: "0", members: 1 },
      "GET /api/v1/plantlane/things/:id /data/legacyId": { reason: "planted", keyPattern: "planted", membersSha: "0", members: 1 },
    },
  },
  null,
  2,
)}\n`;
const goodReport = (requests, verdict = "PASS") =>
  `${JSON.stringify(
    {
      verdict,
      takenAt: "2026-11-26T01:30:00.000Z",
      lane: "m2-plantlane",
      routeTable: { readRoutes: ["/api/v1/plantlane/things", "/api/v1/plantlane/things/:id"] },
      perRequest: Array.from({ length: requests }, (_, i) => ({ route: "/api/v1/plantlane/things", name: `planted ${i}`, status: [200, 200], differences: 0 })),
    },
    null,
    2,
  )}\n`;
/** Not a report: it parses, it sits under the report name, and it says nothing. */
const NOT_A_REPORT = `${JSON.stringify({ note: "an empty placeholder under a report's name" }, null, 2)}\n`;

// ---- the arms -----------------------------------------------------------------------------------

const arms = [
  {
    name: "PLANT: a lane publishes a claim and git holds NO report - the gate must go RED",
    want: 1,
    wantKind: "claim-without-report",
    run: () => {
      const c = plantCommit({ [PLANT_CLAIM_REL]: PLANT_CLAIM }, "plant: a claim with no report");
      return runGate(["--ref", c]);
    },
  },
  {
    name: "NEGATIVE CONTROL: the same claim WITH its report committed - the gate must go GREEN",
    want: 0,
    /*
     * Exit 0 alone would not prove this arm: a run that found NO claim at all also exits 0. So the
     * JSON must show the planted lane present AND backed by the planted report with its 12
     * comparisons - the green has to be green FOR THE RIGHT REASON.
     */
    wantJson: (j) => {
      const row = j.lanes.find((l) => l.lane === "m2-plantlane");
      return Boolean(row) && row.backed === true && row.reports.length === 1 && row.reports[0].requests === 12 && row.reports[0].file === PLANT_REPORT_REL && j.problems.length === 0;
    },
    run: () => {
      const c = plantCommit({ [PLANT_CLAIM_REL]: PLANT_CLAIM, [PLANT_REPORT_REL]: goodReport(12) }, "control: a claim with its report");
      /*
       * `--honour-exemption m2-core-manager` IS LOAD-BEARING HERE, and it is ruling D's doing. The
       * planted commit sits on top of the real HEAD, which carries core-manager's claim with no
       * report. Strict by default, that one claim alone makes every run red - so without naming it
       * this arm would be asserting something about core-manager rather than about the plant. The
       * exemption narrows the run to the planted lane and nothing else.
       */
      return runGate(["--ref", c, "--honour-exemption", "m2-core-manager"]);
    },
  },
  {
    name: "PLANT: a tracked file under the report's name that is NOT a report - RED",
    want: 1,
    wantKind: "report-not-a-report",
    run: () => {
      const c = plantCommit({ [PLANT_CLAIM_REL]: PLANT_CLAIM, [PLANT_REPORT_REL]: NOT_A_REPORT }, "plant: an empty file under a report name");
      return runGate(["--ref", c]);
    },
  },
  {
    name: "PLANT: a committed report that compared NOTHING - RED",
    want: 1,
    wantKind: "report-with-no-comparisons",
    run: () => {
      const c = plantCommit({ [PLANT_CLAIM_REL]: PLANT_CLAIM, [PLANT_REPORT_REL]: goodReport(0) }, "plant: a report with no comparisons");
      return runGate(["--ref", c]);
    },
  },
  {
    name: "THE ONE THAT MATTERS: the report is real, correct, and UNTRACKED - the gate must still go RED",
    want: 1,
    wantKind: "claim-without-report",
    run: () => {
      // Written into the working tree exactly the way the four lost `.m2out/` reports were.
      const onDisk = path.join(REPO, PLANT_REPORT_REL);
      fs.mkdirSync(path.dirname(onDisk), { recursive: true });
      fs.writeFileSync(onDisk, goodReport(174));
      try {
        const c = plantCommit({ [PLANT_CLAIM_REL]: PLANT_CLAIM }, "plant: the report is on disk and not in git");
        const r = runGate(["--ref", c]);
        r.note = `a well-formed 174-request report existed at ${PLANT_REPORT_REL} on disk for the length of this arm, and git did not hold it`;
        return r;
      } finally {
        fs.rmSync(path.join(REPO, "docs/docs/findings/M2-plant"), { recursive: true, force: true });
      }
    },
  },
  {
    name: "--require-all over the REAL HEAD: an exemption with a reason is ignored - RED",
    want: 1,
    wantKind: "claim-without-report",
    wantJson: (j) => j.requireAll === true && j.inputs.exemptions === "NONE HONOURED (strict by default, ruling D)" && j.totals.claimsWithoutReportExempted === 0 && j.strictByDefault === true,
    run: () => runGate(["--require-all"]),
  },
  /*
   * RULING D, 26 November 2026, 07:00 - "strict by default; the exemption is asked for explicitly,
   * BY NAME, with a reason." These three arms are D, and the first of them is the one that would
   * have caught the defect: until D, `runGate([])` over this very ref answered PASS, exit 0, with
   * zero committed reports behind the claim. The control run is in
   * docs/findings/D-strict-by-default-0800/control-gate-BEFORE-D-no-flags.txt.
   */
  {
    name: "D: the DEFAULT path over the REAL HEAD honours nothing - RED, where it used to be green",
    want: 1,
    wantKind: "claim-without-report",
    wantJson: (j) => j.verdict === "FAIL" && j.strictByDefault === true && j.honouredByName.length === 0 && j.totals.claimsWithoutReportExempted === 0 && j.totals.claimsWithoutReportRefused === 1,
    run: () => runGate([]),
  },
  {
    name: "D: the exemption asked for BY NAME - GREEN, and the number is still printed",
    want: 0,
    wantJson: (j) => j.verdict === "PASS" && j.allClaimsBacked === false && j.totals.claimsWithoutReport === 1 && j.totals.claimsWithoutReportExempted === 1 && j.exempted.length === 1 && typeof j.exempted[0].reason === "string" && j.exempted[0].reason.length > 80 && j.honouredByName.join(",") === "m2-core-manager",
    run: () => runGate(["--honour-exemption", "m2-core-manager"]),
  },
  {
    /*
     * THE ONE ARM THAT ASSERTS AN ABSENCE, and it needs `wantCannotAnswer` because this harness's
     * own rule - "an arm whose report is missing FAILS; a background exit code is not a verdict on
     * its own" - is right and this arm would otherwise break it. Here the MISSING REPORT IS THE
     * CLAIM: a gate that could not answer must not publish a verdict, so the two facts checked are
     * exit 2 AND no report written, with the refusal naming the lane as a third.
     */
    name: "D: a lane named with NO written reason behind it CANNOT ANSWER (2), and 2 is never a pass",
    want: 2,
    wantCannotAnswer: (r) => r.json === null && /m2-no-such-lane/.test(r.stdout + r.stderr) && /BY NAME, WITH A REASON/.test(r.stdout + r.stderr),
    run: () => runGate(["--honour-exemption", "m2-no-such-lane"]),
  },
  /*
   * THE REGRESSION THE WIRING PLANT FOUND ON 26 NOV AT 02:18, and the two arms that hold it down.
   *
   * `git ls-tree -r --name-only <ref>` from a subdirectory strips that subdirectory's prefix, so
   * CLAIM_RE - anchored at `^apps/api/scripts/m2/` - matched nothing when the gate was invoked
   * from `apps/api`. Measured on that commit, from `apps/api`, with an empty exemptions file:
   * `--require-all` reported verdict PASS, allClaimsBacked TRUE, 0 problems and EXIT 0. The
   * strictest flag on the gate, whose stated purpose is that the done-when cannot be met by
   * writing prose, went green over four unbacked lanes because of a working directory.
   *
   * `--prove` cannot reach this and never could: the fault is in `collect()`, and `--prove` puts
   * synthetic facts through `judge()`. Only running the real process from the real directory sees
   * it - which is why these arms invoke it from `apps/api`, where the lane runner does its `cd`.
   */
  {
    name: "THE SUBDIRECTORY REGRESSION: --require-all from `apps/api` must still SEE the claim and go RED",
    want: 1,
    wantKind: "claim-without-report",
    wantJson: (j) =>
      j.totals.claims === 1 &&
      j.totals.reports === 1 &&
      j.allClaimsBacked === false &&
      j.lanes.length === 1 &&
      j.lanes[0].lane === "m2-core-manager" &&
      j.lanes[0].claim === "apps/api/scripts/m2/expected-differences-core-manager.json" &&
      j.inputs.topLevel.replace(/\\/g, "/") === REPO.replace(/\\/g, "/"),
    run: () => runGate(["--require-all"], "apps/api"),
  },
  {
    name: "CWD-INVARIANCE, asserted by comparing the two reports FIELD BY FIELD: root === apps/api",
    want: 1,
    wantKind: "claim-without-report",
    wantJson: (j) => {
      const root = runGate(["--require-all"], ".");
      if (!root.json) return false;
      const shape = (x) => JSON.stringify({ verdict: x.verdict, allClaimsBacked: x.allClaimsBacked, totals: x.totals, lanes: x.lanes, problems: x.problems.map((p) => p.kind).sort(), commit: x.inputs.commit });
      return shape(root.json) === shape(j) && root.code === 1;
    },
    run: () => runGate(["--require-all"], "apps/api"),
  },
];

// ---- run ----------------------------------------------------------------------------------------

const argv = process.argv.slice(2);
let outPath = null;
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i] === "--out") outPath = argv[(i += 1)];
  else cannot(`unknown argument ${JSON.stringify(argv[i])}`);
}

const before = {
  gate: git(["hash-object", GATE_REL]).trim(),
  exemptions: git(["hash-object", EXEMPTIONS_REL]).trim(),
};

const results = [];
let asWanted = 0;
for (const a of arms) {
  const r = a.run();
  const codeOk = r.code === a.want;
  // Every fact below comes out of the gate's own JSON report, never out of its human output. An
  // arm whose report is missing FAILS - a background exit code is not a verdict on its own.
  const kinds = (r.json?.problems ?? []).map((p) => p.kind);
  const kindOk = a.wantKind ? kinds.includes(a.wantKind) : true;
  let jsonOk = true;
  let jsonErr = null;
  if (a.wantJson) {
    try {
      jsonOk = r.json ? a.wantJson(r.json) === true : false;
    } catch (e) {
      jsonOk = false;
      jsonErr = e.message;
    }
  }
  /*
   * An arm that asserts the gate COULD NOT ANSWER is the one place where a missing report is the
   * finding rather than a hole in it, and it says so with `wantCannotAnswer` rather than by
   * weakening the rule for every other arm.
   */
  const reportThere = a.wantCannotAnswer ? a.wantCannotAnswer(r) === true : r.json !== null;
  const pass = codeOk && kindOk && jsonOk && reportThere;
  if (pass) asWanted += 1;
  results.push({
    arm: a.name,
    wantExit: a.want,
    gotExit: r.code,
    exitAsWanted: codeOk,
    reportWritten: r.json !== null,
    cannotAnswerAsWanted: a.wantCannotAnswer ? reportThere : null,
    wantKind: a.wantKind ?? null,
    problemKinds: kinds,
    kindAsWanted: kindOk,
    jsonAsWanted: jsonOk,
    jsonError: jsonErr,
    pass,
    note: r.note ?? null,
  });
  console.log(`${pass ? "as wanted" : "WRONG   "}  exit ${String(r.code).padStart(2)} (wanted ${a.want})  ${a.name}`);
}

const after = {
  gate: git(["hash-object", GATE_REL]).trim(),
  exemptions: git(["hash-object", EXEMPTIONS_REL]).trim(),
};
const unaltered = before.gate === after.gate && before.exemptions === after.exemptions;
console.log(`\n# source unaltered by hash: ${unaltered ? "YES" : "NO"}  gate ${before.gate.slice(0, 8)} -> ${after.gate.slice(0, 8)}`);
const headMoved = git(["rev-parse", "HEAD"]).trim();
const dirty = git(["status", "--porcelain"]).trim();

const verdict = asWanted === arms.length && unaltered ? "PASS" : "FAIL";
const report = {
  gate: "m2-lane-report-committed PLANT",
  verdict,
  arms: arms.length,
  asWanted,
  takenAt: new Date().toISOString(),
  repo: REPO,
  head: headMoved,
  workingTreeDirtyAfter: dirty ? dirty.split("\n") : [],
  sourceUnaltered: unaltered,
  hashes: { before, after },
  results,
};
console.log(`# ${asWanted} of ${arms.length} arms as wanted  verdict ${verdict}`);
const dest = outPath ? path.resolve(outPath) : path.join(os.tmpdir(), "m2-lane-report-committed-plant.json");
fs.writeFileSync(dest, `${JSON.stringify(report, null, 2)}\n`);
console.log(`# report ${dest}`);
process.exit(verdict === "PASS" ? 0 : 1);
