/**
 * The same cases as invoice-overlap.race.postgres.test.ts, on a REAL local mongod. Synthetic data only, its own
 * database. Runs only when TIER2_INDEX_TEST_URL names 127.0.0.1 (the switch the other *.mongo.test.ts use).
 */
import { afterAll, beforeAll, describe, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { sideErrors, type Raw } from "@/test-support/pg-race";
import { invoiceOverlapCases, type OverlapEngine } from "@/test-support/invoice-overlap-cases";

const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "invoice_overlap_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = local ? URL!.replace(/\/(\?|$)/, `/${DB}$1`) : "";

vi.mock("@/lib/prisma", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/prisma")>();
  const { observeTransactions } = await import("@/test-support/pg-race");
  const { watchPeriodReads } = await import("@/test-support/invoice-overlap-cases");
  return { ...mod, default: watchPeriodReads(observeTransactions(mod.default as object)) };
});
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

/** MongoDB refuses the second writer at once instead of making it wait: A is let go when B has been refused once. */
const refused = { $queryRawUnsafe: async () => [{ n: sideErrors("B") }] } as unknown as Raw;

describe.skipIf(!local)("two requests on one Invoice or rent period at once, on a real mongod", { timeout: 120_000 }, () => {
  let prisma: PrismaClient;
  let engine: OverlapEngine;
  beforeAll(async () => {
    process.env.DATABASE_URL = dbUrl;
    const { spawnSync } = await import("node:child_process");
    const path = await import("node:path");
    const push = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "push", "--skip-generate", "--accept-data-loss"], {
      cwd: path.resolve(__dirname, "..", "..", "..", ".."), env: { ...process.env, DATABASE_URL: dbUrl }, encoding: "utf8", timeout: 300_000,
    });
    if (push.status !== 0) throw new Error(`prisma db push failed: ${push.stderr || push.stdout}`);
    prisma = (await import("@/lib/prisma")).default;
    engine = { name: "mongo", prisma, raw: refused, schema: "" };
  }, 320_000);
  afterAll(async () => {
    await prisma?.$runCommandRaw({ dropDatabase: 1 });
    await prisma?.$disconnect();
  }, 60_000);

  invoiceOverlapCases(() => engine);
});
