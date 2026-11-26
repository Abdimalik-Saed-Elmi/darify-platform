import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { isRetryableWriteConflict } from "@/services/financial/cash-and-bank-rules";
import { claimBooksRepost, ensureBooksRepostGuard } from "./repost-guard";

/*
 * A BARRIER SHARED BY EVERY CASE THAT NEEDS A COLLISION TO BE A PROPERTY OF THE CODE.
 *
 * Lifted out of the first case unchanged in behaviour so the fourth case could use it instead of
 * growing a second copy. Each body announces it has arrived and waits until all of them have, so
 * none can commit while another is still outside its transaction. AND IT FAILS LOUDLY RATHER THAN
 * HANGING: if a body never arrives, a bare barrier would wait for the transaction timeout and
 * report something unrelated, so it races a timer that THROWS, and "the race never happened" is
 * reported as itself rather than as a failed assertion about the guard.
 */
const BARRIER_MS = 15_000;
function makeBarrier(n: number) {
  let arrived = 0;
  let release: () => void;
  const all = new Promise<void>((r) => {
    release = r;
  });
  return async () => {
    arrived += 1;
    if (arrived >= n) release!();
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        all,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new Error(
                  `only ${arrived} of ${n} transactions reached the barrier in ${BARRIER_MS}ms - the ` +
                    "collision this test is about never happened, which is a fault in the test's own " +
                    "setup and is reported as one rather than as a failed assertion about the guard.",
                ),
              ),
            BARRIER_MS,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
}

/**
 * Ruling D (the owner, 14 November 2026), against a REAL local mongod, THROUGH THIS CODE.
 *
 * The first version of this file drove the raw driver with `updateOne` and never called
 * `claimBooksRepost`. Its ledger review was right that this proves a MongoDB property rather than
 * that our code obtains it — in particular not that Prisma's `updateMany` (which
 * `supplier-utility-version.ts` itself warns the MongoDB connector may send as find-then-update)
 * still produces the conflict, and not that `isRetryableWriteConflict` recognises what Prisma
 * surfaces. So every case here goes through `claimBooksRepost` inside
 * `withCashAndBankTransaction`, which is exactly how the re-post uses it.
 *
 * Runs only when TIER2_INDEX_TEST_URL is set and points at 127.0.0.1 — the variable the
 * integration run sets for every live-Mongo suite. Its own database, dropped after. Synthetic ids.
 */
const BASE = process.env.TIER2_INDEX_TEST_URL;
const local = !!BASE && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(BASE);
const URL = local ? BASE!.replace("/?", "/books_repost_guard_test?") : "";

