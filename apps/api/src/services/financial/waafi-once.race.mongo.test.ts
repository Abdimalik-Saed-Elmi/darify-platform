/**
 * The same cases as waafi-once.race.postgres.test.ts, on a REAL local mongod, with the release's partial unique indexes
 * (scripts/indexes-up.ts) applied. Synthetic data only, its own database. Runs only when TIER2_INDEX_TEST_URL names
 * 127.0.0.1 (the switch the other *.mongo.test.ts use).
 */
import { afterAll, beforeAll, describe, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { sideErrors, type Raw } from "@/test-support/pg-race";
import { waafiOnceCases, type WaafiEngine } from "@/test-support/waafi-once-cases";

const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "waafi_once_test";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const dbUrl = local ? URL!.replace(/\/(\?|$)/, `/${DB}$1`) : "";

vi.mock("@/lib/prisma", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/prisma")>();
  const { observeTransactions } = await import("@/test-support/pg-race");
  const { watchReads } = await import("@/test-support/waafi-once-cases");
  return { ...mod, default: watchReads(observeTransactions(mod.default as object)) };
});
// Round 3: a case can make the audit entry fail, to see that what it records with is not kept either.
vi.mock("@/lib/audit-log-writer", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/audit-log-writer")>();
  const { auditMayFail } = await import("@/test-support/waafi-once-cases");
  return { ...mod, createAuditLog: auditMayFail(mod.createAuditLog) };
});
vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));

/** MongoDB refuses the second writer at once instead of making it wait: A is let go when B has been refused once. */
const refused = { $queryRawUnsafe: async () => [{ n: sideErrors("B") }] } as unknown as Raw;

describe.skipIf(!local)("WaafiPay once, on a real mongod", { timeout: 60_000 }, () => {
  let prisma: PrismaClient;
  let engine: WaafiEngine;
  beforeAll(async () => {
    process.env.DATABASE_URL = dbUrl;
    const { spawnSync } = await import("node:child_process");
    const path = await import("node:path");
    const push = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "push", "--skip-generate", "--accept-data-loss"], {
      cwd: path.resolve(__dirname, "..", "..", ".."), env: { ...process.env, DATABASE_URL: dbUrl }, encoding: "utf8", timeout: 300_000,
    });
    if (push.status !== 0) throw new Error(`prisma db push failed: ${push.stderr || push.stdout}`);
    prisma = (await import("@/lib/prisma")).default;
    const { applyPartialUniqueIndexes } = await import("@/lib/partial-unique-indexes");
    const out = await applyPartialUniqueIndexes((command) => prisma.$runCommandRaw(command as never), new Date("2020-01-01T00:00:00Z"));
    if (!out.ok) throw new Error(`indexes-up failed: ${JSON.stringify(out.reports)}`);
    engine = { name: "mongo", prisma, raw: refused, schema: "" };
  }, 320_000);
  afterAll(async () => {
    await prisma?.$runCommandRaw({ dropDatabase: 1 });
    await prisma?.$disconnect();
  }, 60_000);

  waafiOnceCases(() => engine);
});
