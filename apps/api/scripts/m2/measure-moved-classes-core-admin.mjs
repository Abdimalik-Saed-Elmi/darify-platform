#!/usr/bin/env node
/*
 * TICKET 69: WHICH DECLARED CLASSES MOVED UNDER THE PLANT, AND WHY - measured, not waved through.
 *
 * Ticket 69's acceptance criteria require the m2-core-admin lane's moved declared classes to be
 * "re-recorded with their members measured". The re-record itself (run.ts --record on a planted
 * from-nothing build) rewrote every class's membersSha; this script says exactly which ones moved,
 * by how much, on which route, and re-derives the new pins FROM THE COMMITTED PASS REPORTS so the
 * declaration's numbers are proved against a run rather than believed.
 *
 *   node scripts/m2/measure-moved-classes-core-admin.mjs \
 *     --before=<expected-differences-core-admin.json as it is on main> \
 *     --after=apps/api/scripts/m2/expected-differences-core-admin.json \
 *     --report=<run1 comparator report> --report=<run2 comparator report> \
 *     [--json=out.json]
 *
 * WHAT IT ASSERTS (and the exit code is the verdict):
 *   1. the class SET did not change: no class added, none retired;
 *   2. every class's member COUNT is unchanged - the plant adds a 49th Unit but contributes no
 *      difference of its own, so a class can only move by its existing members' content;
 *   3. every AFTER membersSha is re-derivable from the committed run-1 report, by the comparator's
 *      own rule (sha256 over "<difference key>|<contentSha>" lines, in the order the run found
 *      them), and run 2 derives the same value - the two from-nothing PASS builds agree;
 *   4. no member key names the planted Unit, which is what makes "same size, different content"
 *      the whole story: the planted row is identical on both engines, so it is never a difference,
 *      it only shifts the rows that already differed.
 *
 * 0 = all four hold and the moves are measured; 1 = one does not, and it is named; 2 = cannot answer.
 */
import fs from "node:fs";
import crypto from "node:crypto";

const args = process.argv.slice(2);
const val = (name) => (args.find((a) => a.startsWith(`--${name}=`)) ?? "").slice(name.length + 3);
const all = (name) => args.filter((a) => a.startsWith(`--${name}=`)).map((a) => a.slice(name.length + 3));
const cannot = (m) => { console.error(`MEASURE-MOVED-CLASSES: ${m}`); process.exit(2); };

const beforePath = val("before") || cannot("--before=<expected-differences as on main> is required");
const afterPath = val("after") || cannot("--after=<expected-differences on this branch> is required");
const reportPaths = all("report");
if (!reportPaths.length) cannot("at least one --report=<comparator report> is required");
const jsonOut = val("json");

const read = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { cannot(`cannot read ${p}: ${e.message}`); } };
const before = read(beforePath), after = read(afterPath);
const reports = reportPaths.map((p) => ({ path: p, report: read(p) }));

// run.ts's own two rules, so a derived pin is the comparator's pin and not a lookalike.
const normalisePointer = (p) => p.replace(/\/\d+(?=\/|$)/g, "/[]");
// expected-differences-judge.ts:239 SORTS the lines before hashing, so a derivation that keeps the
// found order computes a different sha over the very same members. Measured the hard way: without
// the sort this script called 56 pins "not derivable" from the runs they were recorded on.
const sha256OfLines = (lines) => crypto.createHash("sha256").update([...lines].sort().join(String.fromCharCode(10))).digest("hex");

const derive = (report) => {
  const byClass = new Map();
  for (const d of report.differences ?? []) {
    const route = d.key.split(" | ")[0];
    const name = `${route} ${normalisePointer(d.pointer)}`;
    byClass.set(name, [...(byClass.get(name) ?? []), d]);
  }
  const out = new Map();
  for (const [name, members] of byClass) {
    out.set(name, { members: members.length, membersSha: sha256OfLines(members.map((m) => `${m.key}|${m.contentSha}`)), keys: members.map((m) => m.key) });
  }
  return out;
};
const derived = reports.map((r) => ({ path: r.path, verdict: r.report.verdict, lane: r.report.lane, classes: derive(r.report) }));

