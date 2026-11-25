#!/usr/bin/env node
/*
 * THE CALL AT THE END OF A LANE'S RUNNER: a comparator PASS whose report is not in git does not
 * leave this script with exit 0.
 *
 * WHY THIS EXISTS, and it is one sentence from the 26 Nov 01:18 page:
 *
 *   "check-lane-report-committed.mjs is NOT called at the end of each lane's runner. That call is
 *    the next step and it is not taken."
 *
 * And the fault that call is for, from 00:18:
 *
 *   "Four of the five lanes left nothing to compute coverage from. The reports went into an
 *    untracked `.m2out/` and four of those five directories no longer exist, so 116 of the 144
 *    compared-route claims have no file behind them."
 *
 * THE THING MEASURED TONIGHT THAT CHANGES THE DIAGNOSIS: `.m2out/` IS NOT GITIGNORED.
 * `git check-ignore` exits 1 on `.m2out/x/comparator-report.json` in this repository. The reports
 * were not refused by git - THEY WERE NEVER OFFERED TO IT, and then the worktree was deleted. So a
 * check that asked "is this outdir ignored?" would have been green on 25 November and useless by
 * midnight, exactly like a gate that reads the filesystem. The only question with teeth is the one
 * check-lane-report-committed.mjs already asks - IS THE REPORT IN GIT - and the only thing missing
 * was asking it AT THE MOMENT THE RUN ENDS, while the file still exists and its author is present.
 *
 * WHAT IT DOES NOT DO: it does not re-judge the comparison, it does not run git itself, and it
 * never turns a comparator FAIL into anything else. The comparator's own exit code is an INPUT.
 *
 *   exit 0  the comparator passed AND git holds a PASS report with comparisons for this lane.
 *   exit 1  the comparator failed. Passed straight through: a FAIL is already the verdict, and its
 *           evidence question is moot.
 *   exit 2  it could not answer - the committed-report gate's own JSON is missing or unreadable,
 *           or the comparator could not answer either. 2 IS NEVER A VERDICT.
 *   exit 3  THE NEW ONE: the comparator PASSED and its evidence is not in git. Commit the report,
 *           then re-run this script alone - it needs no databases and no harness servers.
 *
 * THE EXEMPTION IS NOT HONOURED HERE, and that is a deliberate difference from the gate it reads.
 * `lane-report-exemptions.json` exists so `main` is not red over somebody else's unmerged lane. It
 * must NOT let the lane that is running RIGHT NOW skip committing the report it has just produced -
 * that is the stale-exemption failure mode the gate already refuses, moved forward in time. An
 * exempt-and-unbacked row therefore still exits 3, with the exemption named in the reason.
 *
 *   node scripts/m2/check-run-evidence.mjs --lane m2-core-manager \
 *        --gate-report <f.json> --comparator-exit <n> --report <the report just written> \
 *        [--record] [--out f.json]
 *   node scripts/m2/check-run-evidence.mjs --prove
 *
 * `judge()` is one pure function over assembled facts - no git, no clock, no filesystem, no
 * process.exit - so `--prove` puts synthetic facts through THAT SAME FUNCTION and reads the verdict
 * a real run gets. A verdict is never grepped out of this script's human output: every caller reads
 * the exit code, or `outcome` and `exitCode` out of the JSON `--out` writes.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

// =================================================================================================
// THE JUDGE. Pure: facts -> { outcome, exitCode, reasons } and nothing else.
// =================================================================================================

/**
 * @param {{
 *   lane: string,
 *   recording: boolean,
 *   comparatorExit: number,
 *   gate: null | { parsed: boolean, why: string|null, verdict: string|null, lanes: Array<{lane: string, backed: boolean, exempt: boolean, reason: string|null, claim: string|null, reports: Array<object>}> },
 *   report: null | { parsed: boolean, why: string|null, lane: string|null, verdict: string|null, requests: number|null }
 * }} f
 */
