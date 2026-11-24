# Brief 18 RAIL: independent ledger review of the two payment-rail fixes

**Reviewed:** worktree `C:\dev\sukaan-wt\b16-aa`, branch `spike/b18-rail`, `3786f2f` (fault 1) and `fd11294` (fault 2) on `ef04a06`. I reviewed by reading only. Nothing was compiled or run. I formed my view from the diffs before I read `rail-report.md`.

| Commit | Verdict |
|---|---|
| `3786f2f` (legacy callback awaited) | **LAND** |
| `fd11294` (re-post stamp guarded) | **LAND AFTER FIXES**: R4 |

---

## Commit 3786f2f: the missing await

### What I checked
- **Every branch of the handler is now caught.** `WaafiPayWebhookController.ts:143-245`: everything inside the `try` is awaited. That covers `resolveCompanyWaafiSettings`, `isWaafiWebhookEventProcessed`, `handleSignedEvent`, `recordWaafiWebhookEvent`, `assertPaymentRailKindsHandled` and now `handleLegacyCallback` (`:241`). Inside `handleLegacyCallback` (`:85-136`), every DB call and `finalizeApproval` are awaited, and the only `throw` (`:131`) now reaches the outer catch. `afterPaymentCommitted`, `recordOverpayment` and `raisePostingFailure` never throw, so nothing can fail after the Payment commits.
- **Other floating promises on the public payment paths:** none. `PlatformWaafiPayWebhookController.ts` awaits inside its try. `waafi-invoice-payment.service.ts:1620/1633/1646` return `.then` chains that their callers await. `waafi-payment-rail.ts:19-20` return promises that the controller awaits. There is no `unhandledRejection` handler anywhere in `src`, so the crash the old code could cause was real.
- **Does a 500 risk recording the payment twice?** No. Recording is idempotent. `finalizeWaafiPayTransaction` returns early when the transaction is COMPLETED (`:965`). It checks for an existing gateway payment before the transaction (`:1054`) and again inside it (`:1147`). The partial unique index on `gatewayReference` is handled at `:1205-1217`. Before the fix the provider got no answer at all and would also have retried, so a 500 adds no redelivery risk.
- **The approval is still stored before anything that can fail late.** The `rawResponse` write (`:112`) comes before `finalizeApproval`. If that write itself fails, nothing is stored, the provider gets a 500, and it delivers again. That is correct.
- **Is the pinned-test change honest?** Yes. The RC5 test still asserts no Payment and the FINALIZE_FAILED alarm row. It now also asserts the row is still PROCESSING, the approval is stored, and reconcile records the payment once the fault clears. The new `b18` tests fail on the old code: test 1 and test 2 get `null` instead of 500, and test 3 rejects. The 3 s wait is inside Vitest's 5 s default timeout.
- **Golden master:** the scenario drives the signed path only (`scenario.ts:550, 723`), so I expect no delta.

### Findings
**R1. Low.** `waafi-invoice-payment.service.ts:188-197`. While a fault persists, every redelivery that gets a 500 writes another WAAFI_APPROVED_NOT_RECORDED row, so staff see several alarms for one approval. The old code did the same, and crashed as well. Fix: none now. Deduplicate per reference in Phase 1 if staff complain.

**R2. Low.** `waafi-unrecorded-approval.rc5.test.ts:216`. The old test pinned which error escaped. The new one checks the 500 but not that the injected fault caused it. Fix: add `expect(String(unrecorded()[0].errorMessage)).toContain("injected books posting fault")`.

**R3. Low (ruling).** There is no process-level `unhandledRejection` handler. The builder raised this too. Any future missed await would bring the process down again. Fix: the owner rules on a one-line handler in `index.ts` that logs and keeps serving.

---

## Commit fd11294: the re-post lost update

