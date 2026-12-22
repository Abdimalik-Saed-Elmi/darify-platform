/**
 * Rent schedules and the invoicing runs agree, ON A REAL POSTGRESQL, through the app's own client. The cases are
 * src/test-support/rent-schedule-runs-cases.ts.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `rent_schedule_runs_<pid>`.
 */
import { afterAll, beforeAll, describe, vi } from "vitest";
import { dropScratchSchema, makeScratchSchema, PG_URL } from "@/test-support/pg-race";
import { rentScheduleRunsCases, type RunsEngine } from "@/test-support/rent-schedule-runs-cases";

vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

const SCHEMA = `rent_schedule_runs_${process.pid}`;

describe.skipIf(!PG_URL)("rent schedules and the invoicing runs agree, on a real PostgreSQL", { timeout: 120_000 }, () => {
  let raw: Parameters<typeof dropScratchSchema>[0];
  let engine: RunsEngine;
  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.resetModules();
    (await import("@/routes/books-module-ports")).registerBooksModulePorts();
    engine = { name: "postgres", prisma: (await import("@/lib/prisma")).default };
  }, 180_000);
  afterAll(async () => {
    await engine?.prisma.$disconnect();
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  rentScheduleRunsCases(() => engine);
});