export function judge(f) {
  const reasons = [];
  const out = (outcome, exitCode) => ({
    check: "m2-run-evidence",
    lane: f.lane,
    outcome,
    exitCode,
    comparatorExit: f.comparatorExit,
    recording: f.recording,
    reasons,
    /** Kept apart from the verdict, the way allClaimsBacked is in the gate this reads. */
    evidenceInGit: outcome === "pass-and-backed",
  });

  // ---- 1. a recording run is not a verdict, so there is nothing to back ------------------------
  if (f.recording) {
    reasons.push(
      "a recording run is not a verdict (the comparator exits 2 by its own rule), so no evidence is owed and the comparator's exit code is passed through unchanged",
    );
    return out("not-a-verdict", f.comparatorExit);
  }

  // ---- 2. the comparator's own answer comes first and is never overwritten ----------------------
  if (f.comparatorExit === 2) {
    reasons.push("the comparator could not answer (exit 2); there is no verdict to require evidence for");
    return out("comparator-cannot-answer", 2);
  }
  if (f.comparatorExit === 1) {
    reasons.push(
      "the comparator answered FAIL (exit 1). A FAIL is already the verdict and is passed through untouched - this check never turns a red run green, and never turns one red into a different red",
    );
    return out("comparator-failed", 1);
  }
  if (f.comparatorExit !== 0) {
    reasons.push(
      `the comparator exited ${f.comparatorExit}, which is not one of its three documented codes; it is passed through unchanged rather than interpreted`,
    );
    return out("comparator-exit-unrecognised", f.comparatorExit);
  }

  // ---- 3. the gate's JSON is the only source of the git facts. No JSON, no answer ---------------
  if (!f.gate || !f.gate.parsed) {
    reasons.push(
      `the committed-report gate produced no readable JSON report (${f.gate?.why ?? "it was not run, or its --out file is absent"}), so whether git holds this lane's report is UNKNOWN. Unknown is exit 2 and never a pass`,
    );
    return out("cannot-answer", 2);
  }

  // ---- 4. the report THIS run just wrote has to be evidence before anything else matters --------
  if (!f.report || !f.report.parsed) {
    reasons.push(
      `the comparator exited 0 but the report it was told to write is not readable (${f.report?.why ?? "it is absent"}). A pass with no report on disk has nothing to commit, so it cannot be backed`,
    );
    return out("pass-but-the-report-is-not-evidence", 3);
  }
  if (f.report.verdict !== "PASS") {
    reasons.push(
      `the comparator exited 0 but the report it wrote carries verdict ${JSON.stringify(f.report.verdict)}. The exit code and the report disagree, and the report is the artifact everyone else will read`,
    );
    return out("pass-but-the-report-is-not-evidence", 3);
  }
  if (!f.report.requests) {
    reasons.push(
      "the comparator exited 0 and the report it wrote has an empty perRequest: it compared nothing, so it cannot back a coverage claim however it is stored",
    );
    return out("pass-but-the-report-is-not-evidence", 3);
  }

  // ---- 5. the lane's own row in the gate's report, read by field and never out of prose ---------
  const row = f.gate.lanes.find((l) => l.lane === f.lane);
  if (!row) {
    reasons.push(
      `the comparator passed over ${f.report.requests} comparison(s) and git holds NO published claim for lane ${f.lane} on the ref the gate measured - there is no expected-differences-<slug>.json for it, so the gate never saw this lane at all. A run nobody can find is not coverage`,
    );
    return out("lane-published-nothing", 3);
  }
  if (row.backed) {
    reasons.push(
      `git holds a PASS comparator report with comparisons for lane ${f.lane} (${row.reports.map((r) => r.file).join(", ")})`,
    );
    return out("pass-and-backed", 0);
  }
  if (row.exempt) {
    reasons.push(
      `lane ${f.lane} is exempt in lane-report-exemptions.json (${JSON.stringify(row.reason)}) and THE EXEMPTION IS NOT HONOURED HERE. That row exists so main is not red over an unmerged lane; it cannot excuse the run finishing right now from committing the report it has just written`,
    );
    return out("pass-but-evidence-not-in-git", 3);
  }
  reasons.push(
    `the comparator PASSED over ${f.report.requests} comparison(s) and git holds no committed report for lane ${f.lane} (claim ${row.claim}). The report exists on disk and nothing has offered it to git - which is exactly how 116 compared-route claims became unrecomputable on 25 November`,
  );
  return out("pass-but-evidence-not-in-git", 3);
}

// =================================================================================================
// FACT GATHERING. The only impure part, and it only reads files.
// =================================================================================================

