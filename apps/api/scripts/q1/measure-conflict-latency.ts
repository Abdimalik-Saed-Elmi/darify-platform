/*
 * Q1, the third quantity - the one that was missing, and the plant is what exposed it.
 *
 * The explanation I started with was "the winner holds the claim for 100 ms while the loser's
 * retry budget is at most 200 ms (U[0,20)+U[0,40)+U[0,60)+U[0,80)), so it is a coin flip."
 * `plant-the-hold.mjs` REFUTED that: at a 400 ms hold - twice the whole backoff budget - the case
 * still passed 3 of 5 times. A loser bounded by 200 ms of sleeping cannot outlast a 400 ms hold,
 * so the budget is not 200 ms and the arithmetic was wrong.
 *
 * What is missing from it is the cost of an ATTEMPT. Between two sleeps the loser re-enters the
 * body, reads, and tries the claim - and the claim does not fail instantly: the server holds the
 * write-lock request for up to `maxTransactionLockRequestTimeoutMillis` before returning a write
 * conflict, and the round trips are on top. That cost is not in the backoff and nobody has
 * measured it, so the real budget has never been stated.
 *
 * This measures it, through the real code: `withCashAndBankTransaction(..., { maxAttempts: 1 })`
 * so there is exactly ONE attempt and no retry, against a winner that is holding the claim. The
 * time from entering that attempt to the write conflict coming back IS the per-attempt cost.
 *
 * It writes only to its own throwaway database and drops the guard documents at the end.
 *
 * Usage: TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:PORT/?replicaSet=rs0&directConnection=true \
 *          npx ts-node -r tsconfig-paths/register --transpile-only scripts/q1/measure-conflict-latency.ts
 */
import { PrismaClient } from "@prisma/client";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { claimBooksRepost, ensureBooksRepostGuard } from "@/services/books/repost-guard";

const BASE = process.env.TIER2_INDEX_TEST_URL;
if (!BASE || !/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(BASE)) {
  console.error("TIER2_INDEX_TEST_URL must point at a local throwaway mongod - refusing to run.");
  process.exit(2);
}
const URL = BASE.replace("/?", "/books_repost_guard_latency?");
const A = "000000000000000000000c01";
const SAMPLES = Number(process.env.Q1_SAMPLES ?? 20);
const HOLD_MS = 3_000; // long enough that the winner is certainly still holding
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const main = async () => {
  const prisma = new PrismaClient({ datasourceUrl: URL });
  await prisma.$connect();
  const latencies: number[] = [];
  const notConflict: string[] = [];

  try {
    for (let i = 0; i < SAMPLES; i += 1) {
      await prisma.booksRepostGuard.deleteMany({});
      await ensureBooksRepostGuard(prisma, A);

      /* The winner: claims and holds. Not awaited here - it is the thing being raced. */
      const winner = withCashAndBankTransaction(
        async (tx) => {
          await claimBooksRepost(tx, A);
          await wait(HOLD_MS);
          return true;
        },
        { client: prisma, maxAttempts: 1 },
      );

      await wait(150); // the winner is holding by now

      /* ONE attempt, no retry: time how long the conflict takes to come back. */
      const t0 = process.hrtime.bigint();
      try {
        await withCashAndBankTransaction(async (tx) => claimBooksRepost(tx, A), { client: prisma, maxAttempts: 1 });
        notConflict.push("the loser COMMITTED while the winner was holding - that would be the real defect");
      } catch (err) {
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        const message = err instanceof Error ? err.message : String(err);
        if (/write conflict|deadlock|P2034|TransientTransactionError/i.test(message)) latencies.push(ms);
        else notConflict.push(message.split("\n")[0]);
      }
      await winner.catch(() => undefined);
    }
  } finally {
    await prisma.booksRepostGuard.deleteMany({});
    await prisma.$disconnect();
  }

  latencies.sort((a, b) => a - b);
  const pct = (p: number) => (latencies.length ? latencies[Math.min(latencies.length - 1, Math.floor((p / 100) * latencies.length))] : null);
  const mean = latencies.length ? latencies.reduce((a, b) => a + b, 0) / latencies.length : null;
  const round = (n: number | null) => (n === null ? null : Number(n.toFixed(1)));

  /* The backoff budget, for the comparison this whole exercise is about. */
  const BACKOFF_MAX = 20 + 40 + 60 + 80;
  const out = {
    question: "how long does ONE losing attempt take to be told it lost?",
    samples: SAMPLES,
    conflicts: latencies.length,
    notConflicts: notConflict,
    perAttemptMs: { min: round(latencies[0] ?? null), p50: round(pct(50)), p90: round(pct(90)), max: round(latencies[latencies.length - 1] ?? null), mean: round(mean) },
    backoffBudgetMs: { expected: BACKOFF_MAX / 2, max: BACKOFF_MAX },
    realBudgetMs:
      mean === null
        ? null
        : { expected: Number((BACKOFF_MAX / 2 + 4 * mean).toFixed(1)), max: Number((BACKOFF_MAX + 4 * mean).toFixed(1)), note: "4 sleeps plus the 4 attempts they separate" },
    reading:
      mean === null
        ? "no conflict was observed - the measurement says nothing"
        : `an attempt costs ~${round(mean)} ms before the conflict comes back, which is NOT in the backoff. ` +
          `The loser's last attempt therefore begins around ${(BACKOFF_MAX / 2 + 4 * mean).toFixed(0)} ms after the first ` +
          `conflict, not ${BACKOFF_MAX / 2} ms - which is why a 400 ms hold still passes sometimes and why the ` +
          "100 ms hold in the suite fails only occasionally. The hold and the budget are comparable in size, " +
          "and the budget's own variance is what makes the outcome a coin with an unknown bias.",
  };
  console.log(JSON.stringify(out, null, 2));
  process.exit(latencies.length === SAMPLES ? 0 : 1);
};

main().catch((e) => {
  console.error(e);
  process.exit(3);
});
