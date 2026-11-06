/**
 * Phase 0 step 7: checks Unit History on a database AFTER the application has run on it, e.g. the
 * golden-master database left by a candidate run (backfill, then the whole scenario through the real
 * handlers). It proves the live writers emitted the events that keep the rebuilt view equal to the
 * rows, and reports which event types the live run needed. Harness mongod only.
 *
 * Usage: npx ts-node -r tsconfig-paths/register --transpile-only scripts/phase0-step7-verify.ts
 *   (GM_MONGO_PORT selects the harness mongod; GM_DB_NAME the database, default sukaan_golden_master)
 */
import { PrismaClient } from "@prisma/client";
import { assertHarnessUrl, harnessDatabaseUrl } from "./golden-master/local-mongo";
import { checkUnitHistory } from "./phase0-step7-unit-history-up";

async function main() {
  const url = harnessDatabaseUrl();
  assertHarnessUrl(url);
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const check = await checkUnitHistory(db as never);
    console.log(`Units: ${check.units}; rebuilt view = rows view on ${check.units - check.mismatchedUnits.length}`);
    console.log(`events by type (live/source-deleted): ${JSON.stringify(check.eventsByType)}`);
    console.log(`type needed by (Units that break without it): ${JSON.stringify(check.needed)}`);
    if (check.mismatchedUnits.length) {
      console.log(`MISMATCH on ${check.mismatchedUnits.join(", ")}`);
      process.exitCode = 1;
    } else console.log("after the scenario, Unit History rebuilt from events matches the rows on every Unit");
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
