# Brief 19 STARTDATE: independent ledger re-check of a29fa5c

Saturday 14 November 2026. Reviewer: an independent ledger reviewer, read only. I changed no code and ran no git command in the main repo. I started no servers or databases.

Code: worktree `C:\dev\sukaan-wt\b16-sa`, branch `spike/b19-startdate`, commit `a29fa5c` on `de098e9`. The orchestrator compiled it (tsc clean) and ran the pm, core, routes and architecture tests: 596 passed, 0 failed. I read CONTEXT.md, ADR-009, 010, 012, 044, 045 and 048, the owner's night ruling (`docs/questions/b16/RULINGS-2026-11-13-NIGHT.md`), the first review, the contract, the full diff, and the code it touches. Paths are relative to the worktree's `src/` unless they start with `scripts/`.

## Verdict

**LAND AFTER FIXES. One Medium (R1, the F3 residual); everything else is Low.**

- F1 is closed.
- F2 is closed.
- F3 is reduced but not closed. Detection after the commit catches only part of the race. The rest is still silent.
- R1 is cleared either by the prevent fix below, or by the owner explicitly signing off the residual in TO-OWNER.md (cost: "not measured").

## The questions

### 1. Is F1 closed? Yes.

The key fact is in `areas/pm/pm-unit-scope.ts:89-124`: scope is decided by the `RentalUnit` roles alone. The period row's dates are never read for money. The only readers of `pmBuildingAttachment` are the scope rule (which reads no date) and this service. So a document can be stranded only if a role's days are taken away. Each road I tried is covered:

- **Roles that move** are judged over `[role.from, new start)`.
- **Roles of the period that ended before the new start** (`service.ts:461`) are judged over their whole span. With nothing standing on them, the move is still refused (`START_MOVE_CLOSES_ENDED_ROLE`).
- **A re-added unit** ([1,6) ended, then [12,∞) open): the ended row is caught by `endedBefore` and the open row by `moving`. Both spans are read per unit (`closing` is now an array).
- **A unit added later**: covered by the same rules.
- **Boundaries** are right:
  - a role ending exactly on the new start is `endedBefore`;
  - a role beginning on the new start is untouched;
  - a zero-length row holds no day.
- **Handover roles that began before the old start** are not judged, and that is safe. The change neither re-dates nor ends them, so scope still says the unit is in on every one of their days. Nothing on them can be stranded.
- **Soft-deleted units, and units moved to another building**: their roles are not touched, so scope is unchanged.

### 2. Is F2 closed? Yes.

- **Inside the transaction.** `recordBuildingPeriodCorrection` is a plain `create` through `tx` (`service.ts:734`). The audit row is `tx.auditLog.create` inside the same `$transaction` (`controller.ts:183`). The failing-audit test proves the rollback, and that a retry is a real retry.
- **Append-only.** The new writer only ever creates.
- **Readers of Unit Events:**
  - `rolesFromEvents` ignores the new event, because `PM_BUILDING_ATTACHMENT` is not in `UNIT_ROLE_KINDS` and the facts carry no `effectiveFrom`.
  - `readUnitHistory`'s lease and ownership fold filters by `sourceKind`.
  - `syncOwnershipHistory` and the lease sync load by `sourceKind`.
  - `double-sale.ts` filters by its own kinds.
  - The history screen shows only the self-contained `text`.
- **Audit row shape.** It has the same fields `createAuditLog` writes. Neither the old call nor the new one set `ipAddress`, `userAgent` or `companyName`. Writing `tx.auditLog.create` directly has precedent in `company-time-zone-fix.ts:44` and `books-start-relabel.ts:77`.

### 3. Is detection-only enough for F3? No. See R1.

Durability and visibility:

- The alarm is a durable `PostingFailure` row, plus a tagged `[BOOKS_POSTING_FAILED]` log line.
- Nothing in `src/` reads `PostingFailure`. The golden master calls it "operator query, screen: none".
- So in practice only three people or places see it: the administrator who made the change (if the web shows `warnings`), whoever greps the logs, and whoever queries the collection.

