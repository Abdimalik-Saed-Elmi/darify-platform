/**
 * Tier 2 partial unique indexes: create (or, with --down, drop) them.
 * BASELINE-CUTOVER-plan.md §7 step 1; ADR-001 (raw index script), ADR-037.
 * Run after `prisma db push`, before the restart. Reviewed with the release.
 *
 *   DATABASE_URL=<url> UNIQUENESS_CUTOFF=<ISO instant> RELEASE_WINDOW_START=<ISO instant> \
 *     npx ts-node -r tsconfig-paths/register scripts/indexes-up.ts --confirm-database <db name> [--dry-run]
 *   DATABASE_URL=<url> npx ts-node -r tsconfig-paths/register scripts/indexes-up.ts --confirm-database <db name> --down [--dry-run]
 *
 * Refusals (exit code 2, nothing changed):
 *  - DATABASE_URL must be set explicitly in the environment. This script does
 *    NOT read .env, so it can never pick up a database by accident.
 *  - --confirm-database must name the database in DATABASE_URL.
 *  - UNIQUENESS_CUTOFF (src/config/uniqueness-cutoff.ts) has no default.
 *  - UNIQUENESS_CUTOFF must not be later than now (also with --dry-run).
 *  - RELEASE_WINDOW_START (the instant the release window opened, D1) has no
 *    default, and UNIQUENESS_CUTOFF must not be earlier than it (round 4 Q4-6)
 *    nor later than it (D1; ledger review, brief 6): T equals the window
 *    start, as an instant. Also with --dry-run. --down needs neither.
 * Failure (exit code 1): an index can't be built (duplicates after the cutoff,
 * or a conflicting index). It prints why, and leaves no index of this run behind.
 * Idempotent: an index already in place with the same definition is reported
 * EXISTS and left alone. --dry-run checks everything and creates nothing.
 */
import { BSON, MongoClient } from "mongodb";
import {
  assertCutoffNotAfterReleaseWindowStart,
  assertCutoffNotBeforeReleaseWindow,
  assertCutoffNotInFuture,
  parseReleaseWindowStart,
  parseUniquenessCutoff,
  RELEASE_WINDOW_START_ENV,
  UNIQUENESS_CUTOFF_ENV,
  UniquenessCutoffError,
} from "../src/config/uniqueness-cutoff";
import { applyPartialUniqueIndexes, dropPartialUniqueIndexes, type IndexReport } from "../src/lib/partial-unique-indexes";

const argValue = (flag: string) => {
  const i = process.argv.indexOf(flag);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const dryRun = process.argv.includes("--dry-run");
const down = process.argv.includes("--down");

function refuse(message: string): never {
  console.error(`indexes-up: REFUSED: ${message}`);
  process.exit(2);
}

export function databaseNameOf(url: string): string | null {
  const m = /^mongodb(\+srv)?:\/\/[^/]+\/([^?]+)/.exec(url);
  return m ? decodeURIComponent(m[2]) : null;
}

const redact = (url: string) => url.replace(/\/\/[^@/]*@/, "//***@");

function print(reports: IndexReport[]) {
  for (const r of reports) console.log(`  ${r.state.padEnd(12)} ${r.collection}.${r.name}: ${r.detail}`);
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) refuse("DATABASE_URL is not set. Set it explicitly for this command; .env is not read.");
  const dbName = databaseNameOf(url);
  if (!dbName) refuse(`DATABASE_URL names no database: ${redact(url)}`);
  const confirm = argValue("--confirm-database");
  if (confirm !== dbName) refuse(`--confirm-database must be "${dbName}" (the database in DATABASE_URL ${redact(url)}); got ${confirm ? `"${confirm}"` : "nothing"}.`);
  let cutoff: Date | null = null;
  let windowStart: Date | null = null;
  if (!down) {
    try {
      cutoff = parseUniquenessCutoff(process.env[UNIQUENESS_CUTOFF_ENV]);
      // RC3: refused before connecting, so nothing is changed.
      assertCutoffNotInFuture(cutoff);
      // Q4-6: nor earlier than the release window start; also before connecting.
      windowStart = parseReleaseWindowStart(process.env[RELEASE_WINDOW_START_ENV]);
      assertCutoffNotBeforeReleaseWindow(cutoff, windowStart);
      // Ledger item 3 edge (D1): nor later than it, so T equals the window start.
      assertCutoffNotAfterReleaseWindowStart(cutoff, windowStart);
    } catch (err) {
      if (err instanceof UniquenessCutoffError) refuse(err.message);
      throw err;
    }
  }

  console.log(`indexes-up${down ? " --down" : ""}${dryRun ? " (dry run)" : ""}: database ${dbName} at ${redact(url)}`);
  if (cutoff) console.log(`  cutoff T (${UNIQUENESS_CUTOFF_ENV}) = ${cutoff.toISOString()}`);
  if (windowStart) console.log(`  release window start (${RELEASE_WINDOW_START_ENV}) = ${windowStart.toISOString()}`);
  const client = new MongoClient(url);
  try {
    await client.connect();
    const db = client.db(dbName);
    const run = async (command: Record<string, unknown>) =>
      BSON.EJSON.serialize(await db.command(BSON.EJSON.deserialize(command, { relaxed: false })), { relaxed: false });
    if (down) {
      print(await dropPartialUniqueIndexes(run, { dryRun }));
      return;
    }
    const out = await applyPartialUniqueIndexes(run, cutoff!, { dryRun });
    print(out.reports);
    if (!out.ok) {
      console.error("indexes-up: FAILED. No index was left half-built; fix the cause above and run again.");
      process.exitCode = 1;
    }
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error("indexes-up: error:", err);
    process.exit(1);
  });
}
