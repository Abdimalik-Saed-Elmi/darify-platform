#!/usr/bin/env node
/*
 * TICKET 78 — THE DOWN SCRIPT. It restores the before-state EXACTLY, and it can only do that
 * because it reads the journal the up script wrote, not a rule.
 *
 * The rule-derived inverse — "$unset every optional scalar that is null" — is WRONG, and the
 * fixture proves it: it held 3 EXPLICIT nulls before any backfill ran. A rule-derived down would
 * unset those three as well and hand back a database that is not the one that was there. This
 * script unsets exactly the `_id`s the up run recorded per site, so a document that already held
 * an explicit null is never touched.
 *
 *   node scripts/m2/backfill-optional-nulls-down.mjs <mongoUrl> <db> <journal.json> [out.json]  *     [--journal-is-for-a-copy-of-this-database]
 *
 * It asserts, per site: the ids it is about to unset all currently hold null (nobody wrote a value
 * over the backfill), and after the unset the absent count equals the up run's `absentBefore` and
 * the explicit-null count equals its `explicitNullBefore`. Any mismatch is exit 1.
 *
 * Same positive refusal as the up script: port 27017 and `sukaan_b23_test` are refused unless
 * SUKAAN_BACKFILL_ALLOW_SHARED=yes - the shape ticket 84 asks every plant for.
 *
 * Verdict is the exit code: 0 restored, 1 an assertion failed, 2 could not answer.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { MongoClient } from "mongodb";
import { EJSON } from "bson";

const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith("--")));
const [url, dbName, journalJson, outJson] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!url || !dbName || !journalJson) {
  console.error("usage: <mongoUrl> <db> <journal.json> [outJson]");
  process.exit(2);
}
if (process.env.SUKAAN_BACKFILL_ALLOW_SHARED !== "yes") {
  if (/(^|[^0-9])27017([^0-9]|$)/.test(url)) { console.error("DOWN REFUSES: port 27017 is the shared mongod."); process.exit(2); }
  if (dbName === "sukaan_b23_test") { console.error("DOWN REFUSES: sukaan_b23_test is the shared fixture."); process.exit(2); }
}

/* EJSON.parse, not JSON.parse: the journal names documents by `_id` and a plain parse hands back
 * `{ $oid: "..." }` plain objects, which match no document. See the up script's note. */
const journal = EJSON.parse(readFileSync(journalJson, "utf8"));
if (journal.verdict !== "BACKFILL APPLIED") { console.error(`DOWN CANNOT ANSWER: ${journalJson} verdict is ${journal.verdict}, not BACKFILL APPLIED.`); process.exit(2); }
/*
 * The journal names the database it was taken from, and replaying it elsewhere is refused - unless
 * the caller says, in so many words, that the target is a COPY of that database.
 *
 * That is not a loophole, it is the only way to rebuild a state that no longer exists anywhere.
 * Once sukaan_b23_test was normalised, every proof whose red arm needed the RAGGED state lost it:
 * a copy of the fixture is normalised too. Replaying the fixture's own committed journal onto a
 * fresh copy reconstructs the pre-backfill state exactly - the `_id`s are the fixture's and a copy
 * preserves `_id` - and it does it from a COMMITTED artifact rather than from the live database
 * still happening to be in the old state. The per-site assertions below are unchanged and are what
 * keep it honest: every id must exist and hold null, or the site is refused rather than unset blind.
 */
if (journal.db !== dbName && !flags.has("--journal-is-for-a-copy-of-this-database")) {
  console.error(`DOWN CANNOT ANSWER: the journal was written for "${journal.db}" and this run names "${dbName}". If "${dbName}" is a COPY of "${journal.db}", say so: --journal-is-for-a-copy-of-this-database`);
  process.exit(2);
}
if (journal.db !== dbName) console.error(`replaying a journal taken on "${journal.db}" onto "${dbName}", declared to be a copy of it`);

const client = new MongoClient(url);
let bad = 0;
try {
  await client.connect();
  const db = client.db(dbName);
  const sites = [];
  let unset = 0;

  for (const s of journal.sites) {
    const i = s.site.lastIndexOf(".");
    const coll = s.site.slice(0, i), field = s.site.slice(i + 1);
    const c = db.collection(coll);
    const ids = s.ids ?? [];

    /* Nobody wrote a value over the backfill: every id the up run touched still holds null. */
    const stillNull = ids.length ? await c.countDocuments({ _id: { $in: ids }, [field]: { $exists: true, $eq: null } }) : 0;
    if (stillNull !== ids.length) { console.error(`DOWN SITE FAIL ${s.site}: ${ids.length - stillNull} of ${ids.length} journalled documents no longer hold null; refusing to unset them blind`); bad += 1; continue; }

    const res = ids.length ? await c.updateMany({ _id: { $in: ids } }, { $unset: { [field]: "" } }) : { modifiedCount: 0 };
    const absentAfter = await c.countDocuments({ [field]: { $exists: false } });
    const explicitNullAfter = await c.countDocuments({ [field]: { $exists: true, $eq: null } });
    unset += res.modifiedCount;

    if (res.modifiedCount !== ids.length) { console.error(`DOWN SITE FAIL ${s.site}: unset ${res.modifiedCount} of ${ids.length}`); bad += 1; }
    if (absentAfter !== s.absentBefore) { console.error(`DOWN SITE FAIL ${s.site}: absent ${absentAfter}, before-state was ${s.absentBefore}`); bad += 1; }
    if (explicitNullAfter !== s.explicitNullBefore) { console.error(`DOWN SITE FAIL ${s.site}: explicit nulls ${explicitNullAfter}, before-state was ${s.explicitNullBefore}`); bad += 1; }

    sites.push({ site: s.site, unset: res.modifiedCount, absentAfter, absentBefore: s.absentBefore, explicitNullAfter, explicitNullBefore: s.explicitNullBefore });
  }

  const report = {
    verdict: bad ? "DOWN FAIL" : "DOWN RESTORED",
    db: dbName, journalJson,
    scopeSites: journal.sites.length,
    unsetDocuments: unset,
    writtenDocumentsByUp: journal.writtenDocuments,
    restoredEveryWrite: unset === journal.writtenDocuments,
    sites,
  };
  if (unset !== journal.writtenDocuments) { console.error(`DOWN FAIL: unset ${unset}, the up run wrote ${journal.writtenDocuments}`); bad += 1; report.verdict = "DOWN FAIL"; }
  const text = EJSON.stringify(report, undefined, 1);
  if (outJson) writeFileSync(outJson, text); else console.log(text);
  console.error(`${report.verdict}: ${journal.sites.length} sites, ${unset} documents unset`);
  process.exit(bad ? 1 : 0);
} catch (e) {
  console.error("DOWN CANNOT ANSWER: " + String(e.message || e).split("\n")[0]);
  process.exit(2);
} finally {
  await client.close().catch(() => {});
}
