/**
 * Every route where a typed amount moves money refuses more than two decimals, and nothing is written, ON A REAL
 * POSTGRESQL, through the app's own client. The cases are src/test-support/money-cents-cases.ts.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `money_cents_<pid>`.
 *
 * One seam is mocked, the same in money-cents.mongo.test.ts: the utility portal's login context.
 */
import { afterAll, beforeAll, describe, vi } from "vitest";
import { dropScratchSchema, makeScratchSchema, PG_URL, type Raw } from "@/test-support/pg-race";
import { moneyCentsCases, utilityPortal, type MoneyCentsEngine } from "@/test-support/money-cents-cases";

vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));
vi.mock("@/controller/utility/utility.helpers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/controller/utility/utility.helpers")>()),
  resolveUtilityContext: async () => utilityPortal.ctx,
}));

const SCHEMA = `money_cents_${process.pid}`;

describe.skipIf(!PG_URL)("money in cents on every route that moves it, on a real PostgreSQL", { timeout: 120_000 }, () => {
  let engine: MoneyCentsEngine;
  let raw: Raw | undefined;
  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.resetModules();
    const prisma = (await import("@/lib/prisma")).default;
    engine = { name: "postgres", prisma };
  }, 180_000);
  afterAll(async () => {
    await engine?.prisma.$disconnect();
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  moneyCentsCases(() => engine);
});
