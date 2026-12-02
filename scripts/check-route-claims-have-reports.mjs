#!/usr/bin/env node
/*
 * J — A COVERAGE CLAIM IS A DECLARATION FILE AND A COMMITTED REPORT, OR IT IS NOT A CLAIM.
 *
 *   node scripts/check-route-claims-have-reports.mjs [--ref <git-ref>] [--json <out>]
 *
 * Exit 0 = every route-count claim in the documents of <ref> names a report that exists in <ref>.
 * Exit 1 = a claim has no report behind it.
 * Exit 2 = the gate could not run, which is never reported as a pass.
 *
 * ---------------------------------------------------------------------------------------------
 * THE OWNER, 26 November 2026, 07:00, ruling J:
 *
 *   "A coverage claim is an `expected-differences` file and a committed report, or it is not a
 *    claim. The gate refuses a `main` carrying a route-count claim with neither. Same shape as
 *    'a queue row claiming a review carries the path to the review document.' PROSE IN A COMMIT
 *    MESSAGE IS NOT EVIDENCE."
 *
 * WHY IT EXISTS, and it is not hypothetical: `main` carried a finding claiming 144 read routes
 * compared across five lanes. The lanes were real and the work was done. The REPORTS were written
 * to an untracked `.m2out/`, were never committed, and one of those directories was then deleted
 * during a disk reclaim by the very session that had written it. So the number could not be
 * recomputed, checked or disputed by anybody - which makes it a story, not a measurement.
 *
 * WHAT THIS GATE DOES NOT DO: judge whether the number is right. It cannot. It only refuses a
 * number whose evidence is absent, which is the one thing a reader cannot check for themselves.
 *
 * READS FROM A GIT REF, NOT THE WORKING TREE, on purpose: a report sitting unstaged on a disk is
 * exactly the thing that went missing. `git cat-file -e` is the question "is this in the commit",
 * and that is the question J asks.
 * ---------------------------------------------------------------------------------------------
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const arg = (n, d = null) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const REF = arg("--ref", "HEAD");
const JSON_OUT = arg("--json");

const verdicts = [];
function emit(code, why, detail = {}) {
  const report = { gate: "route-claims-have-reports", ran: code !== 2, ref: REF, verdict: code === 0 ? "pass" : code === 1 ? "fail" : "could_not_run", why, ...detail };
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(report, null, 2) + "\n");
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  process.exit(code);
}
/*
 * EVERY git CALL RUNS FROM THE REPOSITORY TOPLEVEL, resolved once. Ticket 67's proof discipline
 * ("a pure judge proves only where it is pure"): run from a subdirectory, `git ls-tree` with no
 * pathspec lists only that subdirectory's tree, and the gate would judge a fraction of the
 * documents while answering with full confidence. stderr is piped, not inherited, so a probe for
 * a path that is not in the ref ("fatal: path ... does not exist") is an answer, not noise.
 */
let TOPLEVEL = ".";
try {
  TOPLEVEL = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
} catch { /* not a repo here: the ls-tree below fails and the gate exits 2, never a silent pass */ }
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, cwd: TOPLEVEL, stdio: ["ignore", "pipe", "pipe"] });

let docs;
try {
  docs = git("ls-tree", "-r", "--name-only", REF).split("\n")
    .filter((p) => p.endsWith(".md") && (p.startsWith("docs/") || p.includes("/findings/")));
} catch (e) {
  emit(2, `could not list ${REF}: ${String(e.message).split("\n")[0]}`);
}
if (!docs.length) emit(2, `no documents found in ${REF}, so the gate would pass vacuously`);

/*
 * A CLAIM, AND THE PATTERN IS A SAMPLE - WHICH BIT THIS GATE WITHIN THE HOUR.
 *
 * The first version matched only the phrasings I had written myself: "144 read routes compared",
 * "61 routes compared", "compared 27 of 27". The first two lanes this gate was built to govern
 * both wrote something else - "23 compared, 13 identical, 10 to a reviewer" and "m2-hrm-branches:
 * 28 compared" - and the gate WAS BLIND TO BOTH. It reported nothing about the only two claims
 * that mattered that day. A gate that cannot see the claim it exists for is worse than no gate,
 * because it answers.
 *
 * So the alternatives below were written FROM the phrasings real lanes used, and the prover
 * carries those exact strings as cases. It is still a sample. The robust form keys off a
 * structured claim - a lane's own summary.json naming its report - and that is the next step,
 * not a replacement done quietly here.
 */
