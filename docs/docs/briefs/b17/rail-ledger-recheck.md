# Brief 18 RAIL: independent ledger re-check after c665a8c

**Re-checked:** worktree `C:\dev\sukaan-wt\b16-aa`, branch `spike/b18-rail`, commits `3786f2f`, `fd11294` and `c665a8c` on `ef04a06`. I worked by reading only and changed no code. I did not compile or run anything. The orchestrator reports tsc clean and 2221 unit tests passed. Installed Prisma, read from `b15-int/node_modules`: `@prisma/client` 6.19.2, `prisma` CLI 6.12.0. This is a MongoDB connector on the Rust query engine. The engine source is not shipped, so I could not read how the connector carries out `updateMany`.

## Verdict for the branch (three commits): **LAND**

R4 is closed. There are no new High or Medium findings. Three Low findings follow (N1 to N3). None of them blocks the branch.

---

## (1) Is R4 closed?

**The runner** (`cash-and-bank-posting.service.ts:232-246`):
- `withCashAndBankTransaction` makes at most 5 attempts (`maxAttempts ?? 5`).
- It re-runs only when `isRetryableWriteConflict` holds (`cash-and-bank-rules.ts:367-373`): code P2034, or a message matching `write conflict|WriteConflict|TransientTransactionError`.
- Between attempts it waits a random time of up to 20 x attempt ms.
- When the attempts run out, or the error is anything else, it rethrows the last error.
- Each attempt calls `client.$transaction(work)` again with the same `work`. At `supplier-utility-repost.service.ts:119` that `work` is only the stamp closure, so a retry re-runs the stamp and nothing else. The Invoices were walked in their own earlier transactions, which are already committed and are not touched.

**What the stamp compares against.** The closure captures `settings.utilitySupplierVersion` from the `findFirst` at `:43`, the first read the re-post makes. A retry does not read the version again before stamping. The new transaction reads the row only through the `updateMany` filter `{ id, utilitySupplierVersion: readVersion }`. So the retry compares the current row against the start-of-run value, which is correct.

**MongoDB behaviour against the controller's plain `$inc`** (`UtilityCompanyController.ts:519`, plain `prisma`). MongoDB documents both orderings ("In-progress Transactions and Write Conflicts"):
- **The `$inc` commits after the stamp transaction's snapshot (its first read, the id lookup) but before its write.** The transaction's write to that document aborts with WriteConflict (code 112, labelled TransientTransactionError). The repo's real-Mongo test `levy-run-cancel-race.mongo.test.ts:126-191` already shows this surfaces through Prisma as a retryable P2034 (that test pits a transaction against a transaction; the plain-write case returns the same server error). The retry reads -1, which does not match 0, so `count` is 0 and the stamp returns false. The mark survives.
- **The `$inc` arrives after the stamp's write but before its commit.** The plain write waits until the transaction ends, then applies to the committed 1, giving 0. The re-post is still due, so the mark survives.
- **The `$inc` commits before the transaction opens.** The filter fails, as in fd11294.

All three orderings preserve the mark. That holds whether the connector sends `updateMany` as one command or as two. R4 is closed.

## (2) Normal path and golden master

- With no mark during the run, the transaction makes one `updateMany` on the same row, at the same point, with the same data (0 to 1), and it succeeds on the first attempt.
- `updatedAt` is set by the Prisma client in both versions. There is no `$use` or `$extends` audit hook anywhere in `src` (I grepped), so wrapping the call in a transaction changes no audit stamp.
- Ordering is unchanged. `beforeCatchUp` is awaited before the catch-up rounds (`books-catch-up.service.ts:230-237`), and the stamp is still the last thing the re-post does.
- The only observable difference is one extra round trip for the transaction. I expect the golden master not to move.

## (3) Five write conflicts in a row

