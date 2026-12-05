#!/usr/bin/env node
/*
 * TICKET 78 - THE ROUND-TRIP JUDGE. prove-backfill-roundtrip.sh captures every step's exit code;
 * this is the judgement no single step can make for itself, because each one is a statement about
 * TWO of the reports.
 *
 * It is a pure function of the committed JSON reports in the proof's own output directory, and its
 * verdict is its exit code: 0 every claim holds, 1 one does not, 2 it could not answer. Nothing is
 * grepped from prose, and no figure here is retyped from a terminal.
 *
 *   node scripts/m2/judge-backfill-roundtrip.mjs <outdir-of-prove-backfill-roundtrip>
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) { console.error("usage: <outdir>"); process.exit(2); }
const read = (f) => { const p = join(dir, f); if (!existsSync(p)) { console.error(`JUDGE CANNOT ANSWER: no ${f}`); process.exit(2); } return JSON.parse(readFileSync(p, "utf8")); };

const auditBefore = read("01-audit-before.json");
const dry = read("03-dry-run.json");
const dryNeutral = read("05-dry-run-wrote-nothing.json");
const run1 = read("06-journal-run1.json");
const run2 = read("07-journal-run2.json");
const auditAfter = read("08-audit-after.json");
const untouched = read("10-untouched-verdict.json");
const armsAfter = read("11-arms-after.json");
const down = read("12-down.json");
const shaBefore = read("02-sha-before.json");
const shaAfterDown = read("13-sha-after-down.json");
const auditAfterDown = read("14-audit-after-down.json");
const armsBefore = read("15-arms-before.json");
const helperAfter = read("11b-helper-arms-after.json");
const helperBefore = read("15b-helper-arms-before.json");
const gateGreen = read("11c-gate-green.json");
const gateRed = read("15c-gate-red.json");

const siteKey = (a) => [...a.ragged, ...a.absentEverywhere].map((x) => `${x.site}:${x.missing}/${x.total}`).sort().join("|");
const scopeDocs = auditBefore.raggedDocuments + auditBefore.absentFromEveryDocumentDocuments;
const scopeSites = auditBefore.raggedSites + auditBefore.absentFromEveryDocumentSites;
const shaDiff = [...new Set([...Object.keys(shaBefore.collection), ...Object.keys(shaAfterDown.collection)])]
  .filter((n) => {
    const b = shaBefore.collection[n], a = shaAfterDown.collection[n];
    return !b || !a || b.sha256 !== a.sha256 || b.documents !== a.documents;
  });

const claims = [
  ["the audit completed", auditBefore.verdict === "AUDIT COMPLETE"],
  /*
   * NON-VACUITY, FIRST, AND THIS CLAIM EXISTS BECAUSE THIS JUDGE PRODUCED THE FAILURE IT GUARDS.
   *
   * On 5 December, once sukaan_b23_test was normalised, a run of this proof whose ragged-state
   * rebuild had silently not happened reported TWELVE CLAIMS HOLDING over a scope of ZERO sites:
   * "the backfill's scope IS the audit's own two arrays (0 sites)", "the apply wrote exactly that
   * count (0)", "A SECOND APPLY WROTE 0". Every one of them true, and all of them about nothing.
   * Only the fixture-state gate's claim - the one the owner had ruled into existence hours earlier
   * - caught it. That is the third time in this ticket that a pass about an empty measurement got
   * past a judge, after the EJSON backup's two, so the rule is now stated where the judging is:
   * a scope of zero is NOT PROVEN, whatever else holds.
   */
  ["the scope is not EMPTY - a proof over 0 sites proves nothing", scopeSites > 0 && scopeDocs > 0 && dry.scopeSites > 0],
  ["the apply actually wrote something", run1.writtenDocuments > 0],
  [`the backfill's scope IS the audit's own two arrays (${scopeSites} sites)`, dry.scopeSites === scopeSites && run1.scopeSites === scopeSites],
  [`the dry run names the audited document count (${scopeDocs})`, dry.wouldWriteDocuments === scopeDocs],
  ["the dry run WROTE NOTHING (sha256 of every collection unmoved)", dryNeutral.verdict === "AS CLAIMED" && dryNeutral.changedUnclaimed.length === 0],
  [`the apply wrote exactly that count (${scopeDocs})`, run1.verdict === "BACKFILL APPLIED" && run1.writtenDocuments === scopeDocs],
  ["every site's write count equalled its own absent count", run1.sites.every((s) => s.modified === s.absentBefore && s.absentAfter === 0)],
  ["A SECOND APPLY WROTE 0 (idempotent)", run2.verdict === "BACKFILL APPLIED" && run2.writtenDocuments === 0],
  ["after the backfill NO measured site is ragged or absent-everywhere", auditAfter.raggedSites === 0 && auditAfter.absentFromEveryDocumentSites === 0 && auditAfter.fullyPresent === auditAfter.measuredSites],
  ["only the collections the backfill claims changed", untouched.verdict === "AS CLAIMED"],
  ["the down script restored every write it journalled", down.verdict === "DOWN RESTORED" && down.restoredEveryWrite === true && down.unsetDocuments === run1.writtenDocuments],
  [`the ROUND TRIP is byte-identical across all ${Object.keys(shaBefore.collection).length} collections`, shaDiff.length === 0],
  ["the post-down audit is the pre-backfill audit, site for site", siteKey(auditAfterDown) === siteKey(auditBefore)],
  /*
   * THE REVIEW'S FINDING 4, promoted to a judged claim. The legacy probe models the PRE-FIX arms,
   * so it goes on reporting that the backfill BROKE one - which is the historical truth and is why
   * F16 was found. What nothing measured until now is THE HELPER AS IT STANDS: probe-helper-arms-
   * live.ts imports it and hands its where-clause to the real generated Prisma client, so this
   * claim moves with the helper and a restatement cannot make it pass.
   */
  ["the LIVE HELPER matches the SAME rows after the backfill as before, at every site",
    helperBefore.sites.length > 0 &&
    helperBefore.sites.length === helperAfter.sites.length &&
    helperBefore.sites.every((b) => { const a = helperAfter.sites.find((x) => x.site === b.site); return a && a.matched === b.matched && a.total === b.total; })],
  ["the live helper was measured through the real client on BOTH sides of the backfill",
    helperBefore.verdict === "HELPER ARMS MEASURED" && helperAfter.verdict === "HELPER ARMS MEASURED" && helperBefore.engine === "mongodb"],
  /* The fixture-state gate, judged on the same copy, in both directions. */
  ["the fixture gate is GREEN after the backfill and RED once the down script has run",
    gateGreen.verdict === "FIXTURE NORMALISED" && gateGreen.raggedSites === 0 && gateGreen.absentFromEveryDocumentSites === 0 &&
    gateRed.verdict === "FIXTURE NOT NORMALISED" && gateRed.raggedSites + gateRed.absentFromEveryDocumentSites === scopeSites],
];

