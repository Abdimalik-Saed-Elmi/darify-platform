/**
 * F2 (phase 3; owner ruling 2, 16 Dec: "two money transactions colliding on PostgreSQL are resolved as on MongoDB:
 * one is retried, never last-writer-wins"): THE MONEY RUNNER'S OWN RACES, ON A REAL POSTGRESQL.
 *
 * `withCashAndBankTransaction` (and `withStockTransaction`, which is it) re-runs a transaction that
 * `isRetryableWriteConflict` recognises. MongoDB aborts the second of two transactions that write one document with a
 * write conflict (P2034); the re-run reads what the first committed. This file forces the same collisions on
 * PostgreSQL through that runner (src/test-support/pg-race.ts: A is held uncommitted after its work until B is
 * seen waiting on A's row lock) and asserts MongoDB's answer:
 *
 *   1. HOW PRISMA 6.12 REPORTS THEM - a serialization failure (SQLSTATE 40001) and a deadlock (40P01), each
 *      recognised by `isRetryableWriteConflict`.
 *   2. TWO POSTINGS ON ONE ACCOUNT - Account.balance and each AccountTransaction.balanceAfter come out as the two
 *      postings in commit order; two debits under `requireFunds` cannot both take the same money; and B is
 *      re-run (2 attempts), as on MongoDB.
 *   3. TWO DOCUMENTS TAKING A NUMBER - `nextDocumentNumber` (document-numbering.ts) and `allocateSaleNumber`
 *      (sale-number.service.ts): two numbers, never one twice, the counter at 2; B is re-run.
 *   4. THE TWO PER-RECORD GUARDS documented as relying on the write conflict - pm's `claimUnitLetting` and the
 *      books' `claimBooksRepost`: the second transaction's in-transaction re-check sees the first's row, so a
 *      check-then-write behind the guard writes ONE row, not two.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (registered in scripts/suite-shards.js
 * POSTGRES_SUITES). Makes and drops its own schema, `f2_money_<pid>`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { dropScratchSchema, hexId, insertRow, makeScratchSchema, PG_URL, race, record, type Raw } from "@/test-support/pg-race";

vi.mock("@/lib/prisma", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/prisma")>();
  const { observeTransactions } = await import("@/test-support/pg-race");
  return { ...mod, default: observeTransactions(mod.default as object) };
});

const SCHEMA = `f2_money_${process.pid}`;
const C = hexId(0xc0f2);
const NOW = new Date("2026-12-16T10:00:00.000Z");

type Svc = {
  prisma: import("@prisma/client").PrismaClient;
  run: typeof import("./cash-and-bank-posting.service").withCashAndBankTransaction;
  post: typeof import("./cash-and-bank-posting.service").postCashAndBank;
  conflict: typeof import("./cash-and-bank-rules").isRetryableWriteConflict;
  REF: typeof import("./cash-and-bank-rules").CASH_AND_BANK_REFERENCE;
  nextNumber: typeof import("@/services/books/document-numbering").nextDocumentNumber;
  ensureSaleCounter: typeof import("@/services/shop/sale-number.service").ensureSaleCounter;
  allocateSaleNumber: typeof import("@/services/shop/sale-number.service").allocateSaleNumber;
  stock: typeof import("@/services/stock/stock.service").withStockTransaction;
  ensureLetting: typeof import("@/business/pm/reservation/unit-letting-guard").ensureUnitLettingGuard;
  claimLetting: typeof import("@/business/pm/reservation/unit-letting-guard").claimUnitLetting;
  repostGuard: typeof import("@/services/books/repost-guard");
};

let raw: Raw;
let svc: Svc;

describe.skipIf(!PG_URL)("F2: the money runner's races on a real PostgreSQL", { timeout: 120_000 }, () => {
  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.resetModules();
    const posting = await import("./cash-and-bank-posting.service");
    const rules = await import("./cash-and-bank-rules");
    const sale = await import("@/services/shop/sale-number.service");
    const letting = await import("@/business/pm/reservation/unit-letting-guard");
    svc = {
      prisma: (await import("@/lib/prisma")).default as unknown as Svc["prisma"],
      run: posting.withCashAndBankTransaction,
      post: posting.postCashAndBank,
      conflict: rules.isRetryableWriteConflict,
      REF: rules.CASH_AND_BANK_REFERENCE,
      nextNumber: (await import("@/services/books/document-numbering")).nextDocumentNumber,
      ensureSaleCounter: sale.ensureSaleCounter,
      allocateSaleNumber: sale.allocateSaleNumber,
      stock: (await import("@/services/stock/stock.service")).withStockTransaction,
      ensureLetting: letting.ensureUnitLettingGuard,
      claimLetting: letting.claimUnitLetting,
      repostGuard: await import("@/services/books/repost-guard"),
    };
  }, 180_000);

  afterAll(async () => {
    if (svc) await svc.prisma.$disconnect();
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  let n = 0;
  const account = async (balance: number) => {
    const id = hexId(0xacc000 + ++n);
    await insertRow(raw, SCHEMA, "account", { id, company_id: C, name: `F2 account ${n}`, balance, is_active: true, is_deleted: false, updated_at: NOW });
    return id;
  };
  const balanceOf = async (id: string) => (await raw.$queryRawUnsafe<Array<{ b: number }>>(`SELECT balance AS b FROM account WHERE id = $1`, id))[0].b;
  const ledgerOf = async (id: string) =>
    raw.$queryRawUnsafe<Array<{ amount: number; type: string; balance_after: number }>>(
      `SELECT amount, type::text AS type, balance_after FROM account_transaction WHERE account_id = $1 ORDER BY balance_after`,
      id,
    );
  const credit = (accountId: string, amount: number, requireFunds = false, type: "CREDIT" | "DEBIT" = "CREDIT") =>
    svc.run((tx) => svc.post(tx, { companyId: C, entries: [{ accountId, type, amount }], referenceType: svc.REF.PAYMENT, referenceId: hexId(amount), requireFunds }));

  describe("1. how Prisma 6.12 reports a PostgreSQL collision", () => {
    it("a serialization failure (two REPEATABLE READ writers of one row): the second's error is recognised as a retryable write conflict", async () => {
      const id = await account(0);
      const rr = { isolationLevel: "RepeatableRead" } as const;
      const bump = (tx: import("@prisma/client").Prisma.TransactionClient) => tx.account.update({ where: { id }, data: { balance: { increment: 1 } } });
      const out = await race(
        raw,
        SCHEMA,
        () => svc.prisma.$transaction((tx) => bump(tx), rr),
        () => svc.prisma.$transaction(async (tx) => {
          await tx.account.findFirst({ where: { id } }); // the snapshot, before A commits
          return bump(tx);
        }, rr),
      );
      record("probe-serialization-failure", { releasedBecause: out.releasedBecause, a: out.a.ok, b: out.b.ok ? "committed" : out.b.error });
      expect(out.a.ok).toBe(true);
      expect(out.b.ok).toBe(false);
      if (out.b.ok) return;
      expect(svc.conflict(out.b.thrown)).toBe(true);
    });

    it("a deadlock (two writers taking two rows in opposite orders): the loser's error is recognised as a retryable write conflict", async () => {
      const x = await account(0);
      const y = await account(0);
      let aHasX!: () => void;
      let bHasY!: () => void;
      const aReady = new Promise<void>((r) => (aHasX = r));
      const bReady = new Promise<void>((r) => (bHasY = r));
      const step = (tx: import("@prisma/client").Prisma.TransactionClient, id: string) => tx.account.update({ where: { id }, data: { balance: { increment: 1 } } });
      const settle = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);
      const [ea, eb] = await Promise.all([
        settle(svc.prisma.$transaction(async (tx) => { await step(tx, x); aHasX(); await bReady; await step(tx, y); }, { timeout: 20_000 })),
        settle(svc.prisma.$transaction(async (tx) => { await step(tx, y); bHasY(); await aReady; await step(tx, x); }, { timeout: 20_000 })),
      ]);
      const errors = [ea, eb].filter((e) => e !== null);
      const { describeError } = await import("@/test-support/pg-race");
      record("probe-deadlock", { errors: errors.map(describeError) });
      expect(errors).toHaveLength(1);
      expect(svc.conflict(errors[0])).toBe(true);
    });
  });

  describe("2. two postings on one Account", () => {
    it("two credits: the balance is both, each balanceAfter is the running balance in commit order, and B was re-run", async () => {
      const id = await account(0);
      const out = await race(raw, SCHEMA, () => credit(id, 100), () => credit(id, 50));
      const rows = await ledgerOf(id);
      const balance = await balanceOf(id);
      record("account-two-credits", { ...out, balance, rows });
      expect([out.a.ok, out.b.ok]).toEqual([true, true]);
      expect(balance).toBe(150);
      // A committed first (B waited on its row lock): 100, then 150.
      expect(rows.map((r) => [r.amount, r.balance_after])).toEqual([[100, 100], [50, 150]]);
      expect(out.releasedBecause).toBe("B waits on a lock");
      expect(out.attempts).toEqual({ A: 1, B: 2 });
    });

    it("two debits under requireFunds on 100: one takes 80, the other is refused, and one ledger row is written", async () => {
      const id = await account(100);
      const out = await race(raw, SCHEMA, () => credit(id, 80, true, "DEBIT"), () => credit(id, 80, true, "DEBIT"));
      const rows = await ledgerOf(id);
      const balance = await balanceOf(id);
      record("account-two-debits-require-funds", { ...out, balance, rows });
      expect(out.a.ok).toBe(true);
      expect(out.b.ok ? "committed" : out.b.error.message).toMatch(/Insufficient balance/);
      expect(balance).toBe(20);
      expect(rows.map((r) => [r.amount, r.balance_after])).toEqual([[80, 20]]);
      expect(out.attempts).toEqual({ A: 1, B: 2 });
    });
  });

  describe("3. two documents taking a number", () => {
    it("nextDocumentNumber: two numbers, never one twice; the counter is at 2 and B was re-run", async () => {
      const take = () => svc.run((tx) => svc.nextNumber(tx, { companyId: C, kind: "F2_RACE", period: "2026", floor: async () => 0 }));
      await svc.nextNumber(svc.prisma as never, { companyId: C, kind: "F2_RACE", period: "2026", floor: async () => 0 }); // the counter exists, at 1
      const out = await race(raw, SCHEMA, take, take);
      const counter = await raw.$queryRawUnsafe<Array<{ last_number: number }>>(`SELECT last_number FROM document_number_counter WHERE company_id = $1 AND kind = 'F2_RACE'`, C);
      record("document-number-two-takers", { ...out, counter });
      expect([out.a.ok && out.a.value, out.b.ok && out.b.value]).toEqual(["2", "3"]);
      expect(counter).toEqual([{ last_number: 3 }]);
      expect(out.attempts).toEqual({ A: 1, B: 2 });
    });

    it("allocateSaleNumber in the stock runner: two sale numbers, never one twice; B was re-run", async () => {
      await svc.ensureSaleCounter(svc.prisma as never, C);
      const sell = () => svc.stock((tx) => svc.allocateSaleNumber(tx, C));
      const out = await race(raw, SCHEMA, sell, sell);
      const counter = await raw.$queryRawUnsafe<Array<{ last_number: number }>>(`SELECT last_number FROM pos_sale_counter WHERE company_id = $1`, C);
      record("sale-number-two-sales", { ...out, counter });
      expect(out.a.ok && out.b.ok).toBe(true);
      if (!out.a.ok || !out.b.ok) return;
      expect(out.a.value).not.toBe(out.b.value);
      expect(counter).toEqual([{ last_number: 2 }]);
      expect(out.attempts).toEqual({ A: 1, B: 2 });
    });
  });

  describe("4. the per-record guards that rely on the write conflict", () => {
    /** The check-then-write a guard protects: count the marker rows, and write one only if there is none. */
    const markOnce = async (tx: import("@prisma/client").Prisma.TransactionClient, key: string) => {
      const seen = await tx.documentNumberCounter.count({ where: { companyId: C, kind: key } });
      if (seen > 0) return "seen";
      await tx.documentNumberCounter.create({ data: { companyId: C, kind: key, period: String(Math.random()), lastNumber: 0 } });
      return "wrote";
    };
    const marks = async (key: string) => (await raw.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM document_number_counter WHERE kind = $1`, key))[0].n;

    it("pm's unit-letting guard: the second transaction re-checks after the first, and writes nothing", async () => {
      const unitId = hexId(0x0a17);
      await svc.ensureLetting(svc.prisma as never, C, unitId);
      const let_ = () => svc.run(async (tx) => {
        await svc.claimLetting(tx, C, unitId);
        return markOnce(tx, "F2_LETTING");
      });
      const out = await race(raw, SCHEMA, let_, let_);
      const n = await marks("F2_LETTING");
      record("unit-letting-guard", { ...out, marks: n });
      expect([out.a.ok && out.a.value, out.b.ok && out.b.value]).toEqual(["wrote", "seen"]);
      expect(n).toBe(1);
      expect(out.attempts).toEqual({ A: 1, B: 2 });
    });

    it("the books re-post guard: the second transaction re-checks after the first, and writes nothing", async () => {
      await svc.repostGuard.ensureBooksRepostGuard(svc.prisma as never, C);
      const repost = () => svc.run(async (tx) => {
        await svc.repostGuard.claimBooksRepost(tx, C);
        return markOnce(tx, "F2_REPOST");
      });
      const out = await race(raw, SCHEMA, repost, repost);
      const n = await marks("F2_REPOST");
      record("books-repost-guard", { ...out, marks: n });
      expect([out.a.ok && out.a.value, out.b.ok && out.b.value]).toEqual(["wrote", "seen"]);
      expect(n).toBe(1);
      expect(out.attempts).toEqual({ A: 1, B: 2 });
    });
  });
});
