/**
 * WaafiPay charges once and refunds once, ON A REAL POSTGRESQL, through the app's own handlers and client. The cases
 * are src/test-support/waafi-once-cases.ts; WaafiPay is a server on 127.0.0.1.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `waafi_once_<pid>`.
 */
import { afterAll, beforeAll, describe, vi } from "vitest";
import { dropScratchSchema, makeScratchSchema, PG_URL } from "@/test-support/pg-race";
import { waafiOnceCases, type WaafiEngine } from "@/test-support/waafi-once-cases";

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

const SCHEMA = `waafi_once_${process.pid}`;

describe.skipIf(!PG_URL)("WaafiPay once, on a real PostgreSQL", { timeout: 60_000 }, () => {
  let engine: WaafiEngine;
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

  waafiOnceCases(() => engine);
});
