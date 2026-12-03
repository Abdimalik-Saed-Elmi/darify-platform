// M2 financial-manager unpark (3 Dec 2026): WHY did the 39 declared /invoices classes move?
//
// The port66 follow-up parked this lane with "39 declared /invoices classes MOVED - re-pinning is a
// reviewer's verdict" and a hypothesis: step 0's #33 backfills (+2 open Mandates on sukaan_b23_test)
// changed fee/invoice content. This script MEASURES that hypothesis against the four committed
// comparator reports that exist for this lane, before any pin is touched:
//
//   PIN    docs/docs/findings/M2-coverage-artifacts-0018/m2-financial-manager-comparator-report.json
//          (PASS, 25 Nov 18:33Z - the run the declared membersSha values were recorded from; this
//          script re-derives every declared pin from it, so the source of the pins is proved, not assumed)
//   NOV26  the control retake's run-2 report on origin/m2-financial-manager-retake-0818
//          (FAIL, 26 Nov, BEFORE the backfill - passed in as a file; extract it with
//          `git show <ref>:docs/docs/findings/M2-financial-manager-retake-0818/m2-financial-manager-retake-run2-comparator-report.json`)
//   PASSA  docs/docs/findings/M2-port66-followup-1202/financial-manager/pass-a/comparator-report-run1.json
//          (FAIL, 2 Dec, AFTER the backfill)
//   PASSB  docs/docs/findings/M2-port66-followup-1202/financial-manager/pass-b/comparator-report-run1.json
//          (FAIL, 2 Dec, AFTER the backfill)
//
// WHAT THIS SCRIPT DOES AND DOES NOT COMPARE (PR #53 review, fix 6a). Four reports go in, but the
// content-stability comparison spans THREE BUILDS - NOV26, PASSA and PASSB (the field is named
// `stableAcrossNov26PassAPassB` for that reason); PIN is the 25-Nov pin SOURCE, re-derived, not a
// stability arm. This lane's own record run is a FOURTH build and this script never sees it: its
// agreement is evidenced by the re-recorded declaration's own per-class membersSha (43 of 44 identical
// to pass-b's content) and by pass-a/pass-b/pass-c judging green against those pins - NOT here. Any
// "four builds agree" wording belongs to that evidence, not to this script's output.
//
// Usage: node measure-moved-classes-financial-manager.mjs <nov26-report.json> [--report=out.json]
//
// Verdict (exit code): 0 = every moved class is traced by the measurements below and the backfill
// hypothesis is answered either way; 1 = some class moved in a way these reports do not account for.
import fs from "node:fs";
import crypto from "node:crypto";

const args = process.argv.slice(2);
const nov26Path = args.find((a) => !a.startsWith("--"));
const reportPath = (args.find((a) => a.startsWith("--report=")) ?? "").slice("--report=".length);
if (!nov26Path) {
  console.error("usage: node measure-moved-classes-financial-manager.mjs <nov26-report.json> [--report=out.json]");
  process.exit(2);
}

