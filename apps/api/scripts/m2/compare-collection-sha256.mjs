#!/usr/bin/env node
/*
 * TICKET 78 — the judge over two sha256-collections.mjs reports.
 *
 *   node scripts/m2/compare-collection-sha256.mjs <before.json> <after.json> <claimed-sites.json> [out.json]
 *
 * `claimed-sites.json` is the backfill's own journal (or dry-run report). The collections it names
 * are the ones the backfill CLAIMS to touch; every other collection must be byte-identical.
 * A changed hash on an unclaimed collection is exit 1. A claimed collection whose hash did NOT
 * change is also exit 1 — a backfill that claimed a collection and changed nothing in it means the
 * journal and the data disagree.
 *
 * Verdict is the exit code: 0 as claimed, 1 not as claimed, 2 could not answer.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { EJSON } from "bson";
const [beforeP, afterP, claimP, outP] = process.argv.slice(2);
if (!beforeP || !afterP || !claimP) { console.error("usage: <before.json> <after.json> <claimed.json> [out.json]"); process.exit(2); }
const before = JSON.parse(readFileSync(beforeP, "utf8")).collection;
const after = JSON.parse(readFileSync(afterP, "utf8")).collection;
/* EJSON: the journal carries BSON `_id`s, and a plain parse of it also leaves the counts wrapped. */
const journal = EJSON.parse(readFileSync(claimP, "utf8"));

/* A site is only CLAIMED-AND-WRITTEN if the backfill actually wrote documents there. */
const claimed = new Set();
for (const s of journal.sites) {
  const n = s.modified ?? s.wouldWrite ?? 0;
  if (n > 0) claimed.add(s.site.slice(0, s.site.lastIndexOf(".")));
}

const names = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
if (!names.length) { console.error("COMPARE CANNOT ANSWER: the two reports name no collection between them."); process.exit(2); }
const changedUnclaimed = [], unchangedClaimed = [], changedClaimed = [], missing = [];
for (const n of names) {
  const b = before[n], a = after[n];
  if (!b || !a) { missing.push(n); continue; }
  const changed = b.sha256 !== a.sha256 || b.documents !== a.documents;
  if (claimed.has(n)) (changed ? changedClaimed : unchangedClaimed).push(n);
  else if (changed) changedUnclaimed.push({ collection: n, before: b, after: a });
}
const bad = changedUnclaimed.length || unchangedClaimed.length || missing.length;
const report = {
  verdict: bad ? "NOT AS CLAIMED" : "AS CLAIMED",
  before: beforeP, after: afterP, journal: claimP,
  collectionsCompared: names.length,
  claimedCollections: claimed.size,
  changedClaimed: changedClaimed.length,
  unclaimedCollectionsUnchanged: names.length - claimed.size - changedUnclaimed.length,
  changedUnclaimed, unchangedClaimed, missing,
};
const text = JSON.stringify(report, null, 1);
if (outP) writeFileSync(outP, text); else console.log(text);
console.error(`${report.verdict}: ${report.changedClaimed}/${claimed.size} claimed collections changed, ${changedUnclaimed.length} unclaimed collections changed`);
process.exit(bad ? 1 : 0);
