import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ default: {} }));

/**
 * F2 (owner ruling 2): what the money runner re-runs, per engine. The PostgreSQL shapes are the ones measured on a real
 * PostgreSQL (docs/docs/findings/P3-F2-pg-money-concurrency/after-fix/run-1/measure/probe-*.json); on MongoDB nothing
 * the rule recognised before changes, and nothing new is recognised.
 */
const DEADLOCK = Object.assign(new Error('Error occurred during query execution: ConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "40P01", message: "deadlock detected", severity: "ERROR" }) })'), {
  name: "PrismaClientUnknownRequestError",
});
const SERIALIZATION = Object.assign(new Error("Transaction failed due to a write conflict or a deadlock. Please retry your transaction"), { code: "P2034", meta: { modelName: "Account" } });
const MONGO_CONFLICT = Object.assign(new Error("WriteConflict error: this operation conflicted with another operation. Please retry your operation or multi-document transaction."), {});
const UNIQUE = Object.assign(new Error("Unique constraint failed"), { code: "P2002" });

async function ruleOn(db: "postgres" | "") {
  vi.stubEnv("SUKAAN_DB", db);
  vi.resetModules();
  return (await import("./cash-and-bank-rules")).isRetryableWriteConflict;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("isRetryableWriteConflict (F2)", () => {
  it("on PostgreSQL: a serialization failure (P2034) and a deadlock (40P01, no Prisma code) are re-run; a unique violation is not", async () => {
    const rule = await ruleOn("postgres");
    expect(rule(SERIALIZATION)).toBe(true);
    expect(rule(DEADLOCK)).toBe(true);
    expect(rule(UNIQUE)).toBe(false);
  });

  it("on PostgreSQL: a business refusal that merely contains 40001 or 40P01 is NOT re-run (the Fable review of #199)", async () => {
    const rule = await ruleOn("postgres");
    expect(rule(new Error("This would pay 40001.00 of water on INV-7, which billed only 100.00"))).toBe(false);
    expect(rule(new Error("Insufficient balance in Bank 40001"))).toBe(false);
    expect(rule(new Error("Invoice INV-40001 is already paid"))).toBe(false);
    expect(rule(new Error("Invalid value: amount: 40001, account 40P01"))).toBe(false);
  });

  it("on MongoDB: exactly as before - P2034 and the write-conflict message are re-run, and a PostgreSQL deadlock message is not", async () => {
    const rule = await ruleOn("");
    expect(rule(SERIALIZATION)).toBe(true);
    expect(rule(MONGO_CONFLICT)).toBe(true);
    expect(rule(DEADLOCK)).toBe(false);
    expect(rule(UNIQUE)).toBe(false);
  });
});

describe("withCashAndBankTransaction's call (F2)", () => {
  async function callsOn(db: "postgres" | "") {
    vi.stubEnv("SUKAAN_DB", db);
    vi.resetModules();
    const { withCashAndBankTransaction } = await import("./cash-and-bank-posting.service");
    const calls: unknown[][] = [];
    let failFirst = true;
    const client = {
      $transaction: async (...args: unknown[]) => {
        calls.push(args.slice(1));
        if (failFirst) {
          failFirst = false;
          throw SERIALIZATION;
        }
        return "done";
      },
    };
    const out = await withCashAndBankTransaction(async () => "done", { client: client as never });
    return { out, calls };
  }

  it("on PostgreSQL: every attempt runs at REPEATABLE READ, and a collision is re-run", async () => {
    expect(await callsOn("postgres")).toEqual({ out: "done", calls: [[{ isolationLevel: "RepeatableRead" }], [{ isolationLevel: "RepeatableRead" }]] });
  });

  it("on MongoDB: the call is exactly as before - the work alone, no options", async () => {
    expect(await callsOn("")).toEqual({ out: "done", calls: [[], []] });
  });

  it("the retries are bounded: a collision on every attempt is thrown after maxAttempts", async () => {
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.resetModules();
    const { withCashAndBankTransaction } = await import("./cash-and-bank-posting.service");
    let attempts = 0;
    const client = { $transaction: async () => { attempts++; throw DEADLOCK; } };
    await expect(withCashAndBankTransaction(async () => "never", { client: client as never, maxAttempts: 3 })).rejects.toBe(DEADLOCK);
    expect(attempts).toBe(3);
  });
});
