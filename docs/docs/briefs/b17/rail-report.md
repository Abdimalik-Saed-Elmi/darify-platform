# Brief 18, builder RAIL: the two payment-rail faults (P21S7-F2 and P21S7-F3)

**Worktree:** `C:\dev\sukaan-wt\b16-aa`. **Branch:** `spike/b18-rail`, from the landed tip `ef04a06`. Not pushed.

| Commit | What |
|---|---|
| `3786f2f` | Fault 1: the legacy WaafiPay callback is awaited |
| `fd11294` | Fault 2: the supplier-utility re-post no longer stamps over a change made while it ran |

**Nothing here was compiled or run.** The worktree has no `node_modules`. Every line was written by reading. The orchestrator does the first `tsc`, the architecture test, the suites and the golden master. No schema change, so no `prisma generate` is needed for this work.

**Shape copied.** Fault 1: the handler's own existing catch in `WaafiPayWebhookController.ts` (nothing new). Fault 2: the conditional write in `ensureChartOfAccounts` (`src/services/books/books.service.ts:239`, Brief 16 ledger review F1: "write only while the row still carries the value this plan read") and the atomic step used by the number counters and stock (`{ increment }` / `{ decrement }`).

---

## Fault 1: the missing await (P21S7-F2)

### Cause
`src/controller/public/WaafiPayWebhookController.ts`, the last line of the handler's `try`: `return handleLegacyCallback(req, res, settings);` with no `await`. An `async` function that returns a promise without awaiting it has already left its `try` when that promise rejects. So anything `handleLegacyCallback` threw (the row read, the write of the provider's answer, an unexpected error from finalize, which it rethrows on purpose) never reached the `catch` three lines below. The handler's promise rejected, Express 4 drops the promise a route handler returns, no answer was sent, and the rejection was unhandled. There is no `unhandledRejection` handler in `src`, so Node stops the process.

### Fix
One word: `return await handleLegacyCallback(req, res, settings);` and the comment above it rewritten (it used to say the missing await was deliberate). The error now reaches the handler's existing catch: `logger.error("waafiPayCallbackWebhook", error)` and `500 "error"`, the same answer the signed path gives for an unexpected error. The provider delivers again.

Nothing about the money moved. Inside `handleLegacyCallback` the order is untouched: the approval is written to `rawResponse` before finalize, `finalizeWaafiApprovalOrAlarm` writes the `WAAFI_APPROVED_NOT_RECORDED` row before it rethrows, the row stays in flight, reconcile and poll retry it. Expected refusals (a `WaafiPayInvoiceError` other than NOT_FOUND) are still logged as a warning and answered 200.

### The pinned test: before and after
`src/services/financial/waafi-unrecorded-approval.rc5.test.ts`, "legacy callback on an in-flight row".

- **Before** it asserted: `await expect(legacyCallback(approved("REF1"))).rejects.toThrow("injected books posting fault")`, then no Payment and one `WAAFI_APPROVED_NOT_RECORDED` row. The first line pinned the defect: the handler's promise rejecting.
- **After** it asserts: the handler answers **500**; no Payment; the one `WAAFI_APPROVED_NOT_RECORDED` / `FINALIZE_FAILED` row; the row is still `PROCESSING` with the approval stored in `rawResponse`; and, with the fault cleared, `reconcileInFlightWaafiTransactions` records it (`COMPLETED`, one Payment).
- **Why this is the right assertion.** What RC5 protects is "a paid approval never ends with nothing recorded and no alarm". That is still asserted, and more of it than before (the stored approval and the retry were not checked on this path). The rejection was never a requirement; it was a side effect that the test happened to observe. A webhook handler must answer, and 500 is what makes the provider deliver again. The test's helper `legacyCallback` now awaits the handler and returns the captured status; it had one caller.

### New test
`src/services/financial/waafi-legacy-callback-fault.b18.test.ts` (4 tests). The handler is called **as Express calls it**: its promise is dropped (`void`), and the test waits for the answer. A `process.on("unhandledRejection")` listener counts rejections. The database error is injected at the client.

