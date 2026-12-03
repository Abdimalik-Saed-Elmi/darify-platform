/*
 * RE-JUDGE A COMMITTED COMPARATOR REPORT AGAINST A DECLARATION FILE — the judge alone, nothing else.
 *
 * WHY THIS EXISTS (PR #54 review round, 3 December 2026, item 2). A review refused a declared class
 * whose reason its own members falsified. Correcting a class's REASON and CAUSE moves no membership
 * and no content: the only question is whether the edited declaration still judges the SAME measured
 * differences clean. Answering that by taking the lane again from nothing would spend an hour of
 * databases to re-measure differences that are already committed, byte-identical across three
 * from-nothing builds (compare-two-reports.mjs, pass-c vs pass-d vs pass-e).
 *
 * So this runs the GATE'S OWN JUDGE — `judgeExpectedDifferences`, the pure function run.ts decides
 * with, imported, not reimplemented — over the `differences` array of a COMMITTED report and the
 * declaration file as it now stands on disk.
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/rejudge-committed-report.ts \
 *     --report=<comparator-report-run1.json> --expected=<expected-differences-<lane>.json>
 *
 * EXIT CODE IS THE VERDICT: 0 = the declaration judges those differences clean, 1 = it does not
 * (and the judgement says what moved), 2 = it could not answer.
 *
 * WHAT IT DOES NOT PROVE, stated here so nobody reads more into it than it says: it re-judges
 * MEASUREMENTS ALREADY TAKEN. It is not a run, it does not touch a database, and it cannot find a
 * difference the committed report does not hold. A change to the comparator, the rules, the
 * harness, the loader or the fixture is NOT proved by this - that needs the lane from nothing.
 */
import fs from "node:fs";
import path from "node:path";
import { judgeExpectedDifferences } from "../ab-comparator/expected-differences-judge";
import type { ExpectedDifferencesFile, FoundDifference } from "../ab-comparator/expected-differences-judge";

const argv = process.argv.slice(2);
const flag = (name: string) => (argv.find((a) => a.startsWith(`--${name}=`)) || "").split("=").slice(1).join("=");

const cannot = (why: string): never => {
  process.stderr.write(`REJUDGE-CANNOT-ANSWER: ${why}\n`);
  process.exit(2);
};

const reportPath = flag("report") || cannot("no --report=<comparator report json>");
const expectedPath = flag("expected") || cannot("no --expected=<expected-differences json>");

let report: { verdict?: string; lane?: string; takenAt?: string; differences?: FoundDifference[] };
try {
  report = JSON.parse(fs.readFileSync(path.resolve(reportPath), "utf8"));
} catch (e) {
  cannot(`${reportPath} is not readable JSON: ${(e as Error).message}`);
}
let expected: ExpectedDifferencesFile;
try {
  expected = JSON.parse(fs.readFileSync(path.resolve(expectedPath), "utf8"));
} catch (e) {
  cannot(`${expectedPath} is not readable JSON: ${(e as Error).message}`);
}

const found = report!.differences;
if (!Array.isArray(found) || !found.length) cannot(`${reportPath} carries no differences array, so there is nothing to judge`);
for (const d of found) {
  if (typeof d?.key !== "string" || typeof d?.contentSha !== "string") {
    cannot(`${reportPath} holds a difference with no key/contentSha; this report cannot be re-judged`);
  }
}

const j = judgeExpectedDifferences(found!, expected!.differences ?? {}, expected!.classes ?? {});

process.stdout.write(`report:      ${reportPath}\n`);
process.stdout.write(`  lane ${report!.lane ?? "(none)"}, taken ${report!.takenAt ?? "(unknown)"}, its own verdict field says ${report!.verdict}\n`);
process.stdout.write(`declaration: ${expectedPath}\n`);
process.stdout.write(`  ${Object.keys(expected!.differences ?? {}).length} difference(s) declared by name, ${Object.keys(expected!.classes ?? {}).length} class(es)\n`);
process.stdout.write(`differences judged: ${found!.length}\n\n`);
for (const line of j.lines) process.stdout.write(`${line}\n`);
process.stdout.write(
  `\nundeclared ${j.unexpected.length}, stale ${j.stale.length}, changed ${j.changed.length}, unhashed ${j.unhashed.length}, ` +
    `classes moved ${j.classesChanged.length}, classes stale ${j.classesStale.length}\n`,
);
for (const c of j.classesChanged) {
  process.stdout.write(
    `  CLASS MOVED ${c.name}: recorded ${c.recordedMembers} member(s) sha ${c.recordedSha.slice(0, 16)}…, found ${c.foundMembers} sha ${c.foundSha.slice(0, 16)}…\n`,
  );
}
for (const n of j.classesStale) process.stdout.write(`  CLASS CLAIMS NOTHING ${n}\n`);
for (const d of j.unexpected.slice(0, 40)) process.stdout.write(`  UNDECLARED ${d.key}\n`);

// The declaration carries `needsReviewer` on a class an owner has not signed; the comparator's
// report does not surface it (see this lane's README). The judge does not read it either - it is
// printed here so a reader of THIS output cannot mistake a clean judgement for a signed-off one.
const unsigned = Object.entries(expected!.classes ?? {}).filter(([, c]) => (c as { needsReviewer?: boolean }).needsReviewer);
process.stdout.write(
  `\nneedsReviewer: ${unsigned.length} of ${Object.keys(expected!.classes ?? {}).length} class(es) are declared NOT YET SIGNED OFF by an owner. ` +
    `A clean judgement here means the measurements match the declarations, NOT that the declarations are accepted.\n`,
);

process.stdout.write(`\nREJUDGE verdict: ${j.ok ? "CLEAN" : "NOT CLEAN"}\nexit code: ${j.ok ? 0 : 1}\n`);
process.exit(j.ok ? 0 : 1);
