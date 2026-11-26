#!/usr/bin/env node
/*
 * THE GATE M2 ASKED FOR: a lane verdict with no committed report beside it is REFUSED.
 *
 * The finding of 26 Nov 00:18, and it is the reason this file exists:
 *
 *   "Four of the five lanes left nothing to compute coverage from. Not one comparator report is
 *    committed in any of the five branches. The reports were written into an untracked `.m2out/`
 *    and four of those five directories no longer exist. 116 of the 144 compared-route claims are
 *    in exactly that position tonight."
 *
 * and what M2's own next-list asked for:
 *
 *   "A gate that refuses a lane verdict with no report beside it. THE FAULT IS NOT THAT FOUR
 *    REPORTS WERE LOST; it is that a lane could publish `0 unreached` with nothing on disk to check
 *    it against. One existence check, on the side of the claim."
 *
 * WHAT IT READS, and the one thing that makes it a gate rather than a reminder: IT READS GIT, NOT
 * THE WORKING TREE. `git ls-tree -r <ref>` and `git show <ref>:<path>`. An untracked `.m2out/` is
 * invisible to it by construction - which is the whole point, because an untracked report is the
 * exact artifact that went missing. A lane cannot satisfy this gate with a file git does not hold.
 *
 * THE TWO SIDES IT PAIRS:
 *
 *   THE CLAIM    `apps/api/scripts/m2/expected-differences-<slug>.json`, tracked. A lane commits
 *                this file BECAUSE IT RAN - it names the routes whose bodies differed, and nobody
 *                records those without putting requests to them. So the file's presence IS the
 *                lane's published claim that it compared its group. The lane it claims for is
 *                `m2-<slug>`; a report may name itself either `m2-<slug>` or `<slug>`.
 *
 *   THE REPORT   a tracked file whose basename ends `comparator-report.json`: the comparator's own
 *                output, carrying `lane`, `verdict`, `routeTable.readRoutes` and `perRequest`.
 *                That is the only artifact that can say how many routes were COMPARED, how many
 *                were IDENTICAL and how many were UNREACHED, which is the whole of what the owner
 *                asked M2's report for at 18:15.
 *
 * A declared-differences file names only the routes that DIFFERED. It is a claim, never evidence.
 *
 * THE JUDGEMENT. `judge()` is one pure function over the assembled facts - no git, no clock, no
 * process.exit - so `--prove` puts synthetic inputs through THAT SAME FUNCTION and reads the same
 * verdict a real run gets. Five ways a pairing is refused:
 *
 *   1. claim-without-report        a lane published and git holds no report for it. THE FAULT.
 *   2. report-not-a-report         a tracked file under a report name that does not parse, or
 *                                  lacks lane/verdict/perRequest. An existence check a zero-byte
 *                                  file can satisfy is not a check, so this is NEVER exempt.
 *   3. report-with-no-comparisons  a report with an empty `perRequest`: it compared nothing, so it
 *                                  cannot back a coverage claim. NEVER exempt.
 *   4. report-not-pass             a report whose own verdict is not PASS. Coverage is not read
 *                                  off a run that did not pass - the same rule
 *                                  coverage-all-groups.mjs applies to the reports it is handed.
 *   5. exemption-without-a-claim   a row in lane-report-exemptions.json for a lane that has not
 *                                  published. A stale row would silently pre-approve the next
 *                                  lane to run, which is this gate's own failure mode.
 *
 * EXEMPTIONS change the VERDICT and nothing else. `claimsWithoutReport` is counted and printed
 * either way and `exempted` names every row that was honoured - so the number can never be made to
 * disappear by adding a row. Same shape, and the same reason, as scripts/gate-tasks.json's
 * `exemptApps`: the vacuity stays visible.
 *
 * STRICT BY DEFAULT, ruling D, 26 November 2026, 07:00. Until this change the default path READ
 * `lane-report-exemptions.json` and honoured every row in it, so a reader who ran the gate with no
 * flags was told PASS while git held no report for the exempted lane. The default now honours
 * NOTHING. An exemption is asked for by name - `--honour-exemption m2-core-manager` - and the named
 * lane must carry a written reason in the file or the gate exits 2 rather than passing.
 *
 *   node scripts/m2/check-lane-report-committed.mjs [--ref HEAD] [--out f.json]
 *   node scripts/m2/check-lane-report-committed.mjs --honour-exemption <lane>[,<lane>]
 *   node scripts/m2/check-lane-report-committed.mjs --require-all      (asserts the default)
 *   node scripts/m2/check-lane-report-committed.mjs --prove
 *
 * Exit: 0 verdict PASS - 1 verdict FAIL, or PASS with an unbacked claim that was not honoured by
 * name - 2 the script could not answer (not a git repository, a bad ref, a bad argument, or an
 * exemption asked for by name with no reason behind it). 2 is NEVER a verdict.
 *
 * NOT WIRED INTO TURBO. apps/api's gates run through scripts/suite-shards.js and CI invokes them
 * directly; the turbo wiring for every gate is tickets 10 and 11 and is not done. This gate is
 * invoked by path, like its sibling coverage-all-groups.mjs, and that is stated here rather than
 * left to be discovered.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_EXEMPTIONS = path.join(HERE, "lane-report-exemptions.json");

/** Tracked paths that are a lane's published CLAIM. */
const CLAIM_RE = /^apps\/api\/scripts\/m2\/expected-differences-([a-z0-9-]+)\.json$/;
/** Tracked paths that are the comparator's own REPORT. */
const REPORT_RE = /(^|[/-])comparator-report\.json$/;

