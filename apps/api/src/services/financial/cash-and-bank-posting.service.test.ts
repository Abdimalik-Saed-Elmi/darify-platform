import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import {
  CASH_AND_BANK_RETRY_BUDGET_MS,
  CASH_AND_BANK_RETRY_MAX_ATTEMPTS,
  onCashAndBankPosted,
  postCashAndBank,
  postOpeningBalance,
  withCashAndBankTransaction,
  type TransactionRunner,
} from "./cash-and-bank-posting.service";
import { orderStatementTransactions } from "./cash-and-bank-rules";

/**
 * In-memory stand-in for the slice of Prisma the posting seam uses. Every call
 * yields to the event loop, so concurrent postings interleave like real
 * round-trips to the database. `$transaction` gives snapshot isolation and
 * aborts the later writer with a write conflict (as MongoDB does).
 */
type AccountDoc = {
  id: string;
  companyId: string;
  name: string;
  balance: number;
  isDeleted: boolean;
  isActive: boolean;
  openingBalance: number | null;
  openingDate: Date | null;
};
type TxDoc = {
  id: string;
  companyId: string;
  accountId: string;
  amount: number;
  type: "CREDIT" | "DEBIT";
  balanceAfter: number;
  description?: string;
  referenceType?: string;
  referenceId?: string;
  createdAt: Date;
};
type State = {
  version: number;
  accounts: Map<string, AccountDoc>;
  transactions: TxDoc[];
  payments: Array<{ id: string; amount: number }>;
};

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
let seq = 0;
const nextId = () => `id${++seq}`;

function cloneState(s: State): State {
  return {
    version: s.version,
    accounts: new Map([...s.accounts].map(([k, v]) => [k, { ...v }])),
    transactions: s.transactions.map((t) => ({ ...t })),
    payments: s.payments.map((p) => ({ ...p })),
  };
}

function makeClient(state: State, onWrite: () => void = () => {}) {
  const pick = <T extends object>(doc: T, select?: Record<string, boolean>) =>
    select
      ? (Object.fromEntries(Object.keys(select).map((k) => [k, doc[k as keyof T]])) as T)
      : { ...doc };

  return {
    account: {
      async findFirst(args: { where: Partial<AccountDoc>; select?: Record<string, boolean> }) {
        await tick();
        const doc = [...state.accounts.values()].find((a) =>
          Object.entries(args.where).every(([k, v]) => a[k as keyof AccountDoc] === v),
        );
        return doc ? pick(doc, args.select) : null;
      },
      async update(args: {
        where: { id: string };
        data: Record<string, unknown>;
        select?: Record<string, boolean>;
      }) {
        await tick();
        const doc = state.accounts.get(args.where.id);
        if (!doc) throw new Error("Record to update not found");
        for (const [k, v] of Object.entries(args.data)) {
          if (k === "balance" && typeof v === "object" && v && "increment" in v) {
            doc.balance += (v as { increment: number }).increment;
          } else {
            (doc as Record<string, unknown>)[k] = v;
          }
        }
        onWrite();
        return pick(doc, args.select);
      },
    },
    accountTransaction: {
      async create(args: { data: Omit<TxDoc, "id" | "createdAt"> & { createdAt?: Date } }) {
        await tick();
        const row: TxDoc = { id: nextId(), createdAt: new Date(), ...args.data };
        state.transactions.push(row);
        onWrite();
        return { ...row };
      },
      async groupBy(args: { by: ["type"]; where: { companyId: string; accountId: string } }) {
        await tick();
        const rows = state.transactions.filter(
          (t) => t.companyId === args.where.companyId && t.accountId === args.where.accountId,
        );
        return (["CREDIT", "DEBIT"] as const)
          .map((type) => rows.filter((t) => t.type === type))
          .filter((list) => list.length > 0)
          .map((list) => ({
            type: list[0].type,
            _sum: { amount: list.reduce((s, t) => s + t.amount, 0) },
            _min: {
              createdAt: new Date(Math.min(...list.map((t) => t.createdAt.getTime()))),
            },
          }));
      },
      async updateMany(args: {
        where: { companyId: string; accountId: string };
        data: { balanceAfter: { increment: number } };
      }) {
        await tick();
        let count = 0;
        for (const t of state.transactions) {
          if (t.companyId === args.where.companyId && t.accountId === args.where.accountId) {
            t.balanceAfter += args.data.balanceAfter.increment;
            count++;
          }
        }
        onWrite();
        return { count };
      },
    },
    financialPayment: {
      async create(args: { data: { amount: number } }) {
        await tick();
        const row = { id: nextId(), amount: args.data.amount };
        state.payments.push(row);
        onWrite();
        return row;
      },
    },
  };
}

