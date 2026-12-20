/**
 * Overlapping-request hardening ON A REAL POSTGRESQL, through the app's own client: an edit, a Payment, a cancel, a
 * second Invoice for the period and a Utility Charge that arrive at the same moment leave what they leave one after the
 * other. The cases are src/test-support/invoice-overlap-cases.ts.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `invoice_overlap_<pid>`.
 */
import { afterAll, beforeAll, describe, vi } from "vitest";
import { dropScratchSchema, makeScratchSchema, PG_URL } from "@/test-support/pg-race";
import { invoiceOverlapCases, type OverlapEngine } from "@/test-support/invoice-overlap-cases";

vi.mock("@/lib/prisma", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/prisma")>();
  const { observeTransactions } = await import("@/test-support/pg-race");
  const { watchPeriodReads } = await import("@/test-support/invoice-overlap-cases");
  return { ...mod, default: watchPeriodReads(observeTransactions(mod.default as object)) };
});
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

const SCHEMA = `invoice_overlap_${process.pid}`;

describe.skipIf(!PG_URL)("two requests on one Invoice or rent period at once, on a real PostgreSQL", { timeout: 120_000 }, () => {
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

  invoiceOverlapCases(() => engine);
});
