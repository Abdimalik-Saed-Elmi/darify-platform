#!/usr/bin/env node
/*
 * M2 lane `m2-settings` - DID COMPARATOR RUN 2 REACH RUN 1's JUDGEMENT, AND IS THE FAIL ONLY THE
 * VOLATILE CLASSES?
 *
 * A PASS run twice is proved stable by both runs answering PASS. This lane's answer is FAIL, and two
 * FAILs can fail for different reasons, so "both said FAIL" proves nothing. This reads the two
 * reports' OWN FIELDS (never their human output) and requires:
 *
 *   1. the same verdict, the same lane, and the same coverage (ok, unplanned, foreign, comparisons);
 *   2. the same judgement BY NAME in every list - unexpected, stale, changed, unhashed,
 *      classesChanged, classesStale, and the declared class names with their member counts -
 *      EXCLUDING the declared-volatile classes, which are reported per run under item 5;
 *   3. the same per-request answers: route, request name, both HTTP statuses, and the count of
 *      NON-volatile differences;
 *   4. the same stale normalisation rules;
 *   5. THE EXTENT OF THE FAIL: in BOTH runs, every class reported as moved OR stale is one that
 *      difference-reasons-settings.json declares under a rule whose name starts "VOLATILE"; and every
 *      difference on any OTHER pointer has the SAME contentSha in both runs. So the FAIL is shown to
 *      be the volatile classes and nothing else, by measurement rather than by reading the log.
 *
 * WHY THE VOLATILE CLASSES ARE EXCLUDED FROM 2 AND 3 (found by this lane's own run from nothing,
 * 1 December 2026): a volatile value can by chance be EQUAL on the two sides. In run 1 both sides'
 * /health `timestamp` landed in the same millisecond, so that class was STALE in run 1 and MOVED in
 * run 2. Under main's comparator the judgement of a volatile class is itself a coin toss, and
 * requiring it to repeat would fail this check on chance rather than on the databases. Every
 * volatile class is still printed per run, and item 5 still fails if anything that is NOT declared
 * volatile moves, goes stale, or changes content.
 *
 *   node same-judgement-settings.mjs <run1-report.json> <run2-report.json>
 *   exit 0 = same judgement outside the volatile classes, and every moved/stale class is volatile;
 *   1 = not; 2 = cannot answer.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const [p1, p2] = process.argv.slice(2);
const cannot = (m) => {
  console.log(`SAME-JUDGEMENT CANNOT ANSWER: ${m}`);
  process.exit(2);
};
if (!p1 || !p2) cannot("usage: same-judgement-settings.mjs <run1-report.json> <run2-report.json>");
let r1, r2, reasons;
try {
  r1 = JSON.parse(fs.readFileSync(p1, "utf8"));
  r2 = JSON.parse(fs.readFileSync(p2, "utf8"));
  reasons = JSON.parse(fs.readFileSync(path.join(HERE, "difference-reasons-settings.json"), "utf8"));
} catch (e) {
  cannot(e.message);
}
for (const [n, r] of [["run 1", r1], ["run 2", r2]])
  if (!r.judgement || !r.coverage || !r.verdict || !Array.isArray(r.differences) || !Array.isArray(r.perRequest))
    cannot(`${n} report has no verdict/judgement/coverage/differences/perRequest`);

const volatile = new Set();
for (const rule of reasons.rules) {
  if (!String(rule.name).startsWith("VOLATILE")) continue;
  for (const p of rule.pointers ?? [rule.pointer]) volatile.add(`GET ${rule.route} ${p}`);
}
if (!volatile.size) cannot("difference-reasons-settings.json declares no VOLATILE rule");
const isVolatileDiff = (d) => volatile.has(`${d.key.split(" | ")[0]} ${d.pointer}`);
const nv = (xs) => xs.filter((n) => !volatile.has(n));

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
same("judgement.classesChanged (names, non-volatile)", nv(names(r1.judgement.classesChanged, (c) => c.name)), nv(names(r2.judgement.classesChanged, (c) => c.name)));
same("judgement.classesStale (non-volatile)", nv(names(r1.judgement.classesStale, String)), nv(names(r2.judgement.classesStale, String)));
const declared = (r) =>
  Object.entries(r.judgement.classesDeclared || {})
    .filter(([k]) => !volatile.has(k))
    .map(([k, v]) => `${k} (${v.members})`)
    .sort();
same("judgement.classesDeclared (names, members, non-volatile)", declared(r1), declared(r2));
const answers = (r) =>
  r.perRequest.map((p) => {
    const mine = r.differences.filter((d) => d.key.startsWith(`GET ${p.route} | ${p.name} | `) && !isVolatileDiff(d)).length;
    return `${p.route} | ${p.name} | ${p.status.join("/")} | ${mine} non-volatile difference(s)`;
  });
same("perRequest (route, name, statuses, non-volatile difference count)", answers(r1), answers(r2));
same("staleNormalisationRules", r1.staleNormalisationRules, r2.staleNormalisationRules);

// ---- 5. the extent of the FAIL ---------------------------------------------------------------
console.log(`\nvolatile class names declared in difference-reasons-settings.json: ${volatile.size}`);
for (const [n, r] of [["run 1", r1], ["run 2", r2]]) {
  const moved = r.judgement.classesChanged.map((c) => c.name);
  const stale = r.judgement.classesStale.map(String);
  const notVolatile = [...moved, ...stale].filter((m) => !volatile.has(m));
  const staleV = stale.filter((m) => volatile.has(m));
  console.log(
    `${n}: ${moved.length} class(es) moved, ${stale.length} stale; ` +
      `volatile moved ${moved.filter((m) => volatile.has(m)).length}, volatile stale ${staleV.length}` +
      ` (equal on both sides by chance: ${staleV.join(", ") || "none"}); NOT volatile ${notVolatile.length}`,
  );
  for (const m of notVolatile) console.log(`        NOT VOLATILE AND MOVED OR STALE: ${m}`);
  if (notVolatile.length) bad.push(`${n}: a non-volatile class moved or went stale`);
}
const stableShas = (r) =>
  Object.fromEntries(
    r.differences
      .filter((d) => !isVolatileDiff(d))
      .map((d) => [d.key, d.contentSha])
      .sort(([a], [b]) => a.localeCompare(b)),
  );
const s1 = stableShas(r1);
same(`non-volatile differences, key -> contentSha (${Object.keys(s1).length} in run 1)`, s1, stableShas(r2));

console.log(
  bad.length
    ? `\nSAME-JUDGEMENT FAIL: ${bad.join("; ")}`
    : `\nSAME-JUDGEMENT PASS: run 2 reached run 1's judgement (${r1.verdict}) on everything not declared volatile, and every moved or stale class is a declared volatile one.`,
);
process.exit(bad.length ? 1 : 0);