function readJson(p) {
  if (!p) return { parsed: false, why: "no path was given", raw: null, json: null };
  if (!fs.existsSync(p)) return { parsed: false, why: `${p} does not exist`, raw: null, json: null };
  let raw;
  try {
    raw = fs.readFileSync(p, "utf8");
  } catch (e) {
    return { parsed: false, why: `${p} could not be read (${e.message})`, raw: null, json: null };
  }
  try {
    const json = JSON.parse(raw);
    if (!json || typeof json !== "object" || Array.isArray(json)) {
      return { parsed: false, why: `${p} parses but its top level is not an object`, raw, json: null };
    }
    return { parsed: true, why: null, raw, json };
  } catch (e) {
    return { parsed: false, why: `${p} does not parse as JSON (${e.message})`, raw, json: null };
  }
}

function gateFacts(p) {
  const r = readJson(p);
  if (!r.parsed) return { parsed: false, why: r.why, verdict: null, lanes: [], sha256: null };
  if (!Array.isArray(r.json.lanes)) {
    return {
      parsed: false,
      why: `${p} is JSON but has no lanes array, so it is not a check-lane-report-committed report`,
      verdict: null,
      lanes: [],
      sha256: null,
    };
  }
  return {
    parsed: true,
    why: null,
    verdict: r.json.verdict ?? null,
    lanes: r.json.lanes.map((l) => ({
      lane: l.lane,
      backed: Boolean(l.backed),
      exempt: Boolean(l.exempt),
      reason: l.reason ?? null,
      claim: l.claim ?? null,
      reports: Array.isArray(l.reports) ? l.reports : [],
    })),
    sha256: crypto.createHash("sha256").update(r.raw).digest("hex"),
  };
}

function reportFacts(p) {
  const r = readJson(p);
  if (!r.parsed) return { parsed: false, why: r.why, lane: null, verdict: null, requests: null, sha256: null };
  const missing = ["lane", "verdict", "perRequest"].filter((k) => r.json[k] === undefined);
  if (missing.length) {
    return {
      parsed: false,
      why: `${p} is JSON but has no ${missing.join(", ")}, so it is not a comparator report`,
      lane: null,
      verdict: null,
      requests: null,
      sha256: null,
    };
  }
  if (!Array.isArray(r.json.perRequest)) {
    return { parsed: false, why: `${p} has a perRequest that is not an array`, lane: null, verdict: null, requests: null, sha256: null };
  }
  return {
    parsed: true,
    why: null,
    lane: r.json.lane ?? null,
    verdict: r.json.verdict ?? null,
    requests: r.json.perRequest.length,
    sha256: crypto.createHash("sha256").update(r.raw).digest("hex"),
  };
}

// =================================================================================================
// --prove: synthetic facts through the SAME judge(), one arm per way this can be got wrong.
// =================================================================================================

const gate = (lanes, verdict = "FAIL") => ({ parsed: true, why: null, verdict, lanes });
const row = (lane, over) => ({
  lane,
  backed: false,
  exempt: false,
  reason: null,
  claim: `apps/api/scripts/m2/expected-differences-${lane.replace(/^m2-/, "")}.json`,
  reports: [],
  ...over,
});
const backedRow = (lane) => row(lane, { backed: true, reports: [{ file: "docs/docs/findings/x/comparator-report.json", verdict: "PASS", requests: 174 }] });
const goodReport = { parsed: true, why: null, lane: "m2-core-manager", verdict: "PASS", requests: 174 };
const LANE = "m2-core-manager";