const problems = [];
const beforeKeys = Object.keys(before.classes ?? {}).sort();
const afterKeys = Object.keys(after.classes ?? {}).sort();
const added = afterKeys.filter((k) => !beforeKeys.includes(k));
const retired = beforeKeys.filter((k) => !afterKeys.includes(k));
if (added.length) problems.push(`${added.length} class(es) ADDED: ${added.join(" | ")}`);
if (retired.length) problems.push(`${retired.length} class(es) RETIRED: ${retired.join(" | ")}`);

const rows = [];
for (const name of afterKeys) {
  const b = before.classes[name], a = after.classes[name];
  const route = name.split(" ")[1];
  const pointer = name.split(" ").slice(2).join(" ");
  const row = {
    route, pointer,
    membersBefore: b ? b.members : null,
    membersAfter: a.members,
    membersShaBefore: b ? b.membersSha : null,
    membersShaAfter: a.membersSha,
    moved: b ? b.membersSha !== a.membersSha : null,
    memberCountChanged: b ? b.members !== a.members : null,
    derived: {},
  };
  if (row.memberCountChanged) problems.push(`${name}: member COUNT changed ${b.members} -> ${a.members}`);
  for (const d of derived) {
    const got = d.classes.get(name);
    row.derived[d.path] = got ? { members: got.members, membersSha: got.membersSha } : null;
    if (!got) { problems.push(`${name}: the report ${d.path} holds no such class, so the pin is not derivable from it`); continue; }
    if (got.membersSha !== a.membersSha) problems.push(`${name}: declared membersSha ${a.membersSha.slice(0, 12)} is NOT what ${d.path} derives (${got.membersSha.slice(0, 12)})`);
    const planted = got.keys.filter((k) => k.includes("T68-NO-BUILDING"));
    if (planted.length) problems.push(`${name}: ${planted.length} member(s) name the planted Unit: ${planted[0]}`);
  }
  rows.push(row);
}

const moved = rows.filter((r) => r.moved === true);
const still = rows.filter((r) => r.moved === false);
const routesOfMoved = [...new Set(moved.map((r) => r.route))];

const out = {
  measuredAt: new Date().toISOString(),
  lane: "m2-core-admin",
  before: beforePath, after: afterPath,
  reports: derived.map((d) => ({ path: d.path, verdict: d.verdict, lane: d.lane, classes: d.classes.size })),
  classes: { before: beforeKeys.length, after: afterKeys.length, added: added.length, retired: retired.length, moved: moved.length, unchanged: still.length },
  memberCountsChanged: rows.filter((r) => r.memberCountChanged).length,
  routesOfMovedClasses: routesOfMoved,
  membersOfMovedClasses: moved.reduce((n, r) => n + r.membersAfter, 0),
  verdict: problems.length ? "FAIL" : "PASS",
  problems,
  perClass: rows,
};
if (jsonOut) fs.writeFileSync(jsonOut, `${JSON.stringify(out, null, 2)}\n`);

console.log(`classes: ${afterKeys.length} (before ${beforeKeys.length}), added ${added.length}, retired ${retired.length}, MOVED ${moved.length}, unchanged ${still.length}`);
console.log(`member counts changed: ${out.memberCountsChanged}`);
console.log(`routes carrying a moved class: ${routesOfMoved.join(" | ") || "(none)"}`);
console.log(`members inside the moved classes: ${out.membersOfMovedClasses}`);
for (const r of moved) console.log(`  MOVED  ${r.membersBefore} -> ${r.membersAfter} members  ${r.membersShaBefore.slice(0, 12)} -> ${r.membersShaAfter.slice(0, 12)}  ${r.route} ${r.pointer}`);
for (const d of derived) console.log(`derived from ${d.path} (verdict ${d.verdict}): ${d.classes.size} class(es)`);
if (problems.length) { for (const p of problems) console.log(`PROBLEM: ${p}`); console.error(`MEASURE-MOVED-CLASSES: ${problems.length} problem(s)`); process.exit(1); }
console.log("every declared pin is re-derivable from both committed PASS reports; no class added, none retired, no member count changed, and no member names the planted Unit");
process.exit(0);