const ROOT = new URL("../../../../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const PIN = read(`${ROOT}docs/docs/findings/M2-coverage-artifacts-0018/m2-financial-manager-comparator-report.json`);
const NOV26 = read(nov26Path);
const PASSA = read(`${ROOT}docs/docs/findings/M2-port66-followup-1202/financial-manager/pass-a/comparator-report-run1.json`);
const PASSB = read(`${ROOT}docs/docs/findings/M2-port66-followup-1202/financial-manager/pass-b/comparator-report-run1.json`);
// The declaration AS THE FOLLOW-UP LEFT IT (the parked pins) - a committed copy, not the working
// tree's file, because the unpark re-pins the working tree's copy; the measurement is about the OLD pins.
const DECL = read(`${ROOT}docs/docs/findings/M2-financial-manager-unpark-1203/parked-declaration.json`);

const sha256OfLines = (lines) => crypto.createHash("sha256").update([...lines].sort().join("\n")).digest("hex");
const normalisePointer = (p) => p.replace(/\/\d+(?=\/|$)/g, "/[]");
const classesOf = (rep) => {
  const by = new Map();
  for (const d of rep.differences) {
    const route = d.key.split(" | ")[0];
    const cls = `${route} ${normalisePointer(d.pointer)}`;
    if (!by.has(cls)) by.set(cls, new Map());
    by.get(cls).set(d.key, d);
  }
  return by;
};
const shaOf = (members) => sha256OfLines([...members.values()].map((m) => `${m.key}|${m.contentSha}`));
const cPIN = classesOf(PIN), cNOV = classesOf(NOV26), cA = classesOf(PASSA), cB = classesOf(PASSB);

// 1. Every declared pin recomputes from the 25-Nov PASS report, or the pins' source is not this report.
let pinProved = 0, pinFailed = [];
for (const [name, cls] of Object.entries(DECL.classes)) {
  const m = cPIN.get(name);
  if (m && shaOf(m) === cls.membersSha) pinProved++;
  else pinFailed.push(name);
}

// 2. The moved classes, per the follow-up's own pass-b judgement (the report's own channel).
const moved = PASSB.judgement.classesChanged.map((c) => c.name);

// 3. Per class: is the found content the same BEFORE the backfill (26 Nov) as AFTER it (pass-a, pass-b)?
const seteq = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && [...a].sort().join("\u0000") === [...b].sort().join("\u0000");
const rows = [];
for (const name of moved) {
  const nov = cNOV.get(name), a = cA.get(name), b = cB.get(name);
  const sNov = nov ? shaOf(nov) : "(absent)", sA = a ? shaOf(a) : "(absent)", sB = b ? shaOf(b) : "(absent)";
  const stableSinceNov26 = sNov === sA && sA === sB;
  const row = { class: name, membersPinned: DECL.classes[name]?.members ?? null, membersNov26: nov?.size ?? 0, membersNow: b?.size ?? 0, stableAcrossNov26PassAPassB: stableSinceNov26 };
  if (stableSinceNov26) {
    row.cause = "NOT THE BACKFILL: byte-identical member content on 26 Nov (pre-backfill) and in pass-a and pass-b (post-backfill). The move happened between the 25-Nov PASS build and the 26-Nov control build - the one re-deal of PostgreSQL's invoiceDate tie order the control named (M2-financial-manager-retake-0818: 'the two engines break the ties differently', 24 shrank / 12 grew) - and three independent from-nothing builds since agree byte for byte.";
  } else {
    // The (order) class: compare each member's two sequences AS SETS across the four reports.
    // The BACKFILL test is 26 Nov (pre) vs pass-a/pass-b (post): same id sets = the backfill moved no row.
    // Pin-time sets MAY differ on the members whose list is cut by skip/take: which rows land on a page
    // is itself a function of the tie order the 25-Nov -> 26-Nov re-deal changed - the same single cause
    // as the index-keyed classes. An uncut member's sets must hold even against the pin.
    const perMember = [];
    for (const [key, d] of b ?? new Map()) {
      const o = (cPIN.get(name) ?? new Map()).get(key), n = (nov ?? new Map()).get(key), pa = (a ?? new Map()).get(key);
      perMember.push({
        member: key.split(" | ")[1],
        sameIdSetsPinVsNow: !!o && seteq(o.left, d.left) && seteq(o.right, d.right),
        sameIdSetsNov26VsNow: !!n && seteq(n.left, d.left) && seteq(n.right, d.right),
        sameIdSetsPassAVsPassB: !!pa && seteq(pa.left, d.left) && seteq(pa.right, d.right),
        samePermutationPassAVsPassB: !!pa && JSON.stringify(pa.left) === JSON.stringify(d.left) && JSON.stringify(pa.right) === JSON.stringify(d.right),
      });
    }
    const backfillMovedNoRow = perMember.every((m) => m.sameIdSetsNov26VsNow && m.sameIdSetsPassAVsPassB);
    const permutationUnstable = perMember.some((m) => !m.samePermutationPassAVsPassB);
    row.perMember = perMember;
    row.cause = backfillMovedNoRow
      ? `NOT THE BACKFILL${permutationUnstable ? ", AND NOT PINNABLE" : ""}: every member's two id sequences hold the SAME ids on 26 Nov (pre-backfill) and in pass-a and pass-b (post-backfill), so the backfill moved no row into or out of any list. Where the pin-time sets differ the member is a skip/take-cut page, whose composition is itself the tie order the 25-Nov -> 26-Nov re-deal changed - the same single cause as the index-keyed classes.${permutationUnstable ? " The PostgreSQL-side permutation differs even between pass-a and pass-b, two same-day post-backfill builds of byte-identical data, so a membersSha over it is unpinnable by construction; ticket 58's tiesBy is the house answer." : ""}`
      : "UNEXPLAINED BY THESE REPORTS - stop on this class.";
    row.traced = backfillMovedNoRow;
  }
  rows.push(row);
}
const untraced = rows.filter((r) => r.cause.startsWith("UNEXPLAINED"));

const out = {
  gate: "measure-moved-classes-financial-manager",
  pinsRecomputedFrom25NovPassReport: { proved: pinProved, of: Object.keys(DECL.classes).length, failed: pinFailed },
  movedClasses: moved.length,
  stableSinceNov26: rows.filter((r) => r.stableAcrossNov26PassAPassB).length,
  // A verdict is never a literal: this field is the measurement's own conclusion, so it says REJECTED only
  // when every moved class was in fact traced (untraced.length === 0). One UNEXPLAINED class and the
  // hypothesis is NOT DISPROVED - the same condition the exit code below judges on (PR #53 review, fix 6b).
  backfillHypothesis:
    untraced.length === 0
      ? "REJECTED: the backfill ran 2 Dec; the member content of every stable moved class was already at its current value on 26 Nov, and the one unstable class holds the same id sets before and after it."
      : `NOT DISPROVED: ${untraced.length} moved class(es) are UNEXPLAINED BY THESE REPORTS (${untraced.map((r) => r.class).join(", ")}), so these reports do not rule the backfill out - stop on them.`,
  untraced: untraced.map((r) => r.class),
  rows,
};
if (reportPath) fs.writeFileSync(reportPath, `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify({ ...out, rows: undefined }, null, 2));
console.log(`\n${moved.length} moved class(es): ${rows.length - untraced.length} traced, ${untraced.length} untraced.`);
process.exit(untraced.length === 0 && pinFailed.length === 0 ? 0 : 1);
