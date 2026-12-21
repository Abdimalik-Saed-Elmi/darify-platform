/**
 * An Invoice total is stored in cents and a full payment leaves the Invoice PAID, ON A REAL POSTGRESQL, through the
 * app's own client. The cases are src/test-support/invoice-total-cents-cases.ts.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `invoice_cents_<pid>`.
 */
import { afterAll, beforeAll, describe, vi } from "vitest";
import { dropScratchSchema, makeScratchSchema, PG_URL, type Raw } from "@/test-support/pg-race";
import { invoiceTotalCentsCases, type CentsEngine } from "@/test-support/invoice-total-cents-cases";

vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

const SCHEMA = `invoice_cents_${process.pid}`;

describe.skipIf(!PG_URL)("an Invoice total in cents, on a real PostgreSQL", { timeout: 120_000 }, () => {
  let engine: CentsEngine;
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

  invoiceTotalCentsCases(() => engine);
});