### What I checked
- **Readers of the field.** In `src` and `scripts`, the only production reader is `supplierUtilityRepostDue` (`supplier-utility-version.ts:34-35`, `< 1`). A negative value reads as "due", which is correct. The field is not in any API response: `getBooksSettingsView` returns only whether it is due. The test seeds (`0` or `1`) are unaffected.
- **Callers.** The mark has one caller (`UtilityCompanyController.ts:519`) and the stamp has one (`supplier-utility-repost.service.ts:113`). The re-post has one caller, `beforeCatchUp` (`pm-books-adapter.ts:598`). That runs only from `startBackgroundCatchUp`, which allows one run per Company per process (`books-catch-up.service.ts:221`).
- **A refused stamp is safe to repeat.** `syncJournalEntry` returns UNCHANGED for identical lines (`books.service.ts:716-721`) and reverses and reposts only what differs. A second run therefore cannot post the Supplier payable twice. Race test 2 checks this: no new Journal Entries on the extra run.
- **Normal path.** The field goes from 0 to 1, on the same row, at the same point, with the same data. `update` became `updateMany`, and both set `updatedAt`. The golden-master scenario never changes a Utility Provider, so I expect no delta.
- **Is the race test honest?** Yes. The wrapper on `run` changes the rate after the Invoice's transaction commits and before the stamp. That is the real window, between the read at `:43` and the stamp at `:113`. On the old code the stamp writes 1, and the test fails at `toBeLessThan(1)`.
- **Architecture pin** (`brief17-p21-slice7.test.ts:189`). Only the signature changed. The one-writer test is untouched.
- **Builder's correction of the earlier review.** The builder is right. A compare-and-set alone does not close the race, because the mark used to write the same 0 that the re-post had read. The decrement is needed.

### Findings
**R4. Medium.** `supplier-utility-version.ts:57-62`, called at `supplier-utility-repost.service.ts:113`. **The stamp is not an atomic compare-and-set under Prisma's MongoDB connector.** As far as I know the prisma-engines MongoDB connector, `updateMany` first reads the `_id`s that match the filter. It then updates `{_id: {$in: ids}}` without applying the version condition again. The decrement is still atomic, because it is a single `$inc`, but the stamp's check and its write are two round trips. The chart-rename guard that the builder copied (`books.service.ts:239`) has the same gap.
- **Scenario:** the stamp's id read sees version 0. The user's mark then lands (`$inc`, giving -1). The stamp's `$set` then writes 1. The mark is lost, exactly as before, only in a window of milliseconds instead of minutes.
- **Smallest fix:** run the stamp in the re-post's transaction runner: `await run((tx) => stampSupplierUtilityVersion(tx, settings.id, settings.utilitySupplierVersion))`. A mark that commits after the transaction's snapshot then raises a write conflict. `withCashAndBankTransaction` retries, and the retry reads -1 and refuses. Update the architecture pin to match. Add one `*.mongo.test.ts` case if the harness allows it, because FakePrisma is single-threaded and cannot show this gap.
- **Uncertainty:** this rests on my reading of the connector's behaviour and should be confirmed against the pinned Prisma 6 engine. The fix is right whichever way that turns out.

**R5. Low.** The race that remains when two processes overlap (the ABA case). The builder's analysis is right, and there is a second shape of it. Re-post A reads 0. A mark takes the value to -1. Re-post B on another process reads -1 and stamps 1. A second mark takes it to 0. A then stamps, its condition 0 matches, and it writes 1, even though A walked Invoices before the second change. Both shapes need overlapping runs on two processes plus marks at the right moments. `vercel.json` is in the repo, so multiple instances may be the normal deployment, which makes this somewhat more likely. Leaving it is acceptable only if it is recorded in known-bugs with an owner. The proper fix is the builder's separate counter field plus a backfill script.

**R6. Low.** `supplier-utility-repost.service.ts:114-118`. When the stamp is refused because another run stamped first, the log still says "a Supplier or buying rate changed". Fix: add "or another run stamped first" to the message.

**R7. Low.** `supplier-utility-version.ts:44`. FakePrisma's `decrement` treats null as 0 (`fake-prisma.ts:223`). MongoDB's `$inc` on an explicit `null` fails, so the mark would throw after the Provider change was saved. Every row created through Prisma holds an integer (`ensureBooksSettings`, schema `@default(0)`), so only a hand-inserted row could hit this. Fix: none, unless a count of rows where the field is not a number finds some.

**Older, not counted.** The Provider save and the stale mark are separate writes (`UtilityCompanyController.ts:486/519`). The builder recorded this.

---

## Compile risks seen by reading
None found. Test files are excluded from `tsc` (`tsconfig.json`), and `noImplicitAny` is false. `settings.utilitySupplierVersion` is a non-nullable `number` (`Int @default(0)`), so the new call type-checks. `updateMany` returns `{ count }`. The `ctx.db.direct` and `asGlobalClient` accessors are typed `Prisma.TransactionClient`. The self-referential `res` stubs follow a pattern already used in `waafi-overpayment.q45.test.ts:71`.
