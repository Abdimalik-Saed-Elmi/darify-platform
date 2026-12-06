#!/usr/bin/env node
/*
 * Ticket 92 - WHY THE 33 admin/units CLASSES MOVED IN THE POST-BACKFILL WAVE, measured from the
 * comparator's own report. For every class the wave named in judgement.classesChanged it checks the
 * FOUND membersSha against the membersSha the SAME class carried BEFORE ticket 69 re-recorded the
 * file on a planted build (ticket 69's building-less Unit at index 0 of the list on both engines).
 *
 *   node scripts/m2/measure-92-units-moved-shas.mjs --report=<wave comparator-report-run1.json>
 *        --before-t69=<expected-differences-core-admin.json at 1b5af73a^> --now=<the file as committed>
 *
 * Exit 0: EVERY moved class's found sha and member count equal its pre-ticket-69 pin, i.e. the wave
 * built the lane WITHOUT the plant and nothing else moved. Exit 1: at least one does not (the cause is
 * something else and this measurement does not explain it). Exit 2: could not answer.
 */
import fs from "node:fs";
const arg = (n) => (process.argv.find((a) => a.startsWith(`--${n}=`)) || "").split("=").slice(1).join("=");
const cannot = (m) => { console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: m })); process.exit(2); };
const read = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { return cannot(`cannot read ${p}: ${e.message}`); } };
const report = read(arg("report") || cannot("--report missing"));
const before = read(arg("before-t69") || cannot("--before-t69 missing")).classes;
const now = read(arg("now") || cannot("--now missing")).classes;
const moved = report.judgement?.classesChanged;
if (!Array.isArray(moved) || moved.length === 0) cannot("the report names no moved class");
const rows = moved.map((c) => {
  const b = before[c.name];
  const n = now[c.name];
  return {
    name: c.name,
    recordedShaNow: n?.membersSha ?? null,
    recordedMatchesReport: n?.membersSha === c.recordedSha,
    foundSha: c.foundSha,
    preTicket69Sha: b?.membersSha ?? null,
    foundEqualsPreTicket69: !!b && b.membersSha === c.foundSha,
    foundMembers: c.foundMembers,
    preTicket69Members: b?.members ?? null,
    membersEqual: !!b && b.members === c.foundMembers,
  };
});
const routes = [...new Set(moved.map((c) => c.name.split(" ").slice(0, 2).join(" ")))];
const ok = rows.every((r) => r.foundEqualsPreTicket69 && r.membersEqual && r.recordedMatchesReport);
const out = {
  verdict: ok ? "EXPLAINED" : "NOT-EXPLAINED",
  claim: "every class the wave reported moved now carries EXACTLY the membersSha and member count it was pinned to before ticket 69 re-recorded on a planted build",
  movedClasses: rows.length,
  routes,
  foundEqualsPreTicket69: rows.filter((r) => r.foundEqualsPreTicket69).length,
  membersEqual: rows.filter((r) => r.membersEqual).length,
  rows,
};
console.log(JSON.stringify(out, null, 2));
process.exit(ok ? 0 : 1);
