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

  it("two runs claiming ONE company's guard: one is made to wait, and both end up correct", async () => {
    let entries = 0;
    const claimAndWork = async (holdMs: number) =>
      withCashAndBankTransaction(
        async (tx) => {
          entries += 1;
          await claimBooksRepost(tx, A);
          await wait(holdMs);
          return true;
        },
        { client: prisma },
      );

    const [one, two] = await Promise.all([claimAndWork(120), claimAndWork(120)]);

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
    // is not a database property. This one looks at what the loser left behind: it claims, then
    // does its "work" on ANOTHER document, and the probe shows the work of the attempt that was
    // sent back was rolled back with it.
    const probe = "000000000000000000000c03";
    await ensureBooksRepostGuard(prisma, probe);
    let entries = 0;

    const run = () =>
      withCashAndBankTransaction(
        async (tx) => {
          entries += 1;
          await claimBooksRepost(tx, A);
          await wait(100);
          await tx.booksRepostGuard.updateMany({ where: { id: probe }, data: { version: { increment: 1 } } });
          return true;
        },
        { client: prisma },
      );

    await Promise.all([run(), run()]);

    expect(entries).toBeGreaterThan(2); // at least one attempt was sent back
    // and the probe moved once per COMMITTED run, not once per attempt.
    expect(await versionOf(probe)).toBe(2);
    expect(await versionOf(A)).toBe(2);
  });
});