### 4. Is EARLIER still allowed, and does it still invalidate nothing? Yes.

- There is no closed span and no re-check.
- `endedBefore` is empty for EARLIER.
- The only addition is the `CORRECTION` event of the period on its units.
- New edge: EARLIER is now refused for a building with no live unit (`START_CHANGE_CANNOT_BE_RECORDED`). That is harmless: no role exists to open any day.

### 5. Is the new constant harmless? Yes.

- `PM_START_CHANGE_STRANDED_DOCUMENTS` is only an added key.
- Nothing enumerates the operations.
- Only the new route writes it, and the golden-master scenario does not call that route. Its `05-alarms/posting-failures.json` is unchanged.
- No existing writer was touched.

### 6. Are the tests honest? Yes.

- The F1 test that used to assert the defect is now inverted.
- The audit-in-transaction test fails the write and checks that nothing was committed.
- The F3 test injects the document at the only point a concurrent commit can appear.

Gaps (Low):

- There is no test for `START_CHANGE_CANNOT_BE_RECORDED`.
- There is no test for a re-added unit with both an ended row and an open row.
- There is no test for a handover role ending inside the closed window.
- No test shows the race that detection cannot catch, which is R1's point.

## Findings

### R1 (Medium). F3's re-check catches a racing document only if it committed before the re-read. A later commit is still stranded silently.

Where:
- `areas/pm/building-attachment.controller.ts:207`
- the other side: `services/owner-invoice/owner-invoice.service.ts:466` (scope read outside any transaction) and `:508` (the invoice transaction)

**Scenario.** It is the same write skew as before, with one more step:
1. The charge run reads flat 7 as in force on 1 December (`:466`).
2. The move commits, then re-reads the closed days a few milliseconds later and finds nothing.
3. Between the charge run's scope read and its commit come `loadDraftLines`, numbering, the invoice create and the books posting. That commit lands after the re-read.
4. The result is a December Owner Invoice on a day outside Property Management. There is no refusal, no warning and no alarm.

The same holds for the expense and supply-usage owner-charge writers (`owner-charge.service.ts:49/62`, `stock/supply-usage.service.ts`). Their in-transaction scope read is against a snapshot taken before the move committed.

**How likely.** It is low but real. It needs an administrator's LATER correction on a building at the same moment as a charge run or an owner-charged expense or usage for one of its units on the closed days. The charge run's window, from its scope read to its commit, is several round-trips. The re-check runs almost at once after the commit. So the re-check probably misses most of the races that do happen, not catches them. The ruling says "Refuse it".

**Smallest fix (prevent).** In `createOwnerInvoice`'s transaction, and in the transactions of the two owner-charge writers:
1. Claim `claimUnitLetting` for each charged unit that is in a building with a Property Management period.
2. Then re-read scope with `tx`.

A concurrent move then conflicts, because it claims the same guards (`service.ts` "closing" loop). Limited to attached buildings, this writes nothing on the demo seed (D2: no period rows), so the golden master is unchanged. Confirm that by running it.

**Alternative.** The owner signs off the residual explicitly in TO-OWNER.md (cost: "not measured").

### R2 (Low). The period row itself is still unmarked.

The ruling says "mark the row as a correction". The record is now durable on the units' history (`sourceRef` = the period id) and in the audit log. But `GET .../attachments` and the `pm_building_attachments` row still cannot tell a back-dated period from an original one (contract line 11).

**Fix:** `readPmBuildingPeriods` returns `corrected: true` (or the corrections) from the period's Unit Events. Alternatively, bring it to the owner as a reading of "mark the row".

### R3 (Low). Two refusals may each name a date the other then refuses.

Where: `service.ts:695` and `:714`.

`START_MOVE_STRANDS_DOCUMENTS`' `latestAllowed` ignores the ended roles. With a document on 15 November and an ended role [12, 15), it says "on or before 15". A retry on the 15th is then refused with "on or before 12". This is not unsafe.

**Fix:** take the minimum with the `endedBefore` start dates.

### R4 (Low). A docstring claim is false, and F7 is still open.