class FakeDb {
  state: State = { version: 0, accounts: new Map(), transactions: [], payments: [] };
  attempts = 0;

  /** Writes straight to committed data — no transaction, no isolation. */
  get direct() {
    return makeClient(this.state) as unknown as Prisma.TransactionClient;
  }

  readonly runner: TransactionRunner = {
    $transaction: async <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => {
      this.attempts++;
      const snapshot = cloneState(this.state);
      let wrote = false;
      const result = await work(
        makeClient(snapshot, () => {
          wrote = true;
        }) as unknown as Prisma.TransactionClient,
      );
      await tick();
      if (wrote && this.state.version !== snapshot.version) {
        throw Object.assign(
          new Error("Transaction failed due to a write conflict or a deadlock. Please retry your transaction"),
          { code: "P2034" },
        );
      }
      if (wrote) {
        snapshot.version = this.state.version + 1;
        this.state = snapshot;
      }
      return result;
    },
  };

  addAccount(id: string, balance = 0, extra: Partial<AccountDoc> = {}) {
    this.state.accounts.set(id, {
      id,
      companyId: "c1",
      name: id,
      balance,
      isDeleted: false,
      isActive: true,
      openingBalance: null,
      openingDate: null,
      ...extra,
    });
  }

  balance(id: string) {
    return this.state.accounts.get(id)!.balance;
  }
}

const moneyIn = (accountId: string, amount: number) => ({
  companyId: "c1",
  entries: [{ accountId, type: "CREDIT" as const, amount }],
  referenceType: "PAYMENT" as const,
  referenceId: "ref",
});

describe("postCashAndBank", () => {
  let db: FakeDb;
  beforeEach(() => {
    db = new FakeDb();
    db.addAccount("cash", 100);
  });

  it("moves the balance and writes the matching ledger row", async () => {
    const posted = await postCashAndBank(db.direct, {
      companyId: "c1",
      entries: [{ accountId: "cash", type: "DEBIT", amount: 40 }],
      referenceType: "EXPENSE",
      referenceId: "e1",
      description: "Expense: diesel",
    });

    expect(db.balance("cash")).toBe(60);
    expect(posted).toEqual([
      expect.objectContaining({ accountId: "cash", type: "DEBIT", amount: 40, balanceAfter: 60 }),
    ]);
    expect(db.state.transactions).toEqual([
      expect.objectContaining({
        accountId: "cash",
        amount: 40,
        type: "DEBIT",
        balanceAfter: 60,
        referenceType: "EXPENSE",
        referenceId: "e1",
        description: "Expense: diesel",
      }),
    ]);
  });

  it("two simultaneous postings to the same account both land (atomic increment, never overwritten)", async () => {
    await Promise.all([
      postCashAndBank(db.direct, moneyIn("cash", 50)),
      postCashAndBank(db.direct, moneyIn("cash", 30)),
    ]);

    expect(db.balance("cash")).toBe(180);
    expect(db.state.transactions.map((t) => t.balanceAfter).sort()).toEqual([150, 180]);
  });

  it("rejects an account of another Company or a deleted one", async () => {
    db.addAccount("gone", 0, { isDeleted: true });
    db.addAccount("theirs", 0, { companyId: "c2" });
    await expect(postCashAndBank(db.direct, moneyIn("gone", 10))).rejects.toThrow(
      /Cash & Bank Account not found/,
    );
    await expect(postCashAndBank(db.direct, moneyIn("theirs", 10))).rejects.toThrow(
      /Cash & Bank Account not found/,
    );
  });

  it("can require an active account for new money movements", async () => {
    db.addAccount("old", 0, { isActive: false });
    await expect(
      postCashAndBank(db.direct, { ...moneyIn("old", 10), requireActive: true }),
    ).rejects.toThrow(/not found or inactive/);
    // Reversals may still land on a deactivated account.
    await postCashAndBank(db.direct, moneyIn("old", 10));
    expect(db.balance("old")).toBe(10);
  });
});

