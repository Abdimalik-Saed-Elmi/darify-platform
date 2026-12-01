#!/usr/bin/env node
/*
 * M2 lane `m2-settings` - DID COMPARATOR RUN 2 REACH RUN 1's JUDGEMENT, IN FULL?
 *
 * Reads the two reports' OWN FIELDS (never their human output) and requires them to be EQUAL in:
 *
 *   1. verdict, lane and coverage (ok, unplanned, foreign, comparisons);
 *   2. every judgement list by name: unexpected, stale, changed, unhashed, classesChanged,
 *      classesStale, and the declared class names with their member counts;
 *   3. every per-request answer: route, request name, both HTTP statuses, difference count;
 *   4. the stale normalisation rules;
 *   5. every difference, key -> contentSha.
 *
 * TIGHTENED (1 December 2026). The first version of this check ignored 8 declared-volatile classes,
 * because main's comparator could not mask them and their judgement was a coin toss (a /health
 * timestamp once landed in the same millisecond on both sides). With `mask-volatile` on main those
 * 8 values are masked on both sides before comparison (rules-m2-settings.ts, each measured by
 * measure-volatile-settings.mjs), so nothing is left to ignore and this check ignores nothing.
 *
 *   node same-judgement-settings.mjs <run1-report.json> <run2-report.json>
 *   exit 0 = the two judgements are equal in all five; 1 = not; 2 = cannot answer.
 */
import fs from "node:fs";

const [p1, p2] = process.argv.slice(2);
const cannot = (m) => {
  console.log(`SAME-JUDGEMENT CANNOT ANSWER: ${m}`);
  process.exit(2);
};
if (!p1 || !p2) cannot("usage: same-judgement-settings.mjs <run1-report.json> <run2-report.json>");
let r1, r2;
try {
  r1 = JSON.parse(fs.readFileSync(p1, "utf8"));
  r2 = JSON.parse(fs.readFileSync(p2, "utf8"));
} catch (e) {
  cannot(e.message);
}
for (const [n, r] of [["run 1", r1], ["run 2", r2]])
  if (!r.judgement || !r.coverage || !r.verdict || !Array.isArray(r.differences) || !Array.isArray(r.perRequest))
    cannot(`${n} report has no verdict/judgement/coverage/differences/perRequest`);

const bad = [];
const same = (label, a, b) => {
  const A = JSON.stringify(a);
  const B = JSON.stringify(b);
  const ok = A === B;
  console.log(`${ok ? "same " : "DIFF "} ${label}${ok ? "" : `\n        run 1: ${A}\n        run 2: ${B}`}`);
  if (!ok) bad.push(label);
};
const names = (xs, f) => (xs || []).map(f).sort();

same("verdict", r1.verdict, r2.verdict);
same("lane", r1.lane, r2.lane);
same("coverage", r1.coverage, r2.coverage);
same("judgement.unexpected (keys)", names(r1.judgement.unexpected, (d) => d.key), names(r2.judgement.unexpected, (d) => d.key));
same("judgement.stale", names(r1.judgement.stale, String), names(r2.judgement.stale, String));
same("judgement.changed (keys)", names(r1.judgement.changed, (d) => d.key), names(r2.judgement.changed, (d) => d.key));
same("judgement.unhashed", names(r1.judgement.unhashed, String), names(r2.judgement.unhashed, String));
same("judgement.classesChanged (names)", names(r1.judgement.classesChanged, (c) => c.name), names(r2.judgement.classesChanged, (c) => c.name));
same("judgement.classesStale", names(r1.judgement.classesStale, String), names(r2.judgement.classesStale, String));
const declared = (r) => Object.entries(r.judgement.classesDeclared || {}).map(([k, v]) => `${k} (${v.members})`).sort();
same("judgement.classesDeclared (names, members)", declared(r1), declared(r2));
const answers = (r) => r.perRequest.map((p) => `${p.route} | ${p.name} | ${p.status.join("/")} | ${p.differences}`);
same("perRequest (route, name, statuses, difference count)", answers(r1), answers(r2));
same("staleNormalisationRules", r1.staleNormalisationRules, r2.staleNormalisationRules);
const shas = (r) => Object.fromEntries(r.differences.map((d) => [d.key, d.contentSha]).sort(([a], [b]) => a.localeCompare(b)));
same(`differences, key -> contentSha (${r1.differences.length} in run 1)`, shas(r1), shas(r2));

console.log(bad.length ? `\nSAME-JUDGEMENT FAIL: ${bad.join("; ")}` : `\nSAME-JUDGEMENT PASS: run 2 reached run 1's judgement (${r1.verdict}) in full.`);
process.exit(bad.length ? 1 : 0);
