#!/usr/bin/env node
/*
 * TICKET 78 — ONE IDEMPOTENT, REVERSIBLE BACKFILL: write an EXPLICIT null where an optional
 * scalar is ABSENT, so "missing" and "null" stop being two different states.
 *
 * WHY THIS EXISTS (owner ruling, 5 Dec, RUN.md §4): fix it in the DATA, once, not in 28 queries.
 * On MongoDB a Prisma filter `{ field: null }` compiles to `$eq: null`, which does NOT match a
 * document whose field is ABSENT. After migration that column is NULL and PostgreSQL DOES match
 * it. Every `: null` filter over ragged data therefore answers differently on the two engines.
 *
 * THE FIELD LIST IS NOT WRITTEN HERE AND IS NOT HAND-COPIED. It is read out of the output of
 * scripts/m2/audit-optional-scalars.mjs — that script's `ragged` and `absentEverywhere` arrays,
 * and nothing else. So the thing that measures the defect and the thing that fixes it cannot
 * drift: re-run the audit against the SAME database immediately before this script, and this
 * script's scope IS that audit's own answer.
 *
 *   node scripts/m2/audit-optional-scalars.mjs <url> <db> audit.json   # read-only, exit 0
 *   node scripts/m2/backfill-optional-nulls.mjs <url> <db> audit.json --dry-run  [out.json]
 *   node scripts/m2/backfill-optional-nulls.mjs <url> <db> audit.json --apply    [journal.json]
 *
 * REVERSIBILITY IS A JOURNAL, NOT AN INVERSE RULE. `--apply` records, per site, the `_id` of
 * every document it touched. `backfill-optional-nulls-down.mjs` $unsets exactly those ids and
 * nothing else — so a document that already held an EXPLICIT null before the backfill (the
 * fixture holds 3) is never unset by the down script. An inverse derived from a rule rather than
 * from a journal would unset those too, and would not restore the before-state.
 *
 * IDEMPOTENCY. The update is `updateMany({ field: { $exists: false } }, { $set: { field: null } })`.
 * A second run finds nothing to match, so it writes 0 — asserted, not assumed: `--apply` exits 1
 * if a site it has already normalised reports a non-zero modifiedCount on a later run.
 *
 * REFUSALS, because this script WRITES. It refuses port 27017 and any database named
 * `sukaan_b23_test` unless SUKAAN_BACKFILL_ALLOW_SHARED=yes is set explicitly. PR #63's review
 * found that every plant's "cannot reach the shared fixture" rested on NOT READING a variable;
 * this is a positive refusal instead - and TICKET 84, merged on main the same day, is the ticket that
 * asks every plant for the same thing (zero of seven plants check port 27017 today, while
 * retake-port66-lane.sh exports `sukaan_b23_test` into their environment). The shape here is the one
 * that ticket wants: refuse the port and the database NAME, whatever URI the caller hands over, and
 * make meaning the shared fixture an explicit opt-in that appears in the command line.
 *
 * Verdict is the exit code: 0 done, 1 an assertion failed, 2 could not answer.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { MongoClient } from "mongodb";
import { EJSON } from "bson";

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith("--")));
const [url, dbName, auditJson, outJson] = argv.filter((a) => !a.startsWith("--"));
const DRY = flags.has("--dry-run");
const APPLY = flags.has("--apply");

if (!url || !dbName || !auditJson || (DRY === APPLY)) {
  console.error("usage: <mongoUrl> <db> <auditJson> (--dry-run|--apply) [outJson]");
  process.exit(2);
}

/* The positive refusal. A URI is not trusted to be a lane's because of which variable it came from. */
if (process.env.SUKAAN_BACKFILL_ALLOW_SHARED !== "yes") {
  if (/(^|[^0-9])27017([^0-9]|$)/.test(url)) {
    console.error("BACKFILL REFUSES: port 27017 is the shared mongod. Set SUKAAN_BACKFILL_ALLOW_SHARED=yes to mean it.");
    process.exit(2);
  }
  if (dbName === "sukaan_b23_test") {
    console.error("BACKFILL REFUSES: sukaan_b23_test is the shared fixture. Set SUKAAN_BACKFILL_ALLOW_SHARED=yes to mean it.");
    process.exit(2);
  }
}