describe("withCashAndBankTransaction", () => {
  let db: FakeDb;
  beforeEach(() => {
    db = new FakeDb();
    db.addAccount("cash", 100);
  });

  it("if the business record fails to save, the balance does not change", async () => {
    await expect(
      withCashAndBankTransaction(
        async (tx) => {
          await postCashAndBank(tx, moneyIn("cash", 50));
          throw new Error("Payment could not be saved");
        },
        { client: db.runner },
      ),
    ).rejects.toThrow("Payment could not be saved");

    expect(db.balance("cash")).toBe(100);
    expect(db.state.transactions).toHaveLength(0);
  });

  it("if the balance change fails, the business record is not saved", async () => {
    await expect(
      withCashAndBankTransaction(
        async (tx) => {
          const payment = await (
            tx as unknown as ReturnType<typeof makeClient>
          ).financialPayment.create({ data: { amount: 50 } });
          await postCashAndBank(tx, { ...moneyIn("missing", 50), referenceId: payment.id });
        },
        { client: db.runner },
      ),
    ).rejects.toThrow(/Cash & Bank Account not found/);

    expect(db.state.payments).toHaveLength(0);
    expect(db.state.transactions).toHaveLength(0);
  });

  it("commits the business record and the balance change together", async () => {
    await withCashAndBankTransaction(
      async (tx) => {
        const payment = await (
          tx as unknown as ReturnType<typeof makeClient>
        ).financialPayment.create({ data: { amount: 50 } });
        await postCashAndBank(tx, { ...moneyIn("cash", 50), referenceId: payment.id });
      },
      { client: db.runner },
    );

    expect(db.state.payments).toHaveLength(1);
    expect(db.state.transactions[0].referenceId).toBe(db.state.payments[0].id);
    expect(db.balance("cash")).toBe(150);
  });

  it("two simultaneous transactions on the same account both land: the conflicting one is retried", async () => {
    await Promise.all([
      withCashAndBankTransaction((tx) => postCashAndBank(tx, moneyIn("cash", 50)), {
        client: db.runner,
      }),
      withCashAndBankTransaction((tx) => postCashAndBank(tx, moneyIn("cash", 30)), {
        client: db.runner,
      }),
    ]);

    expect(db.attempts).toBeGreaterThan(2);
    expect(db.balance("cash")).toBe(180);
    expect(db.state.transactions.map((t) => t.balanceAfter).sort()).toEqual([150, 180]);
  });

  it("does not retry an ordinary failure", async () => {
    const work = vi.fn(async () => {
      throw new Error("Invoice not found");
    });
    await expect(withCashAndBankTransaction(work, { client: db.runner })).rejects.toThrow(
      "Invoice not found",
    );
    expect(work).toHaveBeenCalledTimes(1);
  });

  it("gives up after the last attempt", async () => {
    const conflict = Object.assign(new Error("write conflict"), { code: "P2034" });
    const work = vi.fn(async () => {
      throw conflict;
    });
    await expect(
      withCashAndBankTransaction(work, { client: db.runner, maxAttempts: 3 }),
    ).rejects.toBe(conflict);
    expect(work).toHaveBeenCalledTimes(3);
  });

  /*
   * BOTH BOUNDS, WHICHEVER ENDS FIRST (the owner, 25 November 2026, 17:15). The three cases below
   * are one per half of the promise plus the one that keeps the halves from becoming three:
   * the count ends it, the clock ends it, and the backoff cannot spend what the clock has not got.
   */

  it("the named budget outlasts the measurement it was derived from", () => {
    /*
     * The owner declined to name the millisecond value and said why: *"name it, write the reason,
     * and the reviewer checks the reason rather than the number."* This is that reason, made
     * executable, so a later "let us lower it a bit" has to argue with the measurement instead of
     * with a preference.
     *
     * THE FLOOR THIS ASSERTS CHANGED, and the old one is recorded here because it was wrong in
     * two ways at once. It read 100ms + 248.4ms, where 248.4ms was a single Q1 measurement that
     * did NOT reproduce in Q1b's 65 samples (it fits a first-sample cold start), and where the
     * hold was counted ONCE although the holds of the contenders ahead of a loser SERIALISE.
     *
     * The floor is (N - 1) x hold + 1 x tail. With the hold at 100ms and the contention tail at
     * 104ms - worst of twenty under the load Q1b named - that is 404ms at N = 4, and 504ms if
     * the winning attempt is charged a hold as well. 508 is asserted because it sits just above
     * both readings and is the figure the constant's own comment quotes: CONSERVATIVE rather
     * than derived, and the comment says so.
     */
    const FLOOR_AT_FOUR_CONTENDERS_MS = 508;
    expect(CASH_AND_BANK_RETRY_BUDGET_MS).toBeGreaterThan(FLOOR_AT_FOUR_CONTENDERS_MS);
  });

  it("the attempt count ends it, and the count is the one named constant - not a second number here", async () => {
    // The clock is put far out of reach on purpose, so what is being measured is the count alone.
    // No `maxAttempts` is passed: if a default other than the named constant ever appears in the
    // runner, this reads it back and fails.
    const conflict = Object.assign(new Error("write conflict"), { code: "P2034" });
    const work = vi.fn(async () => {
      throw conflict;
    });
    await expect(
      withCashAndBankTransaction(work, { client: db.runner, budgetMs: 10_000 }),
    ).rejects.toBe(conflict);
    expect(work).toHaveBeenCalledTimes(CASH_AND_BANK_RETRY_MAX_ATTEMPTS);
  });

  it("the wall clock ends it when the attempts are expensive, long before the count would", async () => {
    // Q1b measured one losing attempt at 8.9ms to 104.0ms under the load it named, and 8.5ms to
    // 186.9ms idle where the 186.9 is a first-sample cold start - which is why a budget
    // in attempts alone promises nothing. Here each attempt costs 60ms and the cap is 50, so a
    // count-only bound would try for three seconds. The clock has to be what stops it.
    const conflict = Object.assign(new Error("write conflict"), { code: "P2034" });
    const work = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 60));
      throw conflict;
    });
    await expect(
      withCashAndBankTransaction(work, { client: db.runner, maxAttempts: 50, budgetMs: 200 }),
    ).rejects.toBe(conflict);
    expect(work.mock.calls.length).toBeGreaterThanOrEqual(2); // it did retry
    expect(work.mock.calls.length).toBeLessThan(10); // and the clock, not the cap, is what ended it
  });

  it("no attempt starts after the budget has elapsed: the backoff cannot spend what the clock has not got", async () => {
    /*
     * This is the clamp's whole contract, and it is the reason the budget is ONE number rather
     * than a number plus whatever `20 * attempt` adds. The backoff shapes the jitter; it is slept
     * only up to what is left, so the named budget decides when money posting stops trying.
     *
     * What this cannot promise, and does not pretend to: an attempt already in flight is not
     * aborted, because nothing here can abort it. So the bound is on when an attempt may START,
     * and the worst case overall is the budget plus one attempt's cost - which is why the
     * constant's reason counts the per-attempt tail instead of pretending the sleeps are the
     * whole cost.
     */
    const BUDGET_MS = 150;
    // setTimeout fires no earlier than its delay and never exactly on it, so a start offset is
    // allowed this much slack - on the timer, not on the budget.
    const TIMER_SLACK_MS = 50;
    const conflict = Object.assign(new Error("write conflict"), { code: "P2034" });
    const startedAt = Date.now();
    const offsets: number[] = [];
    const work = vi.fn(async () => {
      offsets.push(Date.now() - startedAt);
      await new Promise((r) => setTimeout(r, 40));
      throw conflict;
    });

    await expect(
      withCashAndBankTransaction(work, { client: db.runner, maxAttempts: 50, budgetMs: BUDGET_MS }),
    ).rejects.toBe(conflict);

    expect(offsets.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...offsets)).toBeLessThanOrEqual(BUDGET_MS + TIMER_SLACK_MS);
  });

  it("an overdraft is refused and rolled back when funds are required", async () => {
    await expect(
      withCashAndBankTransaction(
        (tx) =>
          postCashAndBank(tx, {
            companyId: "c1",
            entries: [{ accountId: "cash", type: "DEBIT", amount: 150 }],
            referenceType: "PAYROLL_LINE",
            requireFunds: true,
          }),
        { client: db.runner },
      ),
    ).rejects.toThrow(/Insufficient balance in cash/);
    expect(db.balance("cash")).toBe(100);
    expect(db.state.transactions).toHaveLength(0);
  });

  it("runs posting hooks inside the same transaction; a failing hook rolls everything back", async () => {
    const seen: string[] = [];
    const off = onCashAndBankPosted(async (_tx, posting, posted) => {
      seen.push(`${posting.referenceType}:${posted.map((p) => p.balanceAfter).join(",")}`);
      if (posting.referenceId === "boom") throw new Error("Journal Entry does not balance");
    });
    try {
      await withCashAndBankTransaction((tx) => postCashAndBank(tx, moneyIn("cash", 5)), {
        client: db.runner,
      });
      await expect(
        withCashAndBankTransaction(
          (tx) => postCashAndBank(tx, { ...moneyIn("cash", 5), referenceId: "boom" }),
          { client: db.runner },
        ),
      ).rejects.toThrow("Journal Entry does not balance");
    } finally {
      off();
    }

    expect(seen).toEqual(["PAYMENT:105", "PAYMENT:110"]);
    expect(db.balance("cash")).toBe(105);
  });
});

