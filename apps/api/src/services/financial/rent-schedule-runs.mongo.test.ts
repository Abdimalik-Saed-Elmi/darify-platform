/**
 * The same cases as rent-schedule-runs.postgres.test.ts, on a REAL local mongod. Synthetic data only, its own
 * database. Runs only when TIER2_INDEX_TEST_URL names 127.0.0.1 (the switch the other *.mongo.test.ts use).
 */
import { afterAll, beforeAll, describe, vi } from "vitest";
import { rentScheduleRunsCases, type RunsEngine } from "@/test-support/rent-schedule-runs-cases";

const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "rent_schedule_runs_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = local ? URL!.replace(/\/(\?|$)/, `/${DB}$1`) : "";

vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

describe.skipIf(!local)("rent schedules and the invoicing runs agree, on a real mongod", { timeout: 120_000 }, () => {
  let engine: RunsEngine;
  beforeAll(async () => {
    process.env.DATABASE_URL = dbUrl;
    const { spawnSync } = await import("node:child_process");
    const path = await import("node:path");
    const push = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "push", "--skip-generate", "--accept-data-loss"], {
      cwd: path.resolve(__dirname, "..", "..", ".."), env: { ...process.env, DATABASE_URL: dbUrl }, encoding: "utf8", timeout: 300_000,
    });
    if (push.status !== 0) throw new Error(`prisma db push failed: ${push.stderr || push.stdout}`);
    (await import("@/routes/books-module-ports")).registerBooksModulePorts();
    engine = { name: "mongo", prisma: (await import("@/lib/prisma")).default };
  }, 320_000);
  afterAll(async () => {
    await engine?.prisma.$runCommandRaw({ dropDatabase: 1 });
    await engine?.prisma.$disconnect();
  }, 60_000);

  rentScheduleRunsCases(() => engine);
});