const ARMS = [
  {
    name: "THE FAULT: the comparator passed, the report is on disk, and git holds nothing for the lane",
    facts: { lane: LANE, recording: false, comparatorExit: 0, gate: gate([row(LANE)]), report: goodReport },
    want: { outcome: "pass-but-evidence-not-in-git", exitCode: 3 },
  },
  {
    name: "THE NEGATIVE CONTROL: the same run with the report committed is a clean 0",
    facts: { lane: LANE, recording: false, comparatorExit: 0, gate: gate([backedRow(LANE)], "PASS"), report: goodReport },
    want: { outcome: "pass-and-backed", exitCode: 0 },
  },
  {
    name: "a comparator FAIL is passed straight through and no evidence is demanded of it",
    facts: { lane: LANE, recording: false, comparatorExit: 1, gate: gate([row(LANE)]), report: null },
    want: { outcome: "comparator-failed", exitCode: 1 },
  },
  {
    name: "a comparator that could not answer stays a 2 and is never read as a pass",
    facts: { lane: LANE, recording: false, comparatorExit: 2, gate: null, report: null },
    want: { outcome: "comparator-cannot-answer", exitCode: 2 },
  },
  {
    name: "a RECORDING run owes no evidence and its exit code is unchanged",
    facts: { lane: LANE, recording: true, comparatorExit: 2, gate: null, report: null },
    want: { outcome: "not-a-verdict", exitCode: 2 },
  },
  {
    name: "an undocumented comparator exit code is passed through, not interpreted",
    facts: { lane: LANE, recording: false, comparatorExit: 127, gate: gate([row(LANE)]), report: goodReport },
    want: { outcome: "comparator-exit-unrecognised", exitCode: 127 },
  },
  {
    name: "NO GATE JSON is exit 2 and NOT a pass - unknown must never read as backed",
    facts: { lane: LANE, recording: false, comparatorExit: 0, gate: null, report: goodReport },
    want: { outcome: "cannot-answer", exitCode: 2 },
  },
  {
    name: "gate JSON that does not parse is exit 2, not a pass",
    facts: {
      lane: LANE,
      recording: false,
      comparatorExit: 0,
      gate: { parsed: false, why: "it does not parse as JSON (Unexpected end of JSON input)", verdict: null, lanes: [] },
      report: goodReport,
    },
    want: { outcome: "cannot-answer", exitCode: 2 },
  },
  {
    name: "A GATE VERDICT OF FAIL OVER SOMEBODY ELSE'S LANE DOES NOT REDDEN THIS RUN",
    facts: { lane: LANE, recording: false, comparatorExit: 0, gate: gate([backedRow(LANE), row("m2-accounting")], "FAIL"), report: goodReport },
    want: { outcome: "pass-and-backed", exitCode: 0 },
  },
  {
    name: "exit 0 with NO report on disk is refused: a pass with nothing to commit cannot be backed",
    facts: {
      lane: LANE,
      recording: false,
      comparatorExit: 0,
      gate: gate([backedRow(LANE)], "PASS"),
      report: { parsed: false, why: "it is absent", lane: null, verdict: null, requests: null },
    },
    want: { outcome: "pass-but-the-report-is-not-evidence", exitCode: 3 },
  },
  {
    name: "exit 0 and a report whose own verdict is NOT PASS: the two disagree, and the report wins",
    facts: { lane: LANE, recording: false, comparatorExit: 0, gate: gate([backedRow(LANE)], "PASS"), report: { ...goodReport, verdict: "FAIL" } },
    want: { outcome: "pass-but-the-report-is-not-evidence", exitCode: 3 },
  },
  {
    name: "exit 0 and a report that compared NOTHING is refused however it is stored",
    facts: { lane: LANE, recording: false, comparatorExit: 0, gate: gate([backedRow(LANE)], "PASS"), report: { ...goodReport, requests: 0 } },
    want: { outcome: "pass-but-the-report-is-not-evidence", exitCode: 3 },
  },
  {
    name: "THE EXEMPTION IS NOT HONOURED HERE: an exempt unbacked lane finishing a run still exits 3",
    facts: {
      lane: LANE,
      recording: false,
      comparatorExit: 0,
      gate: gate([row(LANE, { exempt: true, reason: "its report is being re-taken" })], "PASS"),
      report: goodReport,
    },
    want: { outcome: "pass-but-evidence-not-in-git", exitCode: 3 },
  },
  {
    name: "a run that passed while git holds NO CLAIM for its lane is refused, not silently passed",
    facts: { lane: LANE, recording: false, comparatorExit: 0, gate: gate([backedRow("m2-accounting")], "PASS"), report: goodReport },
    want: { outcome: "lane-published-nothing", exitCode: 3 },
  },
  {
    name: "a gate whose lanes array is EMPTY is still an answer, and the answer is lane-published-nothing",
    facts: { lane: LANE, recording: false, comparatorExit: 0, gate: gate([], "PASS"), report: goodReport },
    want: { outcome: "lane-published-nothing", exitCode: 3 },
  },
  {
    name: "THE LANE IS MATCHED BY FIELD: a row whose REASON merely mentions this lane is not its row",
    facts: {
      lane: LANE,
      recording: false,
      comparatorExit: 0,
      gate: gate(
        [
          row("m2-accounting", {
            backed: true,
            reason: `waiting on ${LANE}`,
            reports: [{ file: "a/comparator-report.json", verdict: "PASS", requests: 9 }],
          }),
        ],
        "PASS",
      ),
      report: goodReport,
    },
    want: { outcome: "lane-published-nothing", exitCode: 3 },
  },
];

