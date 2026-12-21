/**
 * A Payment is in cents, and a balance in cents decides whether an Invoice is settled, ON A REAL POSTGRESQL, through
 * the app's own client. The cases are src/test-support/payment-cents-cases.ts.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `payment_cents_<pid>`.
 *
 * Two seams are mocked, the same in payment-cents.mongo.test.ts: WaafiPay's credentials and its provider call (no
 * network; every charge started is recorded), and the handover rule the tenant portal asks, which answers "refused"
 * for every Invoice so that what the portal shows is decided by the balance alone.
 */
import { afterAll, beforeAll, describe, vi } from "vitest";
import { dropScratchSchema, makeScratchSchema, PG_URL, type Raw } from "@/test-support/pg-race";
import { paymentCentsCases, waafiPurchases, type PaymentCentsEngine } from "@/test-support/payment-cents-cases";

vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));
vi.mock("@/services/waafipay.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/waafipay.service")>()),
  getCompanyWaafiPayCredentials: async () => ({ merchantUid: "M", apiUserId: "U", apiKey: "K" }),
  initiatePurchase: async (input: { amount: number; referenceId: string }) => {
    waafiPurchases.push({ amount: input.amount, referenceId: input.referenceId });
    return { responseCode: "2001", responseMsg: "RCS_SUCCESS", params: { referenceId: input.referenceId, state: "PENDING" } };
  },
}));
vi.mock("@/services/financial/rent-postings.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/financial/rent-postings.service")>()),
  invoiceCollectionRefusedAfterHandover: async () => true,
}));

const SCHEMA = `payment_cents_${process.pid}`;

describe.skipIf(!PG_URL)("a Payment in cents and a settled balance, on a real PostgreSQL", { timeout: 120_000 }, () => {
  let engine: PaymentCentsEngine;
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

  paymentCentsCases(() => engine);
});