describe("postOpeningBalance", () => {
  let db: FakeDb;
  const now = new Date("2026-10-04T12:00:00Z");
  beforeEach(() => {
    db = new FakeDb();
  });

  it("a new account starts its statement with the Opening Balance on the opening date", async () => {
    db.addAccount("bank", 0);
    const openingDate = new Date("2026-10-01");

    await postOpeningBalance(db.direct, {
      companyId: "c1",
      accountId: "bank",
      openingBalance: 2500,
      openingDate,
      now,
    });

    const account = db.state.accounts.get("bank")!;
    expect(account).toMatchObject({ balance: 2500, openingBalance: 2500, openingDate });
    expect(db.state.transactions).toEqual([
      expect.objectContaining({
        amount: 2500,
        type: "CREDIT",
        balanceAfter: 2500,
        referenceType: "OPENING_BALANCE",
        createdAt: openingDate,
      }),
    ]);
  });

  it("an existing account keeps its history, which now runs on from the Opening Balance", async () => {
    db.addAccount("cash", 0);
    await postCashAndBank(db.direct, moneyIn("cash", 300));
    await postCashAndBank(db.direct, {
      ...moneyIn("cash", 100),
      entries: [{ accountId: "cash", type: "DEBIT", amount: 100 }],
    });
    expect(db.balance("cash")).toBe(200);

    await postOpeningBalance(db.direct, {
      companyId: "c1",
      accountId: "cash",
      openingBalance: 500,
      openingDate: new Date("2026-01-01"),
      now: new Date(Date.now() + 1000),
    });

    expect(db.balance("cash")).toBe(700);
    const statement = orderStatementTransactions(db.state.transactions);
    expect(statement.map((t) => [t.referenceType, t.balanceAfter])).toEqual([
      ["OPENING_BALANCE", 500],
      ["PAYMENT", 800],
      ["PAYMENT", 700],
    ]);
  });

  it("can be set only once", async () => {
    db.addAccount("bank", 0);
    const input = {
      companyId: "c1",
      accountId: "bank",
      openingBalance: 10,
      openingDate: new Date("2026-10-01"),
      now,
    };
    await postOpeningBalance(db.direct, input);
    await expect(postOpeningBalance(db.direct, input)).rejects.toThrow(/already set/);
    expect(db.balance("bank")).toBe(10);
  });
});