// =================================================================================================
// THE JUDGE. Pure: (claims, reports, exemptions) -> the whole report object.
// =================================================================================================

/**
 * @param {Array<{file: string, slug: string, lane: string, declaredRoutes: number|null, declaredClasses: number|null, declaredDifferences: number|null}>} claims
 * @param {Array<{file: string, lane: string|null, verdict: string|null, takenAt: string|null, requests: number|null, readRoutes: number|null, wellFormed: boolean, why: string|null}>} reports
 * @param {Record<string, string>} exemptLanes
 */
export function judge(claims, reports, exemptLanes) {
  const problems = [];

  // ---- the report side is checked BEFORE it is allowed to back anything ------------------------
  /** @type {Map<string, Array<object>>} lane name, as the report writes it, -> its reports */
  const byLane = new Map();
  for (const r of reports) {
    if (!r.wellFormed) {
      problems.push({
        kind: "report-not-a-report",
        detail: `${r.file} is tracked under a comparator-report name but is not one: ${r.why}. An existence check a file like this can satisfy is not a check`,
      });
      continue;
    }
    if (r.verdict !== "PASS") {
      problems.push({
        kind: "report-not-pass",
        detail: `${r.file} (lane ${r.lane}) carries verdict ${JSON.stringify(r.verdict)}; a lane's coverage is not read off a run that did not pass`,
      });
    }
    if (!r.requests) {
      problems.push({
        kind: "report-with-no-comparisons",
        detail: `${r.file} (lane ${r.lane}) has an empty perRequest: it compared nothing, so it cannot back a coverage claim`,
      });
    }
    const list = byLane.get(r.lane) ?? [];
    list.push(r);
    byLane.set(r.lane, list);
  }
  /** A report may name itself `m2-<slug>` or `<slug>`, and only a PASS with comparisons backs. */
  const backing = (lane, slug) =>
    [...(byLane.get(lane) ?? []), ...(byLane.get(slug) ?? [])].filter((r) => r.verdict === "PASS" && r.requests > 0);

  // ---- the claim side, which is the side the gate exists for -----------------------------------
  const rows = [];
  let backed = 0;
  let unbacked = 0;
  let exemptedCount = 0;
  const exempted = [];
  const claimedLanes = new Set();
  for (const c of claims) {
    claimedLanes.add(c.lane);
    const found = backing(c.lane, c.slug);
    const row = {
      lane: c.lane,
      claim: c.file,
      declaredRoutes: c.declaredRoutes,
      declaredClasses: c.declaredClasses,
      declaredDifferences: c.declaredDifferences,
      reports: found.map((r) => ({ file: r.file, verdict: r.verdict, takenAt: r.takenAt, requests: r.requests, readRoutes: r.readRoutes })),
      backed: found.length > 0,
      exempt: false,
      reason: null,
    };
    if (found.length > 0) {
      backed += 1;
    } else {
      unbacked += 1;
      const reason = Object.prototype.hasOwnProperty.call(exemptLanes, c.lane) ? exemptLanes[c.lane] : null;
      if (reason) {
        row.exempt = true;
        row.reason = reason;
        exemptedCount += 1;
        exempted.push({ lane: c.lane, reason });
      } else {
        problems.push({
          kind: "claim-without-report",
          detail: `lane ${c.lane} published a coverage claim (${c.file}, ${c.declaredClasses ?? "?"} declared class(es) over ${c.declaredRoutes ?? "?"} route(s)) and git holds NO comparator report for it. A declared-differences file names only the routes that DIFFERED: it cannot say how many were compared, how many were identical or how many were unreached. Commit the report, or add a row to lane-report-exemptions.json with the reason`,
        });
      }
    }
    rows.push(row);
  }

  // ---- a stale exemption is this gate's own failure mode, so it is refused ----------------------
  for (const lane of Object.keys(exemptLanes)) {
    if (!claimedLanes.has(lane)) {
      problems.push({
        kind: "exemption-without-a-claim",
        detail: `lane-report-exemptions.json exempts ${lane}, which has published no claim on this ref. A row that outlives its claim silently pre-approves the next lane to run`,
      });
    }
  }

  const verdict = problems.length === 0 ? "PASS" : "FAIL";
  const orphanReports = reports
    .filter((r) => r.wellFormed && ![...claimedLanes].some((l) => r.lane === l || r.lane === l.replace(/^m2-/, "")))
    .map((r) => ({ file: r.file, lane: r.lane, requests: r.requests }));
  return {
    gate: "m2-lane-report-committed",
    verdict,
    problems,
    /** The done-when, kept apart from the verdict: every claim backed, exemptions NOT counted. */
    allClaimsBacked: unbacked === 0,
    totals: {
      claims: claims.length,
      claimsBacked: backed,
      claimsWithoutReport: unbacked,
      claimsWithoutReportExempted: exemptedCount,
      claimsWithoutReportRefused: unbacked - exemptedCount,
      reports: reports.length,
      reportsWellFormed: reports.filter((r) => r.wellFormed).length,
    },
    lanes: rows,
    exempted,
    /** Reports git holds for a lane that published no claim here: informational, never a fault. */
    orphanReports,
  };
}

