/**
 * An Expense larger than the money in its account, ON A REAL POSTGRESQL, through the app's own client: a CASH account
 * refuses it, any other kind saves it with a warning, and two at once never both take the same cash. The cases are
 * src/test-support/expense-over-balance-cases.ts.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `expense_over_balance_<pid>`.
 */
import { afterAll, beforeAll, describe, vi } from "vitest";
import { dropScratchSchema, makeScratchSchema, PG_URL } from "@/test-support/pg-race";
import { expenseOverBalanceCases, type OverBalanceEngine } from "@/test-support/expense-over-balance-cases";

vi.mock("@/lib/prisma", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/prisma")>();
  const { observeTransactions } = await import("@/test-support/pg-race");
  return { ...mod, default: observeTransactions(mod.default as object) };
});
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

const SCHEMA = `expense_over_balance_${process.pid}`;

describe.skipIf(!PG_URL)("an Expense larger than its account holds, on a real PostgreSQL", { timeout: 120_000 }, () => {
  let engine: OverBalanceEngine;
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

  expenseOverBalanceCases(() => engine);
});