const CLAIM = new RegExp(
  [
    // "144 read routes compared", "61 routes compared"
    String.raw`(\d{2,4})\s+(?:read\s+)?routes?\s+compared`,
    // "compared 27 read routes"
    String.raw`compared\s+(\d{2,4})\s+(?:read\s+)?routes?`,
    // "23 of 23 compared", "routes compared 23 of 23", "compared 23 of 23"
    String.raw`(\d{2,4})\s+of\s+\d{2,4}\s+compared`,
    String.raw`compared[^\S\r\n]*[:|]?[^\S\r\n]*(\d{2,4})\s+of\s+\d{2,4}`,
    // "23 compared", "28 compared" - a heading or a table cell, which is how lanes write it
    String.raw`(\d{2,4})\s+compared\b`,
    // "routes compared | 23" - a table row
    String.raw`routes?\s+compared\s*\|\s*\**\s*(\d{2,4})`,
  ].join("|"),
  "gi",
);
/*
 * A REPORT CITATION IS READ THE WAY THE DOCUMENT'S AUTHOR WROTE IT (ticket 67). Lane READMEs cite
 * their reports relative to THEMSELVES - "comparator-report-run1.json", "plant/comparator-report-
 * planted.json", "retake/comparator-report-run1.json" - because the report sits next to the README.
 * The first version of this regex demanded a dir/ prefix (so a bare filename was invisible) and the
 * existence probe resolved every path from the repo root (so "plant/..." was looked up at
 * <root>/plant/...). Both misreads called a backed claim unbacked; 19 documents on main were
 * offenders for citing their own committed evidence. So: the dir prefix is optional, and a cited
 * path is resolved against the citing document's own directory FIRST, the repo root second.
 */
const REPORT_PATH = /\b((?:[\w.\-]+\/)*[\w.\-]*(?:comparator-report|comparator_report)[\w.\-]*\.json)\b/g;

const inRef = (p) => { try { git("cat-file", "-e", `${REF}:${p}`); return true; } catch { return false; } };
const resolveCited = (doc, cited) => {
  const docDir = path.posix.dirname(doc);
  const docRelative = path.posix.normalize(docDir === "." ? cited : `${docDir}/${cited}`);
  if (!docRelative.startsWith("..") && inRef(docRelative)) return docRelative;
  if (inRef(cited)) return cited;
  return null;
};

const offenders = [];
let claimsFound = 0, claimsBacked = 0;
for (const doc of docs) {
  let text;
  try { text = git("show", `${REF}:${doc}`); } catch { continue; }
  const claims = [...text.matchAll(CLAIM)].map((m) => ({
    n: Number(m.slice(1).find((g) => g !== undefined)),
    text: m[0],
  }));
  if (!claims.length) continue;
  // A claim of fewer than 10 routes is a sentence about one lane's handful, not a coverage claim.
  const real = claims.filter((c) => c.n >= 10);
  if (!real.length) continue;
  claimsFound += real.length;

  const named = [...new Set([...text.matchAll(REPORT_PATH)].map((m) => m[1]))];
  const present = [...new Set(named.map((p) => resolveCited(doc, p)).filter(Boolean))];
  const withdrawn = /NOT A CLAIM|not a claim under J|REPORTS? (ARE )?NOT IN GIT|claim withdrawn/i.test(text);

  if (present.length) { claimsBacked += real.length; continue; }
  if (withdrawn) { claimsBacked += real.length; continue; }   // withdrawn in the document itself, by name
  offenders.push({ doc, claims: real.map((c) => c.text), reportPathsNamed: named, reportPathsPresentInRef: present });
}

if (offenders.length) {
  emit(1,
    `${offenders.length} document(s) claim routes compared with no report in ${REF}. A claim is a declaration file and a committed report, or it is not a claim.`,
    { claimsFound, claimsBacked, offenders });
}
emit(0, `every route-count claim in ${REF} names a report that exists in ${REF}`, { claimsFound, claimsBacked, documentsScanned: docs.length });
