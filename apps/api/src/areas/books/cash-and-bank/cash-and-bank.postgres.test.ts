/**
 * #205 (P3 M01): THE CASH & BANK CORE ON A REAL POSTGRESQL - every money 2xx, through the NestJS controller and the
 * infrastructure that wraps the books' own services, on the process's REAL client (src/lib/prisma.ts with
 * SUKAAN_DB=postgres: the translation shim and the ADR-018 omit included), against real tables. Plan 01 section 2
 * item 5: a FakePrisma test does not count for a 2xx that writes money.
 *
 *   1. POST /financial/accounts             the Account, its Opening Balance movement, its Ledger Account and the
 *                                           Opening Balance journal entry, balanced, in one transaction.
 *   2. POST .../:accountId/opening-balance  an account from before Opening Balances, with one movement: the balance
 *                                           moves, the movement's balanceAfter is re-based, the entry posts; again: 400.
 *   3. POST /financial/bank-deposits        both accounts move by `increment`, two movements, one journal entry; the
 *                                           refusals that need real ids (a source that is no account; a Transfer
 *                                           dated before the Books Start Date, which rolls back the BankDeposit).
 *   4. DELETE /financial/bank-deposits/:id  both accounts and the entry reversed, the Transfer retired.
 *   5. THE RACE: two Transfers into ONE Account at once (src/test-support/pg-race.ts: A held uncommitted until B waits
 *      on its row lock). Account.balance is both amounts, each balanceAfter is the running balance in commit order
 *      (`balance: { increment }`, then the row read back), and B was re-run - never last-writer-wins (F2, ruling 2).
 *   6. What the write comparator cannot send (bindings.ts): a LIVE payment method's name again (P2002, 500 on both
 *      engines); a DELETED one's name again (owner ruling 8: 201 here, the live index is partial); an association's
 *      account refused by name (ASSOCIATION_ACCOUNT_NOT_DELETABLE) once its Book is visible.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (scripts/suite-shards.js POSTGRES_SUITES). Makes and
 * drops its own schema, `p3_205_cash_bank_<pid>`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { dropScratchSchema, hexId, insertRow, makeScratchSchema, PG_URL, race, record, type Raw } from "@/test-support/pg-race";

vi.mock("@/lib/prisma", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/prisma")>();
  const { observeTransactions } = await import("@/test-support/pg-race");
  return { ...mod, default: observeTransactions(mod.default as object) };
});

const SCHEMA = `p3_205_cash_bank_${process.pid}`;
const C = hexId(0xc205);
const ADMIN = hexId(0xad205);
const START = new Date("2026-08-01T00:00:00.000Z");

type Ctl = import("./presentation/cash-and-bank.controller").CashAndBankController;
type Books = import("./infrastructure/service.cash-and-bank-books").ServiceCashAndBankBooks;
type Answer = { status: number; body: Record<string, unknown> };

let raw: Raw;
let ctl: Ctl;
let books: Books;
let prisma: { $disconnect: () => Promise<void> };

/** One handler call, as the composition root makes it after the mount's guards: req.user is the Company's admin. */
async function call(handler: (req: Request, res: Response) => Promise<unknown>, input: { body?: unknown; params?: Record<string, string>; query?: Record<string, string> } = {}): Promise<Answer> {
  const out: Answer = { status: 0, body: {} };
  const res = {
    status(code: number) {
      out.status = code;
      return this;
    },
    json(payload: Record<string, unknown>) {
      out.body = payload;
      return this;
    },
  } as unknown as Response;
  const req = { user: { id: ADMIN, companyId: C, role: "ADMIN" }, body: input.body ?? {}, params: input.params ?? {}, query: input.query ?? {} } as unknown as Request;
  await handler.call(ctl, req, res);
  return out;
}

const q = <T>(sql: string, ...v: unknown[]) => raw.$queryRawUnsafe<T[]>(sql, ...v);
const accountRow = async (name: string) =>
  (await q<{ id: string; balance: number; opening_balance: number | null; opening_date: Date | null }>(`SELECT id, balance, opening_balance, opening_date FROM account WHERE company_id = $1 AND name = $2`, C, name))[0];