function prove(outPath) {
  const results = [];
  for (const arm of ARMS) {
    const got = judge(arm.facts);
    const ok = got.outcome === arm.want.outcome && got.exitCode === arm.want.exitCode;
    results.push({
      name: arm.name,
      want: arm.want,
      got: { outcome: got.outcome, exitCode: got.exitCode },
      asWanted: ok,
      reasons: got.reasons,
    });
    console.log(
      `${ok ? "as wanted" : "NOT AS WANTED"}  want ${arm.want.outcome}/${arm.want.exitCode}  got ${got.outcome}/${got.exitCode}  ${arm.name}`,
    );
  }
  const asWanted = results.filter((r) => r.asWanted).length;
  const out = {
    check: "m2-run-evidence",
    mode: "prove",
    arms: results.length,
    asWanted,
    allAsWanted: asWanted === results.length,
    results,
  };
  console.log(`\n${asWanted} of ${results.length} as wanted`);
  if (outPath) {
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(out, null, 2)}\n`);
    console.log(`report: ${path.resolve(outPath)}`);
  }
  return out.allAsWanted ? 0 : 1;
}

// =================================================================================================
// CLI
// =================================================================================================

function main(argv) {
  const arg = (name, dflt = null) => {
    const i = argv.indexOf(`--${name}`);
    if (i >= 0 && argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")) return argv[i + 1];
    const eq = argv.find((a) => a.startsWith(`--${name}=`));
    if (eq) return eq.slice(name.length + 3);
    return dflt;
  };
  const has = (name) => argv.includes(`--${name}`);

  if (has("prove")) return prove(arg("out"));

  const lane = arg("lane");
  if (!lane) {
    console.error("CANNOT ANSWER (2): --lane is required (for example --lane m2-core-manager)");
    return 2;
  }
  const rawExit = arg("comparator-exit");
  if (rawExit === null || !/^-?\d+$/.test(rawExit)) {
    console.error(`CANNOT ANSWER (2): --comparator-exit must be an integer, got ${JSON.stringify(rawExit)}`);
    return 2;
  }
  const facts = {
    lane,
    recording: has("record"),
    comparatorExit: Number(rawExit),
    gate: gateFacts(arg("gate-report")),
    report: reportFacts(arg("report")),
  };
  const out = judge(facts);
  const full = {
    ...out,
    gateReport: {
      path: arg("gate-report"),
      parsed: facts.gate.parsed,
      why: facts.gate.why,
      verdict: facts.gate.verdict,
      sha256: facts.gate.sha256,
      lanesSeen: facts.gate.lanes.map((l) => l.lane),
    },
    runReport: {
      path: arg("report"),
      parsed: facts.report.parsed,
      why: facts.report.why,
      lane: facts.report.lane,
      verdict: facts.report.verdict,
      requests: facts.report.requests,
      sha256: facts.report.sha256,
    },
  };
  const outPath = arg("out");
  if (outPath) {
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(full, null, 2)}\n`);
  }
  console.log(`# m2-run-evidence  lane ${lane}  comparator exit ${facts.comparatorExit}  OUTCOME ${out.outcome}  exit ${out.exitCode}`);
  for (const r of out.reasons) console.log(`#   ${r}`);
  if (out.exitCode === 3) {
    console.log("#");
    console.log("# WHAT TO DO: git add the report named above, commit it, and run THIS SCRIPT ALONE again.");
    console.log("# It needs no databases and no harness servers - the comparison does not have to be re-taken.");
  }
  if (outPath) console.log(`# report: ${path.resolve(outPath)}`);
  return out.exitCode;
}

process.exit(main(process.argv.slice(2)));
