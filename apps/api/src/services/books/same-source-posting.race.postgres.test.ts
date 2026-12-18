/**
 * #227: two requests that post the SAME source, or reverse the same entry, at once, ON A REAL POSTGRESQL, through
 * the app's own client. The cases are src/test-support/same-source-posting-cases.ts.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `same_source_posting_<pid>`.
 */
import { afterAll, beforeAll, describe, vi } from "vitest";
import { dropScratchSchema, makeScratchSchema, PG_URL } from "@/test-support/pg-race";
import { sameSourcePostingCases, type PostingEngine } from "@/test-support/same-source-posting-cases";

vi.mock("@/lib/prisma", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/prisma")>();
  const { observeTransactions } = await import("@/test-support/pg-race");
  return { ...mod, default: observeTransactions(mod.default as object) };
});
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

const SCHEMA = `same_source_posting_${process.pid}`;

describe.skipIf(!PG_URL)("#227: one source posted by two requests at once, on a real PostgreSQL", { timeout: 120_000 }, () => {
  let engine: PostingEngine;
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

  sameSourcePostingCases(() => engine);
});