const movements = async (accountId: string) =>
  q<{ amount: number; type: string; balance_after: number; reference_type: string | null }>(
    `SELECT amount, type::text AS type, balance_after, reference_type FROM account_transaction WHERE account_id = $1 ORDER BY created_at, balance_after`,
    accountId,
  );
const entries = async (sourceId: string) =>
  q<{ id: string; source_type: string; total_amount: number; reversal_of_id: string | null; reversed_at: Date | null; debits: number; credits: number }>(
    `SELECT e.id, e.source_type, e.total_amount, e.reversal_of_id, e.reversed_at,
            (SELECT coalesce(sum(l.debit),0) FROM journal_line l WHERE l.journal_entry_id = e.id) AS debits,
            (SELECT coalesce(sum(l.credit),0) FROM journal_line l WHERE l.journal_entry_id = e.id) AS credits
       FROM journal_entry e WHERE e.company_id = $1 AND e.source_id = $2 ORDER BY e.created_at`,
    C,
    sourceId,
  );

/** An account as the app opens one (its Opening Balance movement, its Ledger Account), dated before the Books Start Date. */
const fixtureAccount = async (name: string, balance: number) => {
  const r = await call(ctl.createAccount, { body: { name, type: "BANK", openingBalance: balance, openingDate: "2026-07-28" } });
  if (r.status !== 201) throw new Error(`opening ${name}: ${r.status} ${JSON.stringify(r.body)}`);
  return (r.body.data as { id: string }).id;
};
/** An account's movements other than its Opening Balance, in order. */
const transfers = async (accountId: string) => (await movements(accountId)).filter((m) => m.reference_type !== "OPENING_BALANCE");