// =================================================================================================
// git. The only source of facts, so an untracked file cannot answer for a tracked claim.
// =================================================================================================

function cannot(msg) {
  console.error(`CANNOT ANSWER (2): ${msg}`);
  process.exit(2);
}

function git(repo, args) {
  try {
    return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 1024 * 1024 * 256 });
  } catch (e) {
    cannot(`git ${args.join(" ")}: ${(e.stderr || e.message || "").toString().trim()}`);
  }
}

function collect(repo, ref) {
  /*
   * `--full-tree` IS LOAD-BEARING, and it was missing until 26 Nov 02:18.
   *
   * `git ls-tree -r --name-only <ref>` run from a SUBDIRECTORY lists that subdirectory's entries
   * with the subdirectory prefix STRIPPED. Run from `apps/api` this gate saw
   * `scripts/m2/expected-differences-core-manager.json`, which CLAIM_RE - anchored at
   * `^apps/api/scripts/m2/` - rejects. So it reported ZERO published claims and ZERO tracked
   * reports, and `allClaimsBacked` read TRUE because nothing was left unbacked.
   *
   * Measured on this commit. Same gate, same ref, two working directories:
   *   from the repo root : verdict PASS, 1 published claim, 1 tracked report, exit 0
   *   from `apps/api`    : verdict FAIL, 0 claims, 0 reports, allClaimsBacked YES, exit 1
   *   from `apps/api`, with an empty exemptions file and `--require-all`:
   *                        verdict PASS, allClaimsBacked TRUE, 0 problems, EXIT 0
   *
   * That last line is the whole of it. `--require-all` exists so the done-when cannot be met by
   * writing prose, and from one directory down it went green over four unbacked lanes. And
   * `apps/api` is exactly where `run-comparator-<lane>.sh` does its `cd`, which is how the wiring
   * plant found this and `--prove` never could: the fault is in `collect()`, not in `judge()`, so
   * no number of synthetic fact-sets through a pure judge can reach it.
   *
   * `--full-tree` makes `ls-tree` operate from the root of the tree whatever the cwd is. `git show
   * <ref>:<path>` is already root-relative unless the path begins `./`, and the caller is handed
   * the repository's top level now as well, so both sides agree twice over.
   */
  const paths = git(repo, ["ls-tree", "-r", "--full-tree", "--name-only", ref]).split("\n").filter(Boolean);
  const claims = [];
  for (const p of paths) {
    const m = CLAIM_RE.exec(p);
    if (!m) continue;
    /*
     * HOW BIG THE CLAIM IS, measured off the file and never guessed. A declared-differences file
     * holds two maps - `differences` (one difference) and `classes` (many of one shape under one
     * reason) - and each key is `"<METHOD> <route> <json pointer>"`. So the distinct routes are
     * read out of the keys. All of this is INFORMATIONAL: the gate's judgement turns on the
     * file's presence, not its size, because a lane that compared its group and found nothing
     * differing still has to prove it put the requests. A file that will not parse reports null
     * rather than a number, and null never reads as zero.
     */
    let declaredRoutes = null;
    let declaredClasses = null;
    let declaredDifferences = null;
    try {
      const j = JSON.parse(git(repo, ["show", `${ref}:${p}`]));
      const diffs = j && typeof j.differences === "object" && j.differences ? Object.keys(j.differences) : [];
      const classes = j && typeof j.classes === "object" && j.classes ? Object.keys(j.classes) : [];
      declaredDifferences = diffs.length;
      declaredClasses = classes.length;
      const seen = new Set();
      for (const k of [...diffs, ...classes]) {
        const km = /^[A-Z]+\s+(\S+)/.exec(k);
        if (km) seen.add(km[1]);
      }
      declaredRoutes = seen.size;
    } catch {
      /* left null: a file that will not parse makes no measurable claim about its size */
    }
    claims.push({ file: p, slug: m[1], lane: `m2-${m[1]}`, declaredRoutes, declaredClasses, declaredDifferences });
  }
  const reports = [];
  for (const p of paths) {
    if (!REPORT_RE.test(p)) continue;
    const raw = git(repo, ["show", `${ref}:${p}`]);
    let r = null;
    let why = null;
    try {
      r = JSON.parse(raw);
    } catch (e) {
      why = `it does not parse as JSON (${e.message})`;
    }
    if (r && (typeof r !== "object" || Array.isArray(r))) {
      why = "its top level is not an object";
      r = null;
    }
    const missing = r ? ["lane", "verdict", "perRequest"].filter((k) => r[k] === undefined) : [];
    if (r && missing.length) why = `it has no ${missing.join(", ")}`;
    const wellFormed = Boolean(r) && missing.length === 0 && Array.isArray(r.perRequest);
    if (r && !wellFormed && !why) why = "its perRequest is not an array";
    reports.push({
      file: p,
      lane: r?.lane ?? null,
      verdict: r?.verdict ?? null,
      takenAt: r?.takenAt ?? null,
      requests: Array.isArray(r?.perRequest) ? r.perRequest.length : null,
      readRoutes: Array.isArray(r?.routeTable?.readRoutes) ? r.routeTable.readRoutes.length : null,
      wellFormed,
      why,
      sha256: crypto.createHash("sha256").update(raw).digest("hex"),
    });
  }
  return { claims, reports };
}

