#!/usr/bin/env node
/*
 * Brief 14 G8 (round 10 R10-G7(a); ledger review F6 item 6): the business-day suites run under two
 * process zones, TZ=UTC (production and the golden master) and TZ=Africa/Mogadishu (the Company's
 * zone, and a developer machine at UTC+3). A date built in the process's own zone passes under one
 * and fails under the other. `npm test` runs this after the plain `vitest run`.
 *
 * No shell is involved (Windows has no `TZ=... cmd` syntax): vitest is spawned directly with the
 * zone in its environment, which Node reads at start-up in every worker.
 */
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const SUITES = [
  "src/utils/business-timezone.business-day.test.ts",
  "src/services/financial/auto-invoice.business-day.test.ts",
  "src/services/jobs/auto-invoice.job.business-day.test.ts",
  "src/areas/core/unit-handover.business-day.test.ts",
  // Brief 15 A: the process-zone pin and the zone rules, under both process zones.
  "src/utils/process-zone.test.ts",
  "src/areas/platform/company-time-zone.test.ts",
  "src/services/books/journal-rules.test.ts",
];
const ZONES = ["UTC", "Africa/Mogadishu"];

const vitest = path.join(__dirname, "..", "node_modules", "vitest", "vitest.mjs");
let failed = false;
for (const tz of ZONES) {
  console.log(`\n=== business-day suites under TZ=${tz}`);
  const r = spawnSync(process.execPath, [vitest, "run", ...SUITES], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, TZ: tz },
    stdio: "inherit",
  });
  if (r.status !== 0) {
    failed = true;
    console.error(`business-day suites FAILED under TZ=${tz} (exit ${r.status})`);
  }
}
process.exit(failed ? 1 : 0);