`core/unit-history.service.ts:350` says that "the step 7 Ownership/Lease fold never reads it at all". But `scripts/phase0-step7-unit-history-up.ts:57` folds every event, unfiltered. After any start change, `eventsByType.CORRECTION` trips "the backfill wrote a CORRECTION". The new event is written on every unit of the period, so it trips more often than the role correction alone. The fold itself does not misread it: `state` is undefined and the event is skipped, so there is no mismatch.

**Fix:** filter `checkUnitHistory`'s events to `OWNERSHIP` and `LEASE`, or correct the comment.

### R5 (Low). F8 and F10 are unchanged.

- **F8:** a unit added at the same moment as the move is still not made to conflict with it. Its role then begins before the period, which strands no money.
- **F10:** `authorisedByPersonId` is supported by the new writer, but the caller does not pass it (`service.ts:734`).

### R6 (Low). Units that were never in the period get its correction.

`service.ts:469`: when no unit of the period holds a role, the period's correction is written on every live unit of the building. Its text then appears in the history of units that were never in it. The wording ("This unit's own dates are unchanged") keeps it true, so this is acceptable.

## Check of ae9de39

Saturday 14 November 2026. Read only. This is a first review of the change to three existing money writers. The orchestrator compiled it (tsc clean) and ran the unit suite (2310 passed, 0 failed). The golden master and live-database suites were still running when I wrote this.

### Verdict for the whole branch (de098e9 + a29fa5c + ae9de39)

**LAND, on condition that the golden master and live-database suites come back green.** R1 is closed. Nothing new is High or Medium. The findings below are all Low.

### 1. Is R1 closed for every writer? Yes.

The claim is a real write. `claimUnitLetting` is an `updateMany` that adds 1 to `version` on the guard document whose `_id` is the unit id (`areas/pm/reservation/unit-letting-guard.ts:66-69`). That is the same document the move writes for every unit whose days it closes. Three writers now claim it, in their own transaction:

- `createOwnerInvoice`, at `owner-invoice.service.ts:515`. This one function serves both the run and a hand-made invoice. It is the only creator of `ownerInvoice`; the other two `ownerInvoice` writes are a recompute and a cancel.
- the expense owner-charge writer, at `owner-charge.service.ts:193`.
- the supply-usage owner-charge writer, at `supply-usage.service.ts:185`.

I walked through each way a charge transaction C and the move M can overlap:

- **C commits before M takes its snapshot.** M reads the charge and refuses, naming it.
- **C commits after M's snapshot, but before M claims the guard.** M's claim hits a document changed after its snapshot. That is a write conflict, and M answers 409 `CONCURRENT_CHANGE`. When the administrator tries again, the charge is named.
- **Both are open at once.** Whichever writes the guard second gets a write conflict. MongoDB raises this at once; it does not wait for a lock.
- **M commits before C claims the guard.**
  - In the invoice, the claim is the transaction's first operation. So C's snapshot already contains M, and the scope re-read inside the transaction refuses the invoice.
  - In the two charge writers, the transaction has already read other rows. Their claim then conflicts with M's committed write, so the runner runs them again, and on that run the rule refuses.

No overlap leaves a stranded document. The re-check after the commit (F3) stays as a second line of defence.

### 2. Buildings with no Property Management period

I found no new write, and the same postings in the same order.

**Owner Invoice:**
- One extra read: `pmBuildingAttachment.findMany` for the buildings of the invoice's lines (`:604`).
- If the lines have no building, there is no read at all.
- The claim, the re-read inside the transaction and the new retry all sit behind `guarded.length`, so they never run here.

**Expense and supply usage (`claimOwnerChargeUnit`, `owner-charge.service.ts:74`):**
- Inside the transaction, one extra read: the company's period rows.
- When the company has periods but this unit's building has none, one more read: the unit's building.
- The `unitLettingGuard` collection is not written in either case.

### 3. Is the new retry in `createOwnerInvoice` safe? Yes.

