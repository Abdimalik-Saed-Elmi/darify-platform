/**
 * The same cases as payment-cents.postgres.test.ts, on a REAL local mongod, with the same two seams mocked (see
 * there). Synthetic data only, its own database. Runs only when TIER2_INDEX_TEST_URL names 127.0.0.1 (the switch the
 * other *.mongo.test.ts use).
 */
import { afterAll, beforeAll, describe, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { paymentCentsCases, waafiPurchases, type PaymentCentsEngine } from "@/test-support/payment-cents-cases";

const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "payment_cents_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = local ? URL!.replace(/\/(\?|$)/, `/${DB}$1`) : "";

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

describe.skipIf(!local)("a Payment in cents and a settled balance, on a real mongod", { timeout: 120_000 }, () => {
  let prisma: PrismaClient;
  let engine: PaymentCentsEngine;
  beforeAll(async () => {
    process.env.DATABASE_URL = dbUrl;
    const { spawnSync } = await import("node:child_process");
    const path = await import("node:path");
    const push = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "push", "--skip-generate", "--accept-data-loss"], {
      cwd: path.resolve(__dirname, "..", "..", "..", ".."), env: { ...process.env, DATABASE_URL: dbUrl }, encoding: "utf8", timeout: 300_000,
    });
    if (push.status !== 0) throw new Error(`prisma db push failed: ${push.stderr || push.stdout}`);
    prisma = (await import("@/lib/prisma")).default;
    engine = { name: "mongo", prisma };
  }, 320_000);
  afterAll(async () => {
    await prisma?.$runCommandRaw({ dropDatabase: 1 });
    await prisma?.$disconnect();
  }, 60_000);

  paymentCentsCases(() => engine);
});
