/**
 * Lease discounts lower the invoiced rent, ON A REAL POSTGRESQL, through the app's own client. The cases are
 * src/test-support/lease-discount-billing-cases.ts.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `lease_discount_billing_<pid>`.
 */
import { afterAll, beforeAll, describe, vi } from "vitest";
import { dropScratchSchema, makeScratchSchema, PG_URL } from "@/test-support/pg-race";
import { leaseDiscountBillingCases, type BillingEngine } from "@/test-support/lease-discount-billing-cases";

vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

const SCHEMA = `lease_discount_billing_${process.pid}`;

describe.skipIf(!PG_URL)("lease discounts lower the invoiced rent, on a real PostgreSQL", { timeout: 120_000 }, () => {
  let raw: Parameters<typeof dropScratchSchema>[0];
  let engine: BillingEngine;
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

  leaseDiscountBillingCases(() => engine);
});