1. `prisma.$transaction` rejects while the Payment is recorded: answered 500, logged once by the handler, **no unhandled rejection**, no Payment, the approval stored, the alarm row written naming "the legacy callback". Delivered again with the database back: one Payment, 100 in the account; delivered a third time: still one.
2. `prisma.waafiPayTransaction.findUnique` rejects (the first read): 500, logged, no unhandled rejection, nothing written, no alarm row; delivered again, recorded.
3. The handler's promise itself resolves on a database error.
4. Control: no fault, 200, one Payment, nothing logged.

On the code before the fix, tests 1 to 3 fail: no answer is ever sent (the helper returns `null` after 3 seconds) and the rejection is unhandled.

### Golden master
Expected delta: **none**. The scenario drives the signed webhook only (`scenario.ts:550, 723`), never the legacy callback with a fault. The previous review said this fix "ships with its own reviewed golden-master delta"; reading the scenario, there is nothing for it to move. If any file moves, treat it as a regression.

### The same mistake elsewhere on the payment callback paths
I read the three public webhook controllers, `waafi-invoice-payment.service.ts`, `waafipay-webhook.service.ts`, `waafi-payment-rail.ts`, the port, the admin and tenant WaafiPay controllers' call sites, `afterPaymentCommitted`, and searched `src` for `void f(`, `.then(`, `.catch(` and un-awaited calls of every exported rail function.

**The same fault on the same rail: none other.** The one line was the only one.

Looked at and not the fault (listed so the reviewer need not repeat it):
- `waafi-invoice-payment.service.ts:1620, 1633, 1646`: `return readWaafiTransactionWithInvoice(...).then(...)` inside `readWaafiPayTransactionStatus`. No `try` around them, and every caller awaits. Correct.
- `waafi-invoice-payment.service.ts:95, 140, 224`: non-async helpers that `return raisePostingFailure(...)`; their callers await, and `raisePostingFailure` never throws.
- `waafi-payment-rail.ts:19-20`: arrow functions returning the promise; the controller awaits both.
- `PlatformWaafiPayWebhookController.ts` (the platform billing rail) and `HormuudWebhookController.ts`: every call inside the `try` is awaited.
- The signed path of `waafiPayCallbackWebhook`: awaited throughout.

**Other dropped promises in the codebase, not on this rail, not changed:**
- `src/services/books/books-catch-up.service.ts:226`: `void (async () => { try … catch … finally })()`. Its catch awaits `raisePostingFailure`, which never throws, so it cannot reject. Safe today; it would not be if anything that can throw were added to that catch or finally.
- `void recordOutboundMessage(...)` (10 sites in `messaging/`, `sms/`, `WhatsAppSettingsController.ts`) and `void sendMaintenanceCreatedMessages / sendMaintenanceUpdatedMessages` (4 sites): each callee wraps its whole body in try/catch. Safe by the callee's discipline only.
- `src/services/integration/whatsapp-web.service.ts:580`: has its own `.catch`.

**Not fixed, and worth a ruling:** there is no process-level `unhandledRejection` handler in `src`. One line in `index.ts` that logs and keeps serving would make the whole class non-fatal. It is a behaviour decision about the whole process, outside "the same fault on the same rail", so I did not add it.

---

## Fault 2: the lost update on the supplier-utility re-post (P21S7-F3)