describe.skipIf(!PG_URL)("#205 the Cash & Bank core on a real PostgreSQL", { timeout: 120_000 }, () => {
  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    // migrations-postgres/0002 replaces PaymentMethod's full unique index with the partial live one; the scratch DDL
    // keeps CREATE statements only, so the DROP is made here as 0002 makes it.
    await raw.$executeRawUnsafe(`DROP INDEX IF EXISTS "payment_method_company_id_name_key"`);
    await insertRow(raw, SCHEMA, "company", { id: C, name: "M01 Company", currency: "USD", timezone: "Africa/Mogadishu", is_active: true, updated_at: START });
    await insertRow(raw, SCHEMA, "books_settings", { id: hexId(0xb205), company_id: C, books_start_date: START, updated_at: START });
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    vi.resetModules();
    const { ServiceCashAndBankBooks } = await import("./infrastructure/service.cash-and-bank-books");
    const { CashAndBankController } = await import("./presentation/cash-and-bank.controller");
    books = new ServiceCashAndBankBooks();
    ctl = new CashAndBankController(books);
    prisma = (await import("@/lib/prisma")).default as unknown as typeof prisma;
  }, 180_000);

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  it("1. POST /accounts: the Account, its Opening Balance movement, its Ledger Account and a balanced journal entry", async () => {
    const r = await call(ctl.createAccount, { body: { name: "M01 Savings", code: "SAV", type: "BANK", openingBalance: 5000.25, openingDate: "2026-09-01" } });
    expect(r.status).toBe(201);
    const a = await accountRow("M01 Savings");
    expect([a.balance, a.opening_balance]).toEqual([5000.25, 5000.25]);
    expect((await movements(a.id)).map((m) => [m.amount, m.type, m.balance_after, m.reference_type])).toEqual([[5000.25, "CREDIT", 5000.25, "OPENING_BALANCE"]]);
    expect(await q(`SELECT count(*)::int AS n FROM ledger_account WHERE cash_and_bank_account_id = $1`, a.id)).toEqual([{ n: 1 }]);
    const [e] = await entries(a.id);
    expect([e.total_amount, e.debits, e.credits]).toEqual([5000.25, 5000.25, 5000.25]);
    // Its code again: 409 before anything is written.
    const twin = await call(ctl.createAccount, { body: { name: "M01 Twin", code: " SAV ", openingBalance: 1, openingDate: "2026-09-01" } });
    expect(twin.status).toBe(409);
    expect(await accountRow("M01 Twin")).toBeUndefined();
    // A rule broken inside the transaction rolls the Account back.
    const future = await call(ctl.createAccount, { body: { name: "M01 Future", openingBalance: 1, openingDate: "2099-01-01" } });
    expect(future.status).toBe(400);
    expect(await accountRow("M01 Future")).toBeUndefined();
  });

  it("2. POST /:accountId/opening-balance: the balance moves, the earlier movement is re-based, the entry posts; a second is refused", async () => {
    const id = hexId(0xacc2051);
    await insertRow(raw, SCHEMA, "account", { id, company_id: C, name: "M01 Legacy", type: "CASH", balance: 250, is_active: true, is_deleted: false, updated_at: START });
    await insertRow(raw, SCHEMA, "account_transaction", { id: hexId(0xa7205), company_id: C, account_id: id, amount: 250, type: "CREDIT", balance_after: 250, created_at: new Date("2026-09-10T09:00:00.000Z") });
    const r = await call(ctl.setAccountOpeningBalance, { params: { accountId: id }, body: { openingBalance: 100.1, openingDate: "2026-09-01" } });
    expect(r.status).toBe(200);
    const a = await accountRow("M01 Legacy");
    expect([a.balance, a.opening_balance]).toEqual([350.1, 100.1]);
    expect((await movements(id)).map((m) => [m.amount, m.balance_after])).toEqual([[100.1, 100.1], [250, 350.1]]);
    const [e] = await entries(id);
    expect([e.total_amount, e.debits, e.credits]).toEqual([100.1, 100.1, 100.1]);
    const again = await call(ctl.setAccountOpeningBalance, { params: { accountId: id }, body: { openingBalance: 5, openingDate: "2026-09-01" } });
    expect(again.status).toBe(400);
    expect((await accountRow("M01 Legacy")).balance).toBe(350.1);
  });

  it("3-4. POST /bank-deposits moves both accounts and posts; DELETE reverses both and the entry, and retires the Transfer", async () => {
    const from = await fixtureAccount("M01 Cash box", 1000);
    const to = await fixtureAccount("M01 Bank", 2000);
    const r = await call(ctl.createBankDeposit, { body: { amount: 250.5, depositedAt: "2026-11-15", fromAccountId: from, toAccountId: to, referenceNumber: "M01-T1" } });
    expect(r.status).toBe(201);
    const dep = (r.body.data as { id: string }).id;
    expect([(await accountRow("M01 Cash box")).balance, (await accountRow("M01 Bank")).balance]).toEqual([749.5, 2250.5]);
    expect((await transfers(from)).map((m) => [m.type, m.amount, m.balance_after])).toEqual([["DEBIT", 250.5, 749.5]]);
    expect((await transfers(to)).map((m) => [m.type, m.amount, m.balance_after])).toEqual([["CREDIT", 250.5, 2250.5]]);
    const [posted] = await entries(dep);
    expect([posted.source_type, posted.total_amount, posted.debits, posted.credits]).toEqual(["TRANSFER", 250.5, 250.5, 250.5]);

    // The refusals that need real ids: a source that is no account; a date before the Books Start Date (rolled back).
    const noSource = await call(ctl.createBankDeposit, { body: { amount: 1, depositedAt: "2026-11-15", fromAccountId: hexId(0xdead), toAccountId: to } });
    expect([noSource.status, noSource.body.error]).toEqual([400, "Source Cash & Bank Account not found"]);
    const early = await call(ctl.createBankDeposit, { body: { amount: 1, depositedAt: "2026-07-01", fromAccountId: from, toAccountId: to, referenceNumber: "M01-EARLY" } });
    expect(early.status).toBe(400);
    expect(await q(`SELECT count(*)::int AS n FROM bank_deposit WHERE reference_number = 'M01-EARLY'`)).toEqual([{ n: 0 }]);

    const d = await call(ctl.deleteBankDeposit, { params: { depositId: dep } });
    expect(d.status).toBe(200);
    expect([(await accountRow("M01 Cash box")).balance, (await accountRow("M01 Bank")).balance]).toEqual([1000, 2000]);
    const after = await entries(dep);
    expect(after).toHaveLength(2);
    expect(after[0].reversed_at).not.toBeNull();
    expect(after[1].reversal_of_id).toBe(after[0].id);
    expect(await q(`SELECT is_deleted FROM bank_deposit WHERE id = $1`, dep)).toEqual([{ is_deleted: true }]);
    expect((await call(ctl.deleteBankDeposit, { params: { depositId: dep } })).status).toBe(404);
  });

  it("5. THE RACE: two Transfers into one Account at once - both land, balanceAfter runs in commit order, B is re-run", async () => {
    const a = await fixtureAccount("M01 Race A", 500);
    const b = await fixtureAccount("M01 Race B", 500);
    const into = await fixtureAccount("M01 Race Into", 0);
    const transfer = (from: string, amount: number, ref: string) =>
      books.recordTransfer(C, { amount, depositedAt: new Date("2026-11-20T00:00:00.000Z"), fromAccountId: from, toAccountId: into, referenceNumber: ref }, ADMIN);
    const out = await race(raw, SCHEMA, () => transfer(a, 100, "M01-RACE-A"), () => transfer(b, 40, "M01-RACE-B"));
    const balance = (await accountRow("M01 Race Into")).balance;
    const rows = await transfers(into);
    record("m01-two-transfers-one-account", { ...out, balance, rows });
    expect([out.a.ok, out.b.ok]).toEqual([true, true]);
    expect(balance).toBe(140);
    expect(rows.map((r) => [r.amount, r.balance_after])).toEqual([[100, 100], [40, 140]]);
    expect(out.attempts).toEqual({ A: 1, B: 2 });
    expect(await q(`SELECT count(*)::int AS n FROM journal_entry WHERE company_id = $1 AND source_type = 'TRANSFER' AND reversal_of_id IS NULL AND source_id IN (SELECT id FROM bank_deposit WHERE reference_number LIKE 'M01-RACE-%')`, C)).toEqual([{ n: 2 }]);
  });

  it("6a. payment methods: a live name again is P2002 and 500; a deleted one's name is reusable (owner ruling 8)", async () => {
    expect((await call(ctl.createPaymentMethod, { body: { name: "M01 Zaad" } })).status).toBe(201);
    expect((await call(ctl.createPaymentMethod, { body: { name: "M01 Zaad" } })).status).toBe(500);
    const [{ id }] = await q<{ id: string }>(`SELECT id FROM payment_method WHERE company_id = $1 AND name = 'M01 Zaad'`, C);
    expect((await call(ctl.deletePaymentMethod, { params: { methodId: id } })).status).toBe(200);
    expect((await call(ctl.createPaymentMethod, { body: { name: "M01 Zaad" } })).status).toBe(201);
    expect(await q(`SELECT is_deleted FROM payment_method WHERE company_id = $1 AND name = 'M01 Zaad' ORDER BY is_deleted DESC`, C)).toEqual([{ is_deleted: true }, { is_deleted: false }]);
    // A rename onto another live name: 500; onto a deleted one's: 200.
    expect((await call(ctl.createPaymentMethod, { body: { name: "M01 Keep" } })).status).toBe(201);
    const [{ id: keep }] = await q<{ id: string }>(`SELECT id FROM payment_method WHERE company_id = $1 AND name = 'M01 Keep'`, C);
    expect((await call(ctl.updatePaymentMethod, { params: { methodId: keep }, body: { name: "M01 Zaad" } })).status).toBe(500);
    expect((await call(ctl.createPaymentMethod, { body: { name: "M01 Gone" } })).status).toBe(201);
    const [{ id: gone }] = await q<{ id: string }>(`SELECT id FROM payment_method WHERE company_id = $1 AND name = 'M01 Gone'`, C);
    expect((await call(ctl.deletePaymentMethod, { params: { methodId: gone } })).status).toBe(200);
    expect((await call(ctl.updatePaymentMethod, { params: { methodId: keep }, body: { name: "M01 Gone" } })).status).toBe(200);
  });

  it("6b. an association's account is refused by name once its Book is visible, and nothing is deleted", async () => {
    const id = await fixtureAccount("M01 Assoc money", 10);
    await raw.$executeRawUnsafe(`UPDATE account SET book_ref = 'assoc:${hexId(0xa55)}' WHERE id = $1`, id);
    const { CashAndBankController } = await import("./presentation/cash-and-bank.controller");
    // The assoc Module released and used by the Company is entitlement state this schema does not hold; the
    // visibility answer is the only thing replaced - the bookRef read and the refusal are the real ones.
    const visible = Object.create(books, { accountVisible: { value: async () => true } }) as Books;
    const saved = ctl;
    ctl = new CashAndBankController(visible);
    try {
      const r = await call(ctl.deleteAccount, { params: { accountId: id } });
      expect([r.status, r.body.code]).toEqual([400, "ASSOCIATION_ACCOUNT_NOT_DELETABLE"]);
      expect(await q(`SELECT is_deleted FROM account WHERE id = $1`, id)).toEqual([{ is_deleted: false }]);
    } finally {
      ctl = saved;
    }
    // Without the Module, the account is not visible: 404.
    expect((await call(ctl.deleteAccount, { params: { accountId: id } })).status).toBe(404);
  });

  it("7. #211 FIXED: two DELETEs of one Transfer at once - both pass the live read, ONE reverses the accounts and the entry, the other changes nothing", async () => {
    // #211 pinned the defect here (M01, #209): undoTransfer never re-read isDeleted inside its transaction, so B,
    // re-run after A committed, reversed both accounts a second time (1750/1250, four reversal movements) while the
    // journal entry was reversed once. Now undoTransfer first claims the Transfer with a conditional retire
    // (isDeleted false -> true): B's claim waits on A's bank_deposit row, A commits, B's REPEATABLE READ transaction
    // conflicts and is re-run, its claim finds the Transfer retired, and B returns false with nothing written - which
    // the controller answers 404, as a sequential second DELETE is answered.
    const from = await fixtureAccount("M01 Undo From", 1000);
    const to = await fixtureAccount("M01 Undo To", 2000);
    const t = await books.recordTransfer(C, { amount: 750, depositedAt: new Date("2026-11-21T00:00:00.000Z"), fromAccountId: from, toAccountId: to, referenceNumber: "M01-UNDO-RACE" }, ADMIN);
    const live = await books.liveTransfer(C, (t as { id: string }).id);
    expect(live).not.toBeNull();
    const out = await race(raw, SCHEMA, () => books.undoTransfer(C, live!, ADMIN), () => books.undoTransfer(C, live!, ADMIN));
    const balances = [(await accountRow("M01 Undo From")).balance, (await accountRow("M01 Undo To")).balance];
    const reversals = await q<{ n: number }>(`SELECT count(*)::int AS n FROM account_transaction WHERE reference_id = $1 AND reference_type = 'BANK_DEPOSIT_REVERSAL'`, live!.id);
    const journal = await entries(live!.id);
    record("m01-two-transfer-deletes-one-transfer", { ...out, balances, reversals, journal: journal.map((e) => [e.source_type, e.total_amount, e.reversal_of_id !== null]) });
    expect(out.releasedBecause).toBe("B waits on a lock");
    expect([out.a.ok, out.b.ok]).toEqual([true, true]);
    // A undid it; B, re-run after A committed, found it retired and did nothing.
    expect([out.a.ok && out.a.value, out.b.ok && out.b.value]).toEqual([true, false]);
    expect(out.attempts).toEqual({ A: 1, B: 2 });
    // Each account reversed once (1000 - 750 + 750; 2000 + 750 - 750): back to where it started, as the ledger is.
    expect(balances).toEqual([1000, 2000]);
    expect(reversals).toEqual([{ n: 2 }]);
    // ... and the journal entry is reversed once: the original and one reversal.
    expect(journal.map((e) => e.reversal_of_id !== null)).toEqual([false, true]);
    expect(await q(`SELECT is_deleted FROM bank_deposit WHERE id = $1`, live!.id)).toEqual([{ is_deleted: true }]);
    // The losing request's HTTP answer is the sequential second DELETE's: 404, nothing written.
    const again = await call(ctl.deleteBankDeposit, { params: { depositId: live!.id } });
    expect([again.status, again.body.error]).toEqual([404, "Transfer not found"]);
    expect(await q<{ n: number }>(`SELECT count(*)::int AS n FROM account_transaction WHERE reference_id = $1 AND reference_type = 'BANK_DEPOSIT_REVERSAL'`, live!.id)).toEqual([{ n: 2 }]);
  });

  it("7b. #211: the controller's not-found branch - a stale live read of a Transfer an earlier undo already retired answers 404, nothing written", async () => {
    // Not a race: an undo completes first, then the controller runs with a live read that still returns the Transfer
    // (stubbed stale), so undoTransfer finds it retired inside its transaction and returns false. This proves the
    // controller's answer to false - 404 "Transfer not found", the sequential second DELETE's - and that nothing is
    // written. The race itself, and its loser returning false, is test 7.
    const from = await fixtureAccount("M01 Undo404 From", 300);
    const to = await fixtureAccount("M01 Undo404 To", 0);
    const t = await books.recordTransfer(C, { amount: 120, depositedAt: new Date("2026-11-21T00:00:00.000Z"), fromAccountId: from, toAccountId: to, referenceNumber: "M01-UNDO-404" }, ADMIN);
    const id = (t as { id: string }).id;
    const live = await books.liveTransfer(C, id);
    const stale = Object.create(books, { liveTransfer: { value: async () => live } }) as Books;
    expect(await books.undoTransfer(C, live!, ADMIN)).toBe(true);
    const { CashAndBankController } = await import("./presentation/cash-and-bank.controller");
    const saved = ctl;
    ctl = new CashAndBankController(stale);
    try {
      const r = await call(ctl.deleteBankDeposit, { params: { depositId: id } });
      expect([r.status, r.body]).toEqual([404, { success: false, error: "Transfer not found" }]);
    } finally {
      ctl = saved;
    }
    expect([(await accountRow("M01 Undo404 From")).balance, (await accountRow("M01 Undo404 To")).balance]).toEqual([300, 0]);
    expect(await q<{ n: number }>(`SELECT count(*)::int AS n FROM account_transaction WHERE reference_id = $1 AND reference_type = 'BANK_DEPOSIT_REVERSAL'`, id)).toEqual([{ n: 2 }]);
  });

  it("8. a running balance from a noisy sum: MEASURED - PostgreSQL keeps the Account's exact sum, balanceAfter arrives rounded", async () => {
    // Review S5 (README finding 1). The balance is written as a SQL literal (no client parameter), a Transfer adds 0.1
    // through the app, and both columns are read as text - PostgreSQL prints a float8 shortest-exact. Measured on
    // 17 Dec: Account.balance (an increment computed in the database) is the exact double sum 20757.499999999996, but
    // balanceAfter (the app writes the balance it read back, as a client parameter) is stored 20757.5. And a client
    // parameter alone, 20757.399999999998, is stored 20757.4: the Prisma PostgreSQL client sends a float with fewer
    // digits than a double holds - the same shift the fixture loader showed. On MongoDB both are the exact double.
    // A one-ulp difference, far below a cent; recorded here so a later money slice comparing floats byte for byte knows.
    const from = await fixtureAccount("M01 Noisy From", 100);
    const to = await fixtureAccount("M01 Noisy To", 0);
    await raw.$executeRawUnsafe(`UPDATE account SET balance = 20757.399999999998::float8 WHERE id = $1`, to);
    const [seeded] = await q<{ b: string }>(`SELECT balance::text AS b FROM account WHERE id = $1`, to);
    expect(seeded.b).toBe("20757.399999999998");
    await books.recordTransfer(C, { amount: 0.1, depositedAt: new Date("2026-11-22T00:00:00.000Z"), fromAccountId: from, toAccountId: to, referenceNumber: "M01-NOISY" }, ADMIN);
    const [row] = await q<{ b: string; after: string }>(
      `SELECT a.balance::text AS b, t.balance_after::text AS after FROM account a JOIN account_transaction t ON t.account_id = a.id WHERE a.id = $1 AND t.reference_type = 'BANK_DEPOSIT'`,
      to,
    );
    await raw.$executeRawUnsafe(`UPDATE account SET description = $1::float8::text WHERE id = $2`, 20757.399999999998, from);
    const [param] = await q<{ d: string }>(`SELECT description AS d FROM account WHERE id = $1`, from);
    record("m01-noisy-running-balance", { seeded: seeded.b, balance: row.b, balanceAfter: row.after, jsSum: String(20757.399999999998 + 0.1), parameterStoredAs: param.d });
    expect(row.b).toBe(String(20757.399999999998 + 0.1));
    expect(row.after).toBe("20757.5");
    expect(param.d).toBe("20757.4");
    // At cents the two agree.
    expect(Math.round(Number(row.after) * 100)).toBe(Math.round(Number(row.b) * 100));
  });
});