/* Not a pass/fail claim - the measurement the ticket's premise has to be read against. */
const armMoves = armsBefore.sites.map((b) => {
  const a = armsAfter.sites.find((x) => x.site === b.site);
  return { site: b.site, helper: b.helper, before: { mongo: b.mongoArmMatches, postgres: b.postgresArmMatches, agree: b.enginesAgree }, after: { mongo: a.mongoArmMatches, postgres: a.postgresArmMatches, agree: a.enginesAgree }, callers: b.callers };
});
const fixed = armMoves.filter((m) => !m.before.agree && m.after.agree);
const broken = armMoves.filter((m) => m.before.agree && !m.after.agree);

const failed = claims.filter(([, ok]) => !ok);
const report = {
  verdict: failed.length ? "ROUND TRIP NOT PROVEN" : "ROUND TRIP PROVEN",
  dir,
  claims: claims.map(([claim, ok]) => ({ claim, holds: ok })),
  roundTripCollectionsDiffering: shaDiff,
  /* NAMED for what they are: a measurement of the arms AS THEY WERE, which is the F16 record. The
   * helper as it stands is the `liveHelper` block below, and the claims above judge THAT. */
  legacyArmsTheBackfillFIXED: fixed,
  legacyArmsTheBackfillBROKE_beforeTheF16Fix: broken,
  legacyArms: armMoves,
  liveHelper: {
    note: "imported from @/utils/mongo-filters and run through the real generated Prisma client; no arm shape is restated here",
    before: helperBefore.sites,
    after: helperAfter.sites,
    movedUnderTheBackfill: helperBefore.sites
      .map((b) => ({ site: b.site, helper: b.helper, before: b.matched, after: (helperAfter.sites.find((x) => x.site === b.site) ?? {}).matched }))
      .filter((m) => m.before !== m.after),
  },
  fixtureGate: { afterTheBackfill: gateGreen.verdict, afterTheDownScript: gateRed.verdict },
};
writeFileSync(join(dir, "16-judge.json"), JSON.stringify(report, null, 1));
for (const [claim, ok] of claims) console.log(`  ${ok ? "HOLDS    " : "DOES NOT "} ${claim}`);
console.log(`  LEGACY arms (pre-fix model) the backfill FIXED: ${fixed.map((m) => m.site).join(", ") || "(none)"}`);
console.log(`  LEGACY arms (pre-fix model) the backfill BROKE: ${broken.map((m) => m.site).join(", ") || "(none)"}  <- cause F16, fixed in utils/mongo-filters.ts`);
console.log(`  THE LIVE HELPER moved at: ${report.liveHelper.movedUnderTheBackfill.map((m) => `${m.site} ${m.before}->${m.after}`).join(", ") || "(nowhere - every site matches the same rows)"}`);
console.log(`  the fixture gate: ${report.fixtureGate.afterTheBackfill} after the backfill, ${report.fixtureGate.afterTheDownScript} after the down script`);
console.error(`${report.verdict}: ${claims.length - failed.length} of ${claims.length} claims hold`);
process.exit(failed.length ? 1 : 0);