### The race, written down before the fix
Two writers of one field, `BooksSettings.utilitySupplierVersion`:
- **The re-post** (`repostSupplierUtilities`, pm, run by the books' background catch-up): reads the settings row first (`:43`), is due when the version is below 1, walks every Invoice that carries an in-house utility charge (one transaction each, minutes on a large Company), and at the end, if nothing failed, **wrote 1 with no condition**.
- **The stale mark** (`markSupplierUtilitiesStale`, called by `UtilityCompanyController.ts:519` after a Utility Provider's Supplier or buying rate is saved): **wrote 0**.

The interleaving that loses the change:
1. Re-post reads version 0 (due).
2. Re-post re-posts Invoice A with the Provider's Supplier and rate as they are.
3. A user changes the Provider's buying rate. The controller saves it, then marks stale: writes 0.
4. Re-post re-posts the remaining Invoices (with the new rate), finishes with nothing failed, writes 1.

What is lost: the mark of step 3. Invoice A and its Payments keep the old Supplier share. Owed to Utility Providers and Uncollected Supplier Utility are wrong for that Supplier, the settings say "done", nothing is due, nothing alarms.

**A point the previous review missed.** Its proposed fix was a compare-and-set on the value read. On its own that does not close its own scenario: the re-post read 0 and the stale mark writes 0, so the row still holds the value read and the stamp goes through. The stale mark has to leave a value the re-post cannot have read.

### Fix (no schema change, no new mechanism)
`src/services/books/supplier-utility-version.ts`:
- `markSupplierUtilitiesStale` now takes one off the number atomically: `data: { utilitySupplierVersion: { decrement: 1 } }`. From done it goes 1 to 0 exactly as before; marked again it goes to -1, -2. "Due" is still "below `UTILITY_SUPPLIER_VERSION`", so `supplierUtilityRepostDue` is unchanged. No two marks leave the same number.
- `stampSupplierUtilityVersion(db, settingsId, readVersion): Promise<boolean>` is now a conditional update: `updateMany({ where: { id: settingsId, utilitySupplierVersion: readVersion }, data: { utilitySupplierVersion: UTILITY_SUPPLIER_VERSION } })`, returning whether one row was written.

`src/services/financial/supplier-utility-repost.service.ts`: the re-post passes `settings.utilitySupplierVersion` (read at the top, before anything else is read). When the stamp is refused it logs one info line and returns the same `{ invoices, payments, failed }` as before. The settings stay due; the next sync runs the re-post again, and `syncJournalEntry` re-posts only the entries that differ.

Why it is right for every position of the change (the controller saves the Provider first, then marks):
- mark after the re-post's read: the number has moved, the stamp is refused, the re-post runs again and sees the change;
- mark before the re-post's read: the change was saved before the mark, so every Invoice the re-post walks sees it; the stamp goes through.
The cost is at most one extra run that changes nothing.

On the normal path (no change in between) the stamp writes 0 to 1 as before and no posting, order or amount changes. The field is not in any API response (`getBooksSettingsView` returns only whether it is due) and the golden-master scenario never changes a Utility Provider. Expected golden-master delta: **none**.

The books still hold every write of the field; pm writes nothing of `BooksSettings`. No import was added in production code.

### Tests
`src/services/financial/supplier-utility.test.ts`, a new `describe` (5 tests). The interleaving is forced through the re-post's own `run` option (the transaction runner it is handed): a wrapper makes the concurrent change exactly as the controller does (the Provider's row, then `markSupplierUtilitiesStale`) between two steps of the re-post.

1. **The race itself.** Change lands after the Invoice was re-posted and before the stamp. First run: `{1, 1, 0}`, Owed to Utility Providers 33 (out of date), the settings **not** stamped and still due. Second run: `{1, 1, 0}`, Owed 20, Utility Income 20, Uncollected 0, version 1. Third run: nothing. On the old code the first run stamps 1, the second returns zeros, and Owed stays 33: the test fails at the "still due" line.
2. Change lands after the settings read and before the Invoice is re-posted: the Invoice takes the new rate, the stamp is still refused, the extra run posts no Journal Entry and stamps.
3. No change in between: stamped 1 as before.
4. Three stale marks leave 0, -1, -2, each due.
5. The stamp is refused when the row moved on, accepted with a fresh reading, refused again when repeated.

### Pinned test changed
`src/architecture/brief17-p21-slice7.test.ts:188` matched the source text `stampSupplierUtilityVersion(db, settings.id)`. It now matches `stampSupplierUtilityVersion(db, settings.id, settings.utilitySupplierVersion)`. It pins that pm asks the books to stamp; the call gained an argument. The one-writer test beside it is untouched and still holds.

### Found and not fixed
- **Two re-posts of one Company overlapping, on two server processes** (the "one catch-up per Company" guard is in memory, per process). Both read 0; one finishes and stamps 1; a user changes a rate (1 to 0); the other finishes and its stamp of "0 to 1" goes through, though it walked some Invoices before the change. This needs three things to coincide, and it existed before in a wider form. The value 0 can recur because "done" is a constant. Closing it properly needs a counter that never repeats, separate from the done flag: a new field on `BooksSettings` (for example `utilitySupplierStaleCount`, incremented by the mark, compared by the stamp), plus a backfill script for existing rows because Prisma on MongoDB refuses a required field that is missing. **That is a schema change, so I did not build it. Estimate: 3 to 4 hours** with tests and the script. I considered packing a generation into the existing number (done values above 1); I rejected it because it breaks the field's other job, forcing a re-post for everyone by raising `UTILITY_SUPPLIER_VERSION`.
- **The Provider save and the stale mark are two separate writes** (`UtilityCompanyController.ts:486` and `:519`), not one transaction. A crash between them saves the change with no mark, and nothing re-posts. Older, in the utility controller, not this race.
- **While no Books Start Date is set**, nothing stamps, so each Supplier or rate change takes the number one lower. Harmless (it is still "due"), but the stored number is no longer always 0 or 1. Any script or report that tests `=== 0` would be wrong; I found none in `src` or `scripts`.
- The Prisma schema's comment on the field ("1 once … re-posted") is still true but does not mention the numbers below 0. I did not touch `schema.prisma`, to keep this free of any schema diff. The meaning is written in the version file.

---

## Doubts
1. **Not compiled, not run.** Most likely compile complaints: the generic arrow `run` wrappers in the new supplier-utility tests; the spread of the fake delegate in the new WaafiPay test's prisma mock.
2. **The unhandled-rejection listener** in the new WaafiPay test sits beside Vitest's own. On fixed code nothing fires, so it should not matter; I could not check how Vitest reacts to a second listener.
3. **Fault injection through `prisma.$transaction`** in the new WaafiPay test assumes finalize opens its transaction on the global client (it does: `withCashAndBankTransaction` with no client) and that the alarm row is written outside a transaction (it is: `postingFailure.create` on the global client).
4. **`{ decrement: 1 }` on a row that lacks the field.** MongoDB's `$inc` treats a missing field as 0, giving -1 (due), where the old code gave 0 (due). Same outcome. Prisma would already fail to read such a row, so I do not think the case exists.
5. **The second run's counts in race test 1** (`{1, 1, 0}`) assume both the Invoice entry and the Payment entry differ when the rate goes from 0.33 to 0.20 on a fully paid Invoice. By the rules they must; if the Payment count is off, look at the test before the fix.
6. **I did not read all of `docs/decisions/`.** I read `CONTEXT.md`, ADR-001 and ADR-048 in full and searched the rest for concurrency, optimistic-check and unhandled-error rules (none bear on this). The two previous reports were read in full.
7. The old comment in the controller said the missing await was kept "as before". If anything outside this repo relied on the legacy callback hanging rather than answering 500 on an error, it will now see the 500. I know of nothing that does.

No server or database was started. Nothing was pushed. `main` and `phase-0/boundaries` were not touched. `copyData.js` was not opened. This report is not committed.

---

## After the ledger review

Review: `rail-ledger-review.md`. `3786f2f` LAND; `fd11294` LAND AFTER FIXES (R4). The orchestrator compiled both commits clean and every test passed on the first run.

**New commit: `c665a8c`.** Written by reading; not compiled or run by me.

### R4: the stamp was probably not an atomic compare-and-set
**What I checked first, as asked.**
- **The pattern I copied runs outside a transaction.** `ensureChartOfAccounts` (`books.service.ts:223-247`) is called with the plain client at `accounting.service.ts:131, 209, 286` (`db()`), and from the catch-up and the Opening Balances with whatever client they hold. Its conditional rename at `:239` therefore has the same gap the reviewer describes. I did not change it: it is a display name, not money, and it is outside this task. It should go on the defect list.
- **Whether the repo's Prisma documents this: I could not confirm it.** `package.json` pins `@prisma/client ^6.19.0` and `prisma ^6.12.0`. There is no `node_modules` in this worktree, so I could not read the installed engine or its documentation, and I did not go to the network. From memory, the MongoDB connector's `updateMany` does find the matching ids and then update by id, as the reviewer says. That is recollection, not something I verified. The fix is correct whichever way it turns out.

**What changed.**
- `supplier-utility-repost.service.ts`: the stamp now runs in the re-post's transaction runner, `await run((tx) => stampSupplierUtilityVersion(tx, settings.id, settings.utilitySupplierVersion))`. A stale mark that commits while the stamp's transaction is open is a write conflict; `withCashAndBankTransaction` runs the stamp again, it reads the new number and refuses. A mark that committed before the transaction began fails the condition as before.
- `supplier-utility-version.ts`: the function body is unchanged. Its comment now says to call it with a transaction client, and why.
- `brief17-p21-slice7.test.ts`: the pin now matches `run((tx) => stampSupplierUtilityVersion(tx, settings.id, settings.utilitySupplierVersion))`.
- The normal path's write is the same: one row, 0 to 1, at the same point. It is now inside a transaction of its own. Expected golden-master delta: none.

**Test added** (`supplier-utility.test.ts`, "R4"). The fake can show it, because its transaction runner gives snapshot isolation and aborts the later writer. The wrapper on `run` lets the stamp's conditional write happen, then commits the rate change and the stale mark in another transaction before the stamp's transaction commits. Asserted: the stamp ran twice, the first write of 1 never committed, the version is -1 and due, and the next run re-posts at the new rate (Owed 20) and stamps. One limit: the concurrent mark is made in a transaction because the fake only sees competing writes between transactions; on MongoDB the controller's plain `$inc` conflicts with an open transaction in the same way, but only a `*.mongo.test.ts` case would prove that. I did not add one: I cannot run a database here, and getting a real write to land inside an open transaction's two commands needs timing I could not check by reading.

### Two Low findings fixed in the same commit, because each is one line
- **R6:** the refused-stamp log line now also names the other cause, "or another run stamped first".
- **R2:** the RC5 legacy-callback test now asserts the alarm row's message contains "injected books posting fault", so the 500 is tied to the injected fault.

### Added to the "found and not fixed" list
- **R5, the second shape of the two-process race.** Re-post A reads 0. A mark takes the number to -1. Re-post B, on another process, reads -1 and stamps 1. A second mark takes it to 0. A then stamps: its condition (0) matches and it writes 1, though A walked Invoices before the second change. Like the first shape, it needs overlapping runs on two processes and marks at the right moments; `vercel.json` suggests several instances may be normal, which makes it less remote. Both shapes have one cause (the value 0 can recur because "done" is a constant) and one proper fix: the separate never-repeating counter field plus a backfill script, a schema change, 3 to 4 hours. It needs an entry in known-bugs with an owner.
- **R1** (one alarm row per redelivery while a fault persists) and **R7** (`$inc` on an explicit `null`, only possible on a hand-inserted row): no change, as the reviewer advises.
- **R3** (no process-level `unhandledRejection` handler): still waiting for the owner's ruling.
- **The chart-rename guard** at `books.service.ts:239` has the R4 gap too (above).

### Doubts after this commit
1. **A stamp that hits five write conflicts in a row now throws** out of the re-post (the runner gives up after five attempts), and the background catch-up stops with its alarm row. Before, the stamp could only throw on a database error. Five marks landing inside five consecutive stamp attempts is not a realistic case, and the settings stay due, so I left it.
2. **The stamp now always opens a transaction**, even for a Company with no utility Invoices, where the re-post used to make one plain write. Transactions are already required everywhere else in posting, so this should cost nothing but one more round trip.
3. The R4 test counts runner calls to find the stamp (the second call, with one Invoice). If the re-post ever calls the runner for something else, the test needs its count changed.
4. The connector's behaviour is unconfirmed, as said above.