function render(out) {
  const t = out.totals;
  const lines = [];
  lines.push(`# gate ${out.gate}  verdict ${out.verdict}  every claim backed: ${out.allClaimsBacked ? "YES" : "NO"}`);
  lines.push(`# ${t.claims} published claim(s) - ${t.claimsBacked} with a committed report - ${t.claimsWithoutReport} WITHOUT (${t.claimsWithoutReportExempted} exempt with a reason, ${t.claimsWithoutReportRefused} refused)`);
  lines.push(`# ${t.reports} tracked comparator report(s), ${t.reportsWellFormed} well-formed`);
  lines.push("lane|claim|declared classes|over routes|report|verdict|requests|read routes|backed");
  for (const l of out.lanes) {
    const r = l.reports[0];
    lines.push(`${l.lane}|${l.claim}|${l.declaredClasses ?? "?"}|${l.declaredRoutes ?? "?"}|${r ? r.file : "- NONE -"}|${r ? r.verdict : "-"}|${r ? r.requests : "-"}|${r ? r.readRoutes : "-"}|${l.backed ? "yes" : l.exempt ? "NO (exempt)" : "NO"}`);
  }
  if (!out.lanes.length) lines.push("# no lane has published a claim on this ref, so there is nothing to back");
  for (const o of out.orphanReports) lines.push(`# report for a lane with no claim here: ${o.file} (lane ${o.lane}, ${o.requests} request(s))`);
  for (const e of out.exempted) lines.push(`# EXEMPT ${e.lane}: ${e.reason.split(". ")[0]}.`);
  for (const p of out.problems) lines.push(`# PROBLEM ${p.kind}: ${p.detail}`);
  return lines.join("\n");
}

