/**
 * The same cases as money-cents.postgres.test.ts, on a REAL local mongod, with the same seam mocked (see there).
 * Synthetic data only, its own database. Runs only when TIER2_INDEX_TEST_URL names 127.0.0.1 (the switch the other
 * *.mongo.test.ts use).
 */
import { afterAll, beforeAll, describe, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { moneyCentsCases, utilityPortal, type MoneyCentsEngine } from "@/test-support/money-cents-cases";

const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "money_cents_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = local ? URL!.replace(/\/(\?|$)/, `/${DB}$1`) : "";

vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));
vi.mock("@/controller/utility/utility.helpers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/controller/utility/utility.helpers")>()),
  resolveUtilityContext: async () => utilityPortal.ctx,
}));

describe.skipIf(!local)("money in cents on every route that moves it, on a real mongod", { timeout: 120_000 }, () => {
  let prisma: PrismaClient;
  let engine: MoneyCentsEngine;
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

  moneyCentsCases(() => engine);
});