- **One transaction.** The claim, the scope re-read, the number, the invoice with its nested lines, and `postOwnerInvoiceIssued(tx)` all run in one `$transaction`. The posting uses only `tx`.
- **No double invoice, no half-written invoice.** A lost attempt writes nothing. As a backstop, the unique `(ownerId, periodKey)` index turns a second create into `OWNER_INVOICE_EXISTS`.
- **No burned invoice number.** The number is the highest existing number plus one, read inside the transaction. There is no counter to burn.
- **No double posting.** The posting is inside the same transaction as the invoice.
- **Only write conflicts are retried.** The retry needs both `guarded.length` and `isRetryableWriteConflict` (P2034, or a write-conflict or transient-transaction message). An unknown-commit result does not match it.

### 4. A charge run across many owners

- **Transactions stay small.** Each owner is a separate, short transaction.
- **Stable order.** Each invoice claims its units in sorted order. The move claims in its own row order.
- **No deadlock.** MongoDB aborts a conflicting write at once instead of waiting for a lock, so a deadlock cannot form.
- **Livelock is bounded.** A charge can lose at most 5 attempts, and the move does not retry at all.
- **Two runs at once:** they conflict, retry, and the second then hits `OWNER_INVOICE_EXISTS`.
- **A lease writer at the same moment:** it conflicts, and its own runner tries again.

See A1 for the one cost of the retry design.

### 5. Edits and removals of owner charges are unchanged

The claim runs only on the new-charge branch, under the existing condition. That condition excludes a charge kept on its first Owner, a charge being reversed, and a usage recorded without a charge. See A3 for a gap that comes with that.

### 6. Are the tests honest? Yes, within what the fake can prove.

The fake aborts the later of any two writers, not just two writers on the same document. So the race tests prove the whole path (conflict, the re-run, the rule's refusal, nothing written) but not that the two writes really conflict on MongoDB. That rests on two things the tests do show:

- the charge writes the same guard document the move writes (the version is checked);
- the guard's own conflict, which is proved against a real database in `reservation.service.mongo.test.ts`.

Gaps:

- **The invoice "race" test** commits the move before the invoice's transaction opens. It proves the scope re-read inside the transaction, not a conflict in mid-transaction.
- **No test** reaches the new invoice retry, or its five-conflict `CONCURRENT_CHANGE`.

### Findings

#### A1 (Low). The invoice retries a conflict at once, with no wait.

Where: `owner-invoice.service.ts:570`.

**Scenario.** A move's transaction holds the guard writes while it reads documents, which can take hundreds of milliseconds. All five immediate retries can fail inside that time. The run then skips that owner with "Try again".

This is visible to the user and strands nothing.

**Fix:** wait before each retry, as `withCashAndBankTransaction` does (`sleep(Math.random() * 20 * attempt)`).

#### A2 (Low). A guard created inside the charge writers' transaction.

Where: `owner-charge.service.ts:74`.

**Scenario.** It is the first owner charge on a unit that has never had a guard. If two writers create that guard at the same moment, one gets a duplicate-key error or a write conflict inside its transaction. On MongoDB that aborts the transaction, so catching the duplicate key does not keep the transaction usable. The likely result is a retry, or an error answer.

It strands nothing. The move's own creation of guards inside its transaction has the same pattern, and it predates this commit.

**Fix (optional):** create the guard before the transaction, as `createOwnerInvoice` does at `:504`.

#### A3 (Low; existing behaviour, outside this branch). An edit of an expense is not re-judged.

**Scenario.** An Owner Charge on an Expense is kept on its first Owner when the Expense is edited (Brief 17), and it is not judged again. An edit that moves the Expense's date onto a day a later start has closed therefore stands. That is true whether the edit comes after the move or at the same moment, because an edit claims no guard.

**Fix:** raise it with the owner, or re-judge the scope whenever an edit changes the date of a kept charge.

#### A4 (Low; existing behaviour, outside this branch). A first tick at the same moment as a charge.

**Scenario.** A building's first tick, back-dated, can commit beside a charge that read "no period" and so claimed nothing. That is the Brief 16/17 tick race, not something this change introduced.