// =================================================================================================
// --prove: synthetic facts through the SAME judge(). A new gate is proved both ways.
// =================================================================================================

function prove() {
  const claim = (slug, declaredClasses = 47, declaredRoutes = 24) => ({ file: `apps/api/scripts/m2/expected-differences-${slug}.json`, slug, lane: `m2-${slug}`, declaredClasses, declaredRoutes, declaredDifferences: 0 });
  const report = (lane, over = {}) => ({ file: `docs/docs/findings/${lane}-comparator-report.json`, lane, verdict: "PASS", takenAt: "2026-11-26T00:00:00.000Z", requests: 174, readRoutes: 28, wellFormed: true, why: null, ...over });

  const cases = [
    {
      name: "THE FAULT: a lane publishes a claim and git holds no report - REFUSED",
      run: () => judge([claim("core-admin")], [], {}),
      want: (o) => o.verdict === "FAIL" && o.problems.length === 1 && o.problems[0].kind === "claim-without-report" && o.totals.claimsWithoutReportRefused === 1 && o.allClaimsBacked === false,
    },
    {
      name: "the negative control: the same claim WITH its report committed - passes",
      run: () => judge([claim("core-admin")], [report("m2-core-admin")], {}),
      want: (o) => o.verdict === "PASS" && o.totals.claimsBacked === 1 && o.allClaimsBacked === true && o.lanes[0].reports.length === 1,
    },
    {
      name: "a report naming itself by the bare slug backs the claim too",
      run: () => judge([claim("accounting")], [report("accounting")], {}),
      want: (o) => o.verdict === "PASS" && o.totals.claimsBacked === 1 && o.allClaimsBacked === true,
    },
    {
      name: "a report for ANOTHER lane does not back this one",
      run: () => judge([claim("core-admin")], [report("m2-financial-manager")], {}),
      want: (o) => o.verdict === "FAIL" && o.problems.some((p) => p.kind === "claim-without-report") && o.orphanReports.length === 1 && o.orphanReports[0].lane === "m2-financial-manager",
    },
    {
      name: "an UNPARSEABLE file under a report name cannot satisfy the existence check",
      run: () => judge([claim("core-admin")], [report("m2-core-admin", { wellFormed: false, why: "it does not parse as JSON", verdict: null, requests: null })], {}),
      want: (o) => o.verdict === "FAIL" && o.problems.some((p) => p.kind === "report-not-a-report") && o.problems.some((p) => p.kind === "claim-without-report") && o.totals.reportsWellFormed === 0,
    },
    {
      name: "a report that compared NOTHING cannot back a coverage claim",
      run: () => judge([claim("core-admin")], [report("m2-core-admin", { requests: 0 })], {}),
      want: (o) => o.verdict === "FAIL" && o.problems.some((p) => p.kind === "report-with-no-comparisons") && o.problems.some((p) => p.kind === "claim-without-report") && o.allClaimsBacked === false,
    },
    {
      name: "a report whose own verdict is not PASS cannot back the claim",
      run: () => judge([claim("core-admin")], [report("m2-core-admin", { verdict: "FAIL" })], {}),
      want: (o) => o.verdict === "FAIL" && o.problems.some((p) => p.kind === "report-not-pass") && o.problems.some((p) => p.kind === "claim-without-report"),
    },
    {
      name: "an exemption with a reason moves the VERDICT and never the number",
      run: () => judge([claim("core-manager")], [], { "m2-core-manager": "its report went to an untracked .m2out and is being re-taken" }),
      want: (o) => o.verdict === "PASS" && o.totals.claimsWithoutReport === 1 && o.totals.claimsWithoutReportExempted === 1 && o.totals.claimsWithoutReportRefused === 0 && o.allClaimsBacked === false && o.exempted.length === 1,
    },
    {
      name: "an exemption does NOT cover a different lane in the same run",
      run: () => judge([claim("core-manager"), claim("accounting")], [], { "m2-core-manager": "being re-taken" }),
      want: (o) => o.verdict === "FAIL" && o.totals.claimsWithoutReportRefused === 1 && o.problems.filter((p) => p.kind === "claim-without-report").length === 1 && o.problems[0].detail.includes("m2-accounting"),
    },
    {
      name: "a STALE exemption, for a lane that has published nothing, is itself refused",
      run: () => judge([claim("core-admin")], [report("m2-core-admin")], { "m2-nobody": "left over from a lane that was renamed" }),
      want: (o) => o.verdict === "FAIL" && o.problems.some((p) => p.kind === "exemption-without-a-claim") && o.totals.claimsBacked === 1,
    },
    {
      name: "a claim declaring NOTHING is still a claim: a group that differed nowhere still has to prove it put the requests",
      run: () => judge([claim("core-admin", 0, 0)], [], {}),
      want: (o) => o.verdict === "FAIL" && o.problems[0].kind === "claim-without-report" && o.totals.claimsWithoutReportRefused === 1,
    },
    {
      name: "a claim whose file will not parse reports null, and null never reads as zero",
      run: () => judge([{ file: "apps/api/scripts/m2/expected-differences-broken.json", slug: "broken", lane: "m2-broken", declaredRoutes: null, declaredClasses: null, declaredDifferences: null }], [], {}),
      want: (o) => o.verdict === "FAIL" && o.lanes[0].declaredClasses === null && o.problems[0].detail.includes("? declared class(es)"),
    },
    {
      name: "no claims at all is a legal run: there is nothing to back, so it passes",
      run: () => judge([], [], {}),
      want: (o) => o.verdict === "PASS" && o.allClaimsBacked === true && o.totals.claims === 0,
    },
    {
      name: "five lanes, one backed: the refusal names the four and the number is four",
      run: () => judge(["core-admin", "core-manager", "accounting", "financial-admin", "financial-manager"].map((s) => claim(s)), [report("m2-financial-manager")], {}),
      want: (o) => o.verdict === "FAIL" && o.totals.claims === 5 && o.totals.claimsBacked === 1 && o.totals.claimsWithoutReportRefused === 4 && o.problems.filter((p) => p.kind === "claim-without-report").length === 4,
    },
  ];

  let ok = 0;
  const results = [];
  for (const c of cases) {
    let got;
    let pass = false;
    let err = null;
    try {
      got = c.run();
      pass = c.want(got) === true;
    } catch (e) {
      err = e.message;
    }
    if (pass) ok += 1;
    results.push({ name: c.name, pass, verdict: got?.verdict ?? null, error: err });
    console.log(`${pass ? "as wanted" : "WRONG   "}  ${c.name}${err ? `  (threw: ${err})` : ""}`);
  }
  const out = { gate: "m2-lane-report-committed --prove", verdict: ok === cases.length ? "PASS" : "FAIL", cases: results.length, asWanted: ok, results };
  console.log(`\n# ${ok} of ${cases.length} as wanted  verdict ${out.verdict}`);
  const dest = path.join(os.tmpdir(), "m2-lane-report-committed-prove.json");
  fs.writeFileSync(dest, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`# report ${dest}`);
  process.exit(out.verdict === "PASS" ? 0 : 1);
}