**It is safe.**
- On exhaustion the stamp's transaction is aborted, so nothing is written. `utilitySupplierVersion` stays below 1, so the re-post is still due.
- The Invoice and Payment re-posts already committed are each complete, balanced documents from `syncJournalEntry`, each in its own transaction. Nothing is half-posted.
- The error escapes `beforeCatchUp`. The background job logs it, raises a CATCH_UP_BACKGROUND alarm and skips this tick's catch-up rounds (`:238-247`).
- The next trigger starts the job again: `accounting.service.ts:112` whenever the re-post is due, and `:211` every 5 minutes. The re-run is idempotent (UNCHANGED for identical lines).

**It is also close to impossible.** After the first conflict caused by a mark, the retry's filter no longer matches, so the retry writes nothing and cannot conflict. Five conflicts in a row need five unrelated writes to the same BooksSettings document, one inside each attempt. The only frequent writer is the manual-journal counter (`accounting.service.ts:785`), and each such conflict succeeds on the retry.

## (4) The two one-line extras

- **R6** (`:122`): only the wording of the log line changed. No test asserts the text (I grepped). Harmless.
- **R2** (`waafi-unrecorded-approval.rc5.test.ts:221`): the new assertion copies the one already at `:183`. `errorMessage` carries the injected error's text. Harmless, and it closes R2.

## (5) Is the R4 test honest?

The test is honest about safety and about the plumbing. It proves three things:
- The stamp goes through `run`. On fd11294 `calls` would be 1, so the test fails there.
- A P2034 is retried.
- The retry refuses and the next run re-posts at the new rate.

The test does not model MongoDB's conflict rule. See N1.

---

## Findings

**N1. Low.** `supplier-utility.test.ts:321-326, 339-345`, the R4 test and its comment.
- **What the test does.** The mark commits after the stamp's write and before its commit. FakePrisma decides conflicts at commit with a store-wide version (`fake-prisma.ts:360-366`), so the later committer, the stamp, aborts.
- **What MongoDB would do with the same ordering.** On MongoDB the first writer wins. With this ordering the stamp would commit 1 and the mark would wait and then make it 0. The test asserts -1 and two stamp attempts, which is the fake's outcome, not MongoDB's. The comment's "as MongoDB does" is therefore wrong for this ordering.
- **The real R4 gap is untested.** That gap is a mark between the stamp's snapshot and its write.
- **Safety.** Both outcomes keep the re-post due.
- **Smallest fix.** Inject the competing transaction before `work(tx)`, after one read inside the stamp's transaction, for example `await tx.booksSettings.findFirst({ where: { id: … } })`. That ordering is the real gap, and on it the fake and MongoDB agree on -1. Correct the comment. A `*.mongo.test.ts` case, held open the way `levy-run-cancel-race` does it, would prove it on MongoDB.

**N2. Low (uncertain).** `UtilityCompanyController.ts:519`, made slightly wider by c665a8c.
- **The doubt.** I could not confirm from the shipped engine that Prisma sends the mark's `updateMany` without an implicit transaction. If the engine does wrap it in one, the mark becomes a transactional write.
- **Scenario.** The mark lands after the stamp's write inside the open stamp transaction. A transactional mark would get WriteConflict instead of waiting. The controller would return an error after the Provider was saved, and the mark would be lost.
- **What changed.** The same exposure existed against fd11294's plain stamp, but the window is now an interactive transaction (a few ms more).
- **Smallest fix.** Run the mark through a retrying runner, or retry it once on `isRetryableWriteConflict`. Alternatively, confirm with a real-Mongo test that a plain `updateMany` with `$inc` waits rather than fails.

**N3. Low (carried forward, not new).** These remain open as the builder recorded them, and each needs a known-bugs entry with an owner:
- R5: the two-process ABA case.
- The same R4 gap in the chart-rename guard at `books.service.ts:239`.
- R3: no process-level `unhandledRejection` handler, waiting on the owner's ruling.

**Nothing else new found.**
- The architecture pin (`brief17-p21-slice7.test.ts:190`) matches the call text.
- The one-writer pin is unchanged.
- Production `run` is the default runner. `startBackgroundCatchUp` is called without `run` at `accounting.service.ts:112` and `:211`.
- None of the non-negotiables is touched: no ledger line, fund, amount or posting rule changes in these commits.
