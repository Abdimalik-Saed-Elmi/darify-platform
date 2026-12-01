import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { claimBooksRepost, ensureBooksRepostGuard } from "./repost-guard";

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

    let claimed = 0;
    let release: () => void;
    const bothClaimed = new Promise<void>((r) => {
      release = r;
    });
    const BARRIER_MS = 15_000;
    const barrier = async () => {
      claimed += 1;
      if (claimed >= 2) release!();
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          bothClaimed,
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () =>
                reject(
                  new Error(
                    `only ${claimed} of 2 transactions reached the barrier in ${BARRIER_MS}ms - the ` +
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

  it("the work a lost claim protects never reaches the database", async () => {
    // The first version of this case asserted the ordering of two lines in its own try block, which
    // is not a database property. This one looks at what the loser left behind: each run does its
    // "work" on its OWN probe document BEFORE claiming, so the attempt that is sent back at the
    // claim has already written something - and its probe shows that write was rolled back with it.
    //
    // THE COLLISION USES THE SAME BARRIER AS THE FIRST CASE (item 7: keep the proof, remove the
    // dice). The `wait(100)` this replaces was the inverse bet of the one recorded up there: the
    // winner held the claim for 100ms while the loser's four retries backed off ~100ms in total,
    // so on the wrong scheduling the loser ran out of attempts and the write conflict escaped
    // unretried. It failed exactly that way - on correct code - in CI run 45856371781. Now the
    // probe write opens each snapshot, both bodies meet at the barrier, and they race at the
    // claim: the loser conflicts structurally, and by its retry the barrier is already released
    // and the winner has only a commit left to finish, not a timer.
    const probes = ["000000000000000000000c03", "000000000000000000000c04"];
    await ensureBooksRepostGuard(prisma, probes[0]);
    await ensureBooksRepostGuard(prisma, probes[1]);
    let entries = 0;

    let arrived = 0;
    let release: () => void;
    const bothArrived = new Promise<void>((r) => {
      release = r;
    });
    const BARRIER_MS = 15_000;
    const barrier = async () => {
      arrived += 1;
      if (arrived >= 2) release!();
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          bothArrived,
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () =>
                reject(
                  new Error(
                    `only ${arrived} of 2 transactions reached the barrier in ${BARRIER_MS}ms - the ` +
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

    const run = (probe: string) =>
      withCashAndBankTransaction(
        async (tx) => {
          entries += 1;
          // The doomed work itself: on this run's own document, before the claim, so a lost claim
          // has something real to take down with it. It also opens this snapshot, which is what
          // makes the two claims below a structural conflict rather than a bet on timing.
          await tx.booksRepostGuard.updateMany({ where: { id: probe }, data: { version: { increment: 1 } } });
          await barrier();
          await claimBooksRepost(tx, A);
          return true;
        },
        { client: prisma },
      );

    await Promise.all([run(probes[0]), run(probes[1])]);

    expect(entries).toBeGreaterThan(2); // at least one attempt was sent back
    // Each probe moved once per COMMITTED run, not once per attempt: the sent-back attempt's
    // probe write never reached the database.
    expect(await versionOf(probes[0])).toBe(1);
    expect(await versionOf(probes[1])).toBe(1);
    expect(await versionOf(A)).toBe(2);
  });
});