// =================================================================================================
// main
// =================================================================================================

const argv = process.argv.slice(2);
if (argv.includes("--prove")) prove();

let ref = "HEAD";
let repo = process.cwd();
let exemptionsPath = DEFAULT_EXEMPTIONS;
let outPath = null;
/*
 * THE OWNER, 26 November 2026, 07:00, RULING D — AND IT IS WHY THE DEFAULT IS NOW STRICT:
 *
 *   "YES, the default path refuses an exempted lane. 'A reader who runs the gate without
 *    --require-all is told everything is fine' while zero reports exist in git. A GATE WHOSE
 *    DEFAULT ANSWER IS REASSURING ABOUT NOTHING is the whole family we have spent two weeks
 *    closing. STRICT BY DEFAULT; the exemption is asked for explicitly, BY NAME, with a reason."
 *
 * So the exemptions file is no longer read merely by existing. It is read only for lanes a caller
 * NAMES on the command line, and a named lane must carry a reason in the file or the gate refuses
 * to answer at all. `--require-all` is kept because call sites pass it, and it now ASSERTS the
 * default rather than changing it.
 */
const honouredLanes = [];
let requireAll = false;
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i];
  if (a === "--ref") ref = argv[(i += 1)];
  else if (a === "--repo") repo = argv[(i += 1)];
  else if (a === "--exemptions") exemptionsPath = argv[(i += 1)];
  else if (a === "--out") outPath = argv[(i += 1)];
  else if (a === "--require-all") requireAll = true;
  else if (a === "--honour-exemption") {
    const named = argv[(i += 1)];
    if (!named) cannot("--honour-exemption needs the name of a lane");
    for (const one of named.split(",").map((s) => s.trim()).filter(Boolean)) honouredLanes.push(one);
  } else cannot(`unknown argument ${JSON.stringify(a)}`);
}
if (!ref) cannot("--ref needs a value");
if (requireAll && honouredLanes.length) {
  cannot(`--require-all honours nothing and --honour-exemption ${honouredLanes.join(",")} asks for one; a single run cannot mean both`);
}