const audit = JSON.parse(readFileSync(auditJson, "utf8"));
if (audit.verdict !== "AUDIT COMPLETE") {
  console.error(`BACKFILL CANNOT ANSWER: ${auditJson} is not a completed audit (verdict ${audit.verdict}).`);
  process.exit(2);
}
if (audit.db !== dbName) {
  console.error(`BACKFILL CANNOT ANSWER: the audit was taken on "${audit.db}" and this run names "${dbName}". Re-run the audit on this database.`);
  process.exit(2);
}

/* THE SCOPE: the audit's own two arrays. Ragged (some documents lack it) and absent-from-every-
 * document (all of them do — the inverted-filter case sampling could not see). */
const scope = [
  ...audit.ragged.map((r) => ({ ...r, kind: "ragged" })),
  ...audit.absentEverywhere.map((r) => ({ ...r, kind: "absentEverywhere" })),
].map((r) => {
  const i = r.site.lastIndexOf(".");
  return { ...r, coll: r.site.slice(0, i), field: r.site.slice(i + 1) };
});
scope.sort((a, b) => (a.site < b.site ? -1 : 1));

const client = new MongoClient(url);
let bad = 0;
try {
  await client.connect();
  const db = client.db(dbName);
  const sites = [];
  let writes = 0;

  for (const s of scope) {
    const c = db.collection(s.coll);
    const total = await c.countDocuments();
    const absentBefore = await c.countDocuments({ [s.field]: { $exists: false } });
    const explicitNullBefore = await c.countDocuments({ [s.field]: { $exists: true, $eq: null } });

    const row = {
      site: s.site, kind: s.kind, auditMissing: s.missing, auditTotal: s.total,
      total, absentBefore, explicitNullBefore,
    };

    if (DRY) {
      row.wouldWrite = absentBefore;
      writes += absentBefore;
    } else {
      /* The ids are taken BEFORE the write, so the journal names exactly the documents this run
       * changes — and not the documents that already held an explicit null. */
      const ids = await c.find({ [s.field]: { $exists: false } }, { projection: { _id: 1 } }).toArray();
      const res = ids.length
        ? await c.updateMany({ [s.field]: { $exists: false } }, { $set: { [s.field]: null } })
        : { modifiedCount: 0 };
      row.ids = ids.map((d) => d._id);
      row.modified = res.modifiedCount;
      row.absentAfter = await c.countDocuments({ [s.field]: { $exists: false } });
      row.explicitNullAfter = await c.countDocuments({ [s.field]: { $exists: true, $eq: null } });
      writes += res.modifiedCount;

      if (row.modified !== row.absentBefore) { console.error(`SITE FAIL ${s.site}: modified ${row.modified}, ${row.absentBefore} were absent`); bad += 1; }
      if (row.absentAfter !== 0) { console.error(`SITE FAIL ${s.site}: ${row.absentAfter} documents still lack the field`); bad += 1; }
      if (row.explicitNullAfter !== row.explicitNullBefore + row.absentBefore) { console.error(`SITE FAIL ${s.site}: explicit nulls ${row.explicitNullBefore} -> ${row.explicitNullAfter}, expected +${row.absentBefore}`); bad += 1; }
    }
    sites.push(row);
  }

  const report = {
    verdict: bad ? "BACKFILL FAIL" : DRY ? "DRY RUN" : "BACKFILL APPLIED",
    mode: DRY ? "dry-run" : "apply",
    db: dbName,
    auditJson,
    auditRaggedSites: audit.raggedSites,
    auditAbsentEverywhereSites: audit.absentFromEveryDocumentSites,
    scopeSites: scope.length,
    [DRY ? "wouldWriteDocuments" : "writtenDocuments"]: writes,
    sites,
  };
  /* EJSON, NOT JSON, and this is load-bearing. The journal's whole purpose is to name documents by
   * `_id`; `JSON.stringify` turns an ObjectId into `{}` and the down script then matches nothing.
   * It was caught by the down script's own guard rather than by a reading of this line: run 1 of
   * the down proof reported "0 documents unset" and refused every site. EJSON round-trips the BSON
   * type, so the ids come back as the ids. */
  const text = EJSON.stringify(report, undefined, 1);
  if (outJson) writeFileSync(outJson, text); else console.log(text);

  console.error(`${report.verdict}: ${scope.length} sites, ${writes} field-writes${DRY ? " (nothing written)" : ""}`);
  process.exit(bad ? 1 : 0);
} catch (e) {
  console.error("BACKFILL CANNOT ANSWER: " + String(e.message || e).split("\n")[0]);
  process.exit(2);
} finally {
  await client.close().catch(() => {});
}