const A = "000000000000000000000c01";
const B = "000000000000000000000c02";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!local)("ruling D: the re-post guard on a real mongod, through claimBooksRepost", () => {
  let prisma: PrismaClient;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasourceUrl: URL });
    await prisma.$connect();
  });
  afterAll(async () => {
    await prisma?.booksRepostGuard.deleteMany({});
    await prisma?.$disconnect();
  });
  beforeEach(async () => {
    await prisma.booksRepostGuard.deleteMany({});
    await ensureBooksRepostGuard(prisma, A);
    await ensureBooksRepostGuard(prisma, B);
  });

  const versionOf = async (id: string) => (await prisma.booksRepostGuard.findFirst({ where: { id } }))?.version ?? null;

  /*
   * THE COLLISION IS MADE DETERMINISTIC, NOT ASSUMED (item 7; the owner, 23 November 2026, 22:35:
   * "Neither leave it nor weaken it... make the collision deterministic. Keep the proof, remove the
   * dice.").
   *
   * WHAT WAS WRONG WITH `wait(120)`. The two transactions overlapped only because each slept inside
   * its body, which is a bet on the scheduler. On a loaded machine they SERIALISE: the first commits
   * before the second begins, no write conflict occurs, no retry happens, `entries` is exactly 2, and
   * `expect(entries).toBeGreaterThan(2)` fails - on correct code. It failed that way in a five-shard
   * gate run tonight and passed alone minutes later, which is the worst kind of test: one that makes
   * a green gate depend on how busy the machine is. The invariant it protects held throughout, every
   * time; what failed was the assertion that the SETUP had produced a race.
   *
   * THE BARRIER. Each body claims, then announces it has claimed, then waits until BOTH have. So
   * neither can commit while the other is still outside the transaction, and the conflict is a
   * property of the code rather than of the clock. The retry is the point: when the loser is run
   * again the barrier is already released, so it proceeds immediately and commits - which is why
   * `entries` is 3 and not 2, deterministically.
   *
   * AND THE BARRIER FAILS LOUDLY RATHER THAN HANGING. If only one body ever arrives - a connection
   * refused, a transaction that aborts before claiming - a bare barrier would wait for the
   * transaction timeout and report something unrelated. It races a timer that THROWS, so "the race
   * never happened" is reported as itself instead of as a mystery.
   */
  it("two runs claiming ONE company's guard: one is made to wait, and both end up correct", async () => {
    let entries = 0;

    const barrier = makeBarrier(2);

    const claimAndWork = async () =>
      withCashAndBankTransaction(
        async (tx) => {
          entries += 1;
          /*
           * READ FIRST, THEN BARRIER, THEN CLAIM - and the order took two wrong tries, both worth
           * recording because each failed in a way that looked like something else.
           *
           * Barrier AFTER the claim deadlocked by construction: the first body claimed and then
           * waited for the second, while the second could not claim until the first committed, so
           * its retries conflicted until they ran out and the test reported an unretried write
           * conflict.
           *
           * Barrier before any DATABASE WORK did nothing, which was the subtler one: a transaction's
           * snapshot opens at its FIRST OPERATION, not when its body starts. Both bodies met at the
           * barrier having touched nothing, then claimed one after the other, the first committing
           * before the second's snapshot even existed - so no conflict, no retry, `entries` exactly
           * 2, and the same failure as the `wait(120)` version it replaced. It passed on a quiet
           * machine and failed under six CPU burners, which is precisely the property being removed.
           *
           * So each body opens its snapshot with a read before waiting - the move the sibling test
           * above already uses ("Establish this transaction's snapshot BEFORE the other one
           * commits") - and only then do they race at the write.
           */
          await tx.booksRepostGuard.findFirst({ where: { id: A } });
          await barrier();
          await claimBooksRepost(tx, A);
          return true;
        },
        { client: prisma },
      );

    const [one, two] = await Promise.all([claimAndWork(), claimAndWork()]);

    expect(one).toBe(true);
    expect(two).toBe(true);
    // The proof that they did not run through each other: one of them had to be run again, so the
    // bodies were entered more times than there are runs. That is the conflict, surfaced through
    // Prisma and recognised by isRetryableWriteConflict, not a property of the driver alone.
    expect(entries).toBeGreaterThan(2);
    // Exactly one claim per committed transaction: the retried attempt left nothing behind.
    expect(await versionOf(A)).toBe(2);
  });

  it("a transaction whose snapshot predates the winner's commit cannot claim after it", async () => {
    // This is the case the design's own sentence rests on — "its runner runs it again on a fresh
    // snapshot, and THERE it sees what the winner committed". A stale reader must not be allowed to
    // claim; it must be sent back for a new snapshot.
    let secondEntries = 0;
    let firstDone = false;

    const second = withCashAndBankTransaction(
      async (tx) => {
        secondEntries += 1;
        // Establish this transaction's snapshot BEFORE the other one commits.
        await tx.booksRepostGuard.findFirst({ where: { id: A } });
        while (!firstDone) await wait(10);
        await claimBooksRepost(tx, A);
        return true;
      },
      { client: prisma },
    );

    await wait(60);
    await withCashAndBankTransaction(async (tx) => claimBooksRepost(tx, A), { client: prisma });
    firstDone = true;

    await expect(second).resolves.toBe(true);
    expect(secondEntries).toBeGreaterThan(1);
    expect(await versionOf(A)).toBe(2);
  });

  it("two companies do not block each other: no conflict, no retry", async () => {
    let entries = 0;
    const claim = (id: string) =>
      withCashAndBankTransaction(
        async (tx) => {
          entries += 1;
          await claimBooksRepost(tx, id);
          await wait(80);
          return true;
        },
        { client: prisma },
      );

    await Promise.all([claim(A), claim(B)]);

    expect(entries).toBe(2);
    expect(await versionOf(A)).toBe(1);
    expect(await versionOf(B)).toBe(1);
  });

  /*
   * THE CASE ASSERTS THE CALLER'S CONTRACT, NOT THE ARRIVAL OF A RETRY (the owner, 25 November
   * 2026, 17:15): *"The case asserts the caller's contract, not the arrival of a retry: a loser
   * either commits nothing or is told it lost. That assertion holds whatever the budget is, which
   * is what makes it worth keeping."*
   *
   * WHAT WAS WRONG WITH THE PREVIOUS VERSION, measured rather than guessed (Q1: twenty runs, it
   * failed 2). It ran both racers through `Promise.all` and then asserted
   * `expect(entries).toBeGreaterThan(2)` — the arrival of a retry. When the loser's retries ran
   * out, the write conflict reached `Promise.all`, which REJECTED, and the case threw here before
   * a single `expect` executed. So the two failing runs examined nothing about the database at
   * all: *a test that throws before its assertions has not tested anything.* And worse, the
   * assertion it never reached was the money one.
   *
   * WHAT THIS ASSERTS INSTEAD, and why it is stable. Both outcomes of the race are legitimate and
   * the contract covers both, so neither one is a failure to be re-rolled:
   *
   *   - every run either COMMITTED, or was TOLD IT LOST in the one way every caller keys on
   *     (`isRetryableWriteConflict`, which is what `correctPaymentSplit`, the Deal and the
   *     Reservation all branch on) — never a silent partial;
   *   - and the probe document moved **once per COMMITTED run, not once per attempt**, which is
   *     the money invariant: the work of an attempt that was sent back was rolled back with it.
   *
   * That holds whether the budget is exhausted or not, which is exactly why it is worth keeping
   * and why it does not depend on how busy the machine is.
   *
   * THE ARRIVAL OF A RETRY IS NOT ASSERTED HERE and does not need to be: the first case in this
   * file makes the collision deterministic with a barrier and asserts the retry there. `entries`
   * is still counted, and the only thing claimed of it is the thing that cannot be false — there
   * were at least as many attempts as commits.
   */
  it("the work a lost claim protects never reaches the database - whatever the retry budget is", async () => {
    const probe = "000000000000000000000c03";
    await ensureBooksRepostGuard(prisma, probe);
    let entries = 0;

    /*
     * THE COLLISION IS A PROPERTY OF THE CODE, NOT OF THE CLOCK.
     *
     * This case relied on `wait(100)` inside each body overlapping the other's claim - the dice
     * the owner ruled out of the first case on 23 November, still here. On a busy machine the
     * first body can claim, hold, commit and return before the second begins, and then NOTHING
     * COLLIDES: the invariant below still holds, because there was no loser, so the case passes
     * while testing nothing.
     *
     * Read first to open this transaction's snapshot (a snapshot opens at the FIRST OPERATION, so
     * a barrier before any database work proves nothing), then meet at the barrier, then claim.
     * `wait(100)` STAYS, after the claim: it is the hold the fixture exercises and the budget's
     * reason cites it.
     *
     * HONESTLY MEASURED AND NOT PROVED: with the barrier the collision happened 10 of 10 runs -
     * and WITHOUT it, on this idle 4-core box, also 10 of 10. So the barrier removes a dependency
     * on scheduling as an argument from the code, and no measurement here separates the two. The
     * discrimination needs the gate's own five-shard load; see
     * docs/docs/findings/Q1-fix3-the-barrier-is-not-proved-on-this-machine.md.
     */
    const barrier = makeBarrier(2);
    const run = () =>
      withCashAndBankTransaction(
        async (tx) => {
          entries += 1;
          await tx.booksRepostGuard.findFirst({ where: { id: A } });
          await barrier();
          await claimBooksRepost(tx, A);
          await wait(100);
          await tx.booksRepostGuard.updateMany({ where: { id: probe }, data: { version: { increment: 1 } } });
          return true;
        },
        { client: prisma },
      );

    // allSettled, not all: a loser being told it lost is one of the two outcomes under test, so it
    // must reach the assertions instead of replacing them.
    const outcomes = await Promise.allSettled([run(), run()]);

    for (const outcome of outcomes) {
      if (outcome.status === "fulfilled") expect(outcome.value).toBe(true);
      // Told it lost, in the one shape the callers recognise - not an arbitrary error.
      else expect(isRetryableWriteConflict(outcome.reason)).toBe(true);
    }

    const committed = outcomes.filter((o) => o.status === "fulfilled").length;
    /*
     * THE BARRIER'S PURPOSE, CHECKED RATHER THAN ARGUED. Without this line the case asserts
     * only entries >= committed, which is true whether or not anybody collided - so it would
     * pass on a machine where the two bodies never met, which is exactly the hole the barrier
     * exists to close. With read-barrier-claim a collision is structural, so some body was
     * entered more times than it committed: a loser that exhausted gives 2+ entries against 1
     * commit, and a loser that was retried and won gives 3+ against 2.
     *
     * AND THE CONTROL FOR IT FAILED TO DISCRIMINATE, which is recorded because it bears on how
     * much this line is worth: with the barrier removed from this case, this assertion still
     * passed 6 of 6 runs. On this box the two bodies collide anyway. So the line closes the hole
     * in principle - a run where nobody collided now FAILS where it used to pass - and no
     * measurement here shows it firing. The machine that would show it is the one in ticket 46a.
     */
    expect(
      entries,
      `the barrier should have forced a collision, so the bodies must have been entered more ` +
        `times than they committed - got ${entries} entries against ${committed} commit(s)`,
    ).toBeGreaterThan(committed);
    // Two racers for one guard: a write conflict needs somebody to conflict WITH, so at least one
    // of them has to have won. "Both lost" would be a real defect, not a budget outcome.
    expect(committed).toBeGreaterThanOrEqual(1);

    // THE MONEY INVARIANT, and it is now examined on every run rather than only on the green ones:
    // once per COMMITTED run, not once per attempt.
    expect(await versionOf(probe)).toBe(committed);
    expect(await versionOf(A)).toBe(committed);
    expect(entries).toBeGreaterThanOrEqual(committed);
  });
});