/*
 * STRICT IS THE DEFAULT: nothing is exempt unless its lane was named. A file full of reasons with
 * no `--honour-exemption` beside it now reads as the FAIL it is.
 */
let exemptLanes = {};
if (honouredLanes.length) {
  if (!fs.existsSync(exemptionsPath)) {
    cannot(`--honour-exemption named ${honouredLanes.join(",")} and there is no exemptions file at ${exemptionsPath}: an exemption with no written reason is not an exemption`);
  }
  let fileLanes = {};
  try {
    fileLanes = JSON.parse(fs.readFileSync(exemptionsPath, "utf8")).exemptLanes ?? {};
  } catch (e) {
    cannot(`${exemptionsPath}: ${e.message}`);
  }
  for (const lane of honouredLanes) {
    const reason = Object.prototype.hasOwnProperty.call(fileLanes, lane) ? fileLanes[lane] : null;
    if (typeof reason !== "string" || reason.trim().length < 20) {
      cannot(`--honour-exemption named ${lane} and ${exemptionsPath} carries no reason for it (found ${JSON.stringify(reason)}). The exemption is asked for BY NAME, WITH A REASON, or it is not asked for`);
    }
    exemptLanes[lane] = reason;
  }
}

/*
 * EVERY GIT CALL IS MADE FROM THE REPOSITORY'S TOP LEVEL, not from whatever `--repo` named. A
 * caller is allowed to point this gate at a subdirectory - `run-comparator-<lane>.sh` passes
 * `apps/api`, because that is where it works - and the answer must not depend on which directory
 * inside the repository was named. See the note in collect(): until 02:18 it did.
 */
const topLevel = git(repo, ["rev-parse", "--show-toplevel"]).trim();
if (!topLevel) cannot(`${path.resolve(repo)} is not inside a git repository`);
const resolvedRef = git(topLevel, ["rev-parse", ref]).trim();
const { claims, reports } = collect(topLevel, resolvedRef);
const out = judge(claims, reports, exemptLanes);
out.takenAt = new Date().toISOString();
out.inputs = {
  repo: path.resolve(repo),
  /** Recorded so a reader can see the answer was taken from the root and not from `repo`. */
  topLevel,
  ref,
  commit: resolvedRef,
  /*
   * D: strict is the default, so what is recorded is WHICH lanes were named, not whether a file
   * happened to sit on disk. "NONE HONOURED (strict by default)" is the line a reader sees unless
   * somebody asked for an exemption by name.
   */
  exemptions: honouredLanes.length
    ? { file: path.resolve(exemptionsPath), honouredByName: [...honouredLanes] }
    : "NONE HONOURED (strict by default, ruling D)",
  reports: reports.map((r) => ({ file: r.file, lane: r.lane, sha256: r.sha256 })),
};
out.requireAll = requireAll;
/** D: the gate's own statement of which lanes an exemption was ASKED FOR by name. */
out.honouredByName = [...honouredLanes];
out.strictByDefault = honouredLanes.length === 0;

console.log(render(out));
if (outPath) {
  fs.writeFileSync(outPath, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`# report ${path.resolve(outPath)}`);
}

if (out.verdict !== "PASS") process.exit(1);
if (requireAll && !out.allClaimsBacked) {
  console.log(`# --require-all: ${out.totals.claimsWithoutReport} published claim(s) have no committed report, so M2's evidence is NOT complete`);
  process.exit(1);
}
process.exit(0);
