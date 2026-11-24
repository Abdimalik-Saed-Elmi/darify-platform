#!/usr/bin/env node
/*
 * Brief 14 G8 (round 10 R10-G7(a); ledger review F6 item 6): the business-day suites run under two
 * process zones, TZ=UTC (production and the golden master) and TZ=Africa/Mogadishu (the Company's
 * zone, and a developer machine at UTC+3). A date built in the process's own zone passes under one
 * and fails under the other. `npm test` runs this after the sharded whole-suite gate
 * (`scripts/suite-shards.js`; item U, 21 November 2026 - it used to be a plain `vitest run`).
 *
 * ROW 5 OF THE GATE AUDIT, ANSWERED 17 November 2026 - READ THIS BEFORE "FIXING" THE TWO PASSES.
 *
 * THE TWO PASSES ARE EQUIVALENT TODAY, AND THAT IS CORRECT. `src/utils/process-zone.ts` calls
 * `pinProcessZoneToUtc()` at module load, which sets `process.env.TZ = "UTC"` whenever it is anything
 * else, and `business-timezone.ts` imports it. So the `TZ=Africa/Mogadishu` pass has its zone
 * overwritten back to UTC before the first assertion runs: it repeats the UTC pass. The audit was
 * right that this gate checks one thing twice.
 *
 * But the pin is not the fault - THE PIN IS WHAT MADE THE CLASS OF BUG IMPOSSIBLE. "The server
 * process's zone never decides a day" (round 10 R10-G1). Nobody re-aimed this gate afterwards, so its
 * comment went on describing a hazard the product had already closed.
 *
 * DO NOT remove the pin to make this pass "meaningful". A developer machine at UTC+3 would start
 * writing 21:00Z midnights again, which is the bug, not the test. The assertion that can actually be
 * proved now lives in `src/utils/process-zone.business-day.test.ts`: it shows the hazard is real
 * (a UTC+3 process builds 1 January as 2025-12-31T21:00:00Z) and that the pin removes it, in process,
 * both ways. Remove the pin and two of its four cases go red by name - which these two spawned passes
 * could never do.
 *
 * The two passes stay, because they cost a few minutes and they would catch a suite that reads the
 * zone WITHOUT importing the pin.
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
