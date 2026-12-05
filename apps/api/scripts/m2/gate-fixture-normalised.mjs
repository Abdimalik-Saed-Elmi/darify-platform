#!/usr/bin/env node
/*
 * TICKET 78 - THE GATE THAT MAKES THE NORMALISED FIXTURE A FACT RATHER THAN A MEMORY.
 *
 * THE OWNER'S RULING (5 Dec, after PR #67's review): normalise the SHARED FIXTURE once, and make
 * the normalised state a GATE. The per-lane arrangement is the broken one, and the review proved it
 * from this branch's own artifacts: the committed expected-differences-admin-reports.json is `{}`,
 * which HOLDS ONLY IN A BACKFILLED WORLD, while nothing made a lane take the backfill. That is
 * ticket 79's silently-optional defect reproduced - a declaration that is true of a database nobody
 * guarantees you are looking at.
 *
 * So this asks the database, and it asks it the only question that distinguishes the two worlds:
 * does ANY optional scalar have a document that LACKS it? After the backfill the answer is no, for
 * every measured site. Before it, 247 sites say yes.
 *
 * INHERITANCE ALONE IS HOPE. A fixture restored from a stale dump, a mongod started on an older
 * dbpath, a collection re-imported by hand - each silently returns the old state, and every lane
 * below it then compares a normalised declaration against ragged data. This reddens instead.
 *
 *   node scripts/m2/gate-fixture-normalised.mjs <mongoUrl> <db> [--report=<out.json>]
 *
 * It only READS: the audit it runs is read-only and so is this. Verdict is the exit code:
 *   0  normalised - no measured optional scalar is missing from any document
 *   1  NOT normalised - the sites are named, with their counts
 *   2  could not answer
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const argv = process.argv.slice(2);
const reportArg = argv.find((a) => a.startsWith("--report="));
const [url, dbName] = argv.filter((a) => !a.startsWith("--"));
if (!url || !dbName) { console.error("usage: <mongoUrl> <db> [--report=<out.json>]"); process.exit(2); }

/* The audit is SHELLED, not reimplemented: the state this gate judges has to be the same
 * measurement the backfill acts on, or the two can disagree about what "normalised" means. */
const AUDIT = fileURLToPath(new URL("./audit-optional-scalars.mjs", import.meta.url));
const auditOut = join(mkdtempSync(join(tmpdir(), "fixture-gate-")), "audit.json");
const ran = spawnSync(process.execPath, [AUDIT, url, dbName, auditOut], { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"] });
if (ran.error || ran.status !== 0) {
  console.error(`FIXTURE GATE CANNOT ANSWER: the audit exited ${ran.status}: ${String(ran.stderr || ran.error || "").split(String.fromCharCode(10))[0]}`);
  process.exit(2);
}

const audit = JSON.parse(readFileSync(auditOut, "utf8"));
if (audit.verdict !== "AUDIT COMPLETE") { console.error(`FIXTURE GATE CANNOT ANSWER: audit verdict ${audit.verdict}`); process.exit(2); }

/* NON-VACUITY, first. A database with no collections, or one whose collections are all empty,
 * would report 0 ragged and 0 absent-everywhere and so PASS this gate having measured nothing.
 * Ticket 78's own EJSON proof produced exactly that class of pass, and four scripts gained an
 * empty-answer refusal because of it. */
if (!audit.measuredSites) {
  console.error(`FIXTURE GATE CANNOT ANSWER: ${dbName} has no collection holding a document, so "normalised" would be a claim about nothing.`);
  process.exit(2);
}

const ragged = audit.raggedSites;
const absent = audit.absentFromEveryDocumentSites;
const ok = ragged === 0 && absent === 0;
const report = {
  verdict: ok ? "FIXTURE NORMALISED" : "FIXTURE NOT NORMALISED",
  db: dbName,
  takenAt: audit.takenAt,
  measuredSites: audit.measuredSites,
  fullyPresent: audit.fullyPresent,
  raggedSites: ragged,
  raggedDocuments: audit.raggedDocuments,
  absentFromEveryDocumentSites: absent,
  absentFromEveryDocumentDocuments: audit.absentFromEveryDocumentDocuments,
  sitesStillMissingSomewhere: [...audit.ragged, ...audit.absentEverywhere].map((r) => `${r.site} (${r.missing} of ${r.total} lack it)`),
  howToFix: ok ? null : "node scripts/m2/backfill-optional-nulls.mjs <url> <db> <audit.json> --apply <journal.json> (ticket 78; reversible by backfill-optional-nulls-down.mjs with that journal)",
};
if (reportArg) writeFileSync(reportArg.slice("--report=".length), JSON.stringify(report, null, 1));
else console.log(JSON.stringify(report, null, 1));

if (ok) {
  console.error(`FIXTURE NORMALISED: ${audit.fullyPresent} of ${audit.measuredSites} measured optional scalars are present on every document, 0 ragged, 0 absent-everywhere.`);
  process.exit(0);
}
console.error(`FIXTURE NOT NORMALISED: ${ragged} ragged site(s) (${audit.raggedDocuments} documents) and ${absent} site(s) absent from EVERY document (${audit.absentFromEveryDocumentDocuments}), out of ${audit.measuredSites} measured.`);
for (const line of report.sitesStillMissingSomewhere.slice(0, 12)) console.error(`  ${line}`);
if (report.sitesStillMissingSomewhere.length > 12) console.error(`  ... and ${report.sitesStillMissingSomewhere.length - 12} more`);
console.error("A `{ field: null }` filter answers differently on the two engines for every one of these. Ticket 78's backfill is what fixes it.");
process.exit(1);
