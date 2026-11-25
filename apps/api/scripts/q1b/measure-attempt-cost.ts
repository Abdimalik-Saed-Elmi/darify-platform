/*
 * Q1b, THE TICKET THE OWNER CUT: what does ONE losing attempt cost, and what does it cost under a
 * load somebody else can recreate?
 *
 * The idle figure already exists (p50 12.7 ms, p90 68.6 ms, max 248.4 ms, from
 * `scripts/q1/measure-conflict-latency.ts`). The owner's ruling at 17:15 was that the number in
 * the path of every money posting under contention "gets its own ticket, measured on a loaded
 * machine too", and the ruling at 18:15 named the load rather than leaving it to the weather:
 *
 *   "Measure it under a load we produce reproducibly - the gate's own five-shard whole-suite run."
 *   "A number taken beside a load we can recreate on any machine is a number somebody else can
 *    check; a number taken beside today's background is the same unrepeatable measurement in a
 *    different costume."
 *
 * THIS FILE IS THE SAMPLER AND NOTHING ELSE. It takes ONE arm's samples and writes ONE report.
 * `attempt-cost-under-load.mjs` runs it three times - idle, loaded, idle again - with the SAME
 * file, so the arms are comparable by construction rather than by argument, and the second idle
 * arm is what separates "the load did it" from "the box changed while we were measuring".
 *
 * WHAT IS MEASURED. `withCashAndBankTransaction(..., { maxAttempts: 1 })` - exactly one attempt,
 * no retry - against a winner that is holding the claim. The window runs from entering that
 * attempt to the write conflict coming back. That window IS the per-attempt cost, and because
 * `maxAttempts` is 1 it contains no backoff and no second try: the retry budget cannot enter this
 * number, which is why the number is a property of the system and not of Q1's open decision.
 *
 * Its own plant is in the orchestrator: a known sleep is inserted INSIDE the attempt body and the
 * measured p50 must move by about that much. A window that does not move when the attempt gets
 * slower is not measuring the attempt.
 *
 * It writes only to its own throwaway database and drops the guard documents at the end.
 *
 * Exit 0 only if every sample produced a write conflict. A sample that produced something else is
 * not a slower measurement, it is no measurement - see the standing rule from Q1: a failure that
 * skips its own observation is not a weaker pass.
 */
import { PrismaClient } from "@prisma/client";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { claimBooksRepost, ensureBooksRepostGuard } from "@/services/books/repost-guard";
import fs from "fs";

const BASE = process.env.Q1B_PROBE_URL;
if (!BASE || !/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(BASE)) {
  console.error("Q1B_PROBE_URL must point at a local throwaway mongod - refusing to run.");
  process.exit(2);
}
const OUT = process.env.Q1B_OUT;
if (!OUT) {
  console.error("Q1B_OUT must name the file this arm's report is written to - refusing to run.");
  process.exit(2);
}
const ARM = process.env.Q1B_ARM ?? "unnamed";
const URL = BASE.replace("/?", "/q1b_attempt_cost?");
const A = "000000000000000000000c01";
const SAMPLES = Number(process.env.Q1B_SAMPLES ?? 20);
const HOLD_MS = 3_000; // long enough that the winner is certainly still holding
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const main = async () => {
  const prisma = new PrismaClient({ datasourceUrl: URL });
  await prisma.$connect();
  const latencies: number[] = [];
  const notConflict: string[] = [];
  const startedAt = new Date().toISOString();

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
        await withCashAndBankTransaction(async (tx) => claimBooksRepost(tx, A), { client: prisma, maxAttempts: 1 }); /* Q1B-PLANT-ANCHOR */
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

  const sorted = [...latencies].sort((a, b) => a - b);
  const pct = (p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : null);
  const mean = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : null;
  const round = (n: number | null) => (n === null ? null : Number(n.toFixed(1)));

  const complete = latencies.length === SAMPLES;
  const out = {
    arm: ARM,
    question: "how long does ONE losing attempt take to be told it lost?",
    startedAt,
    endedAt: new Date().toISOString(),
    samples: SAMPLES,
    conflicts: latencies.length,
    notConflicts: notConflict,
    void: !complete,
    voidReason: complete ? null : `${SAMPLES - latencies.length} of ${SAMPLES} samples produced no conflict: this arm has not measured anything`,
    perAttemptMs: {
      min: round(sorted[0] ?? null),
      p50: round(pct(50)),
      p90: round(pct(90)),
      max: round(sorted[sorted.length - 1] ?? null),
      mean: round(mean),
    },
    everySampleMs: latencies.map((n) => Number(n.toFixed(1))),
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ arm: ARM, conflicts: latencies.length, of: SAMPLES, perAttemptMs: out.perAttemptMs }, null, 2));
  process.exit(complete ? 0 : 1);
};

main().catch((e) => {
  console.error(e);
  process.exit(3);
});
