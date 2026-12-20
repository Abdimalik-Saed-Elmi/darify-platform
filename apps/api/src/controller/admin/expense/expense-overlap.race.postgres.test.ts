/**
 * Overlapping-request hardening ON A REAL POSTGRESQL, through the app's own client: an edit, a cancel and a permanent
 * delete of one Expense that arrive at the same moment leave the accounts, the books and the Owner Ledger in step.
 * The cases are src/test-support/expense-overlap-cases.ts.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `expense_overlap_<pid>`.
 */
import { afterAll, beforeAll, describe, vi } from "vitest";
import { dropScratchSchema, makeScratchSchema, PG_URL } from "@/test-support/pg-race";
import { expenseOverlapCases, type OverlapEngine } from "@/test-support/expense-overlap-cases";

vi.mock("@/lib/prisma", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/prisma")>();
  const { observeTransactions } = await import("@/test-support/pg-race");
  const { meetable } = await import("@/test-support/expense-overlap-cases");
  return { ...mod, default: meetable(observeTransactions(mod.default as object)) };
});
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

const SCHEMA = `expense_overlap_${process.pid}`;

describe.skipIf(!PG_URL)("two requests on one Expense at once, on a real PostgreSQL", { timeout: 120_000 }, () => {
  let engine: OverlapEngine;
  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.resetModules();
    const prisma = (await import("@/lib/prisma")).default;
    engine = { name: "postgres", prisma, raw: made.raw, schema: SCHEMA };
  }, 180_000);
  afterAll(async () => {
    await engine?.prisma.$disconnect();
    await dropScratchSchema(engine?.raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  expenseOverlapCases(() => engine);
});
