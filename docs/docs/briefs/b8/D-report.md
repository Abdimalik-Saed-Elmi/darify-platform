# Brief 8, section D: collections and arrears

**Branch:** `spike/b8-d-levy-collections` (sukaan-api), from `spike/three-lines-base` @ `9043585`. **Tip:** `c0daf7d` (pushed): `bffeb52` is the build; `c0daf7d` holds the ledger-review fixes.
**Worktree:** `C:\dev\sukaan-wt\b8-d`. **Mongod:** 127.0.0.1:27143, dbpath `C:\dev\sukaan-wt\.mongo-b8-d` (stopped at the end).
**Contract:** BRIEF-8-contracts.md §1–§4 and Amendment 1 (A1–A9). Amendment 1 arrived mid-build, and it forced some rework, listed under "Redone because of Amendment 1".

## Done when

| Brief 8 D "done when" | Status | Proof |
|---|---|---|
| A levy can be **part-paid** | **Done** | Applied oldest due first across three periods, with each step stored as a numbered `LevyAllocation`. Tests: FakePrisma `levy-payments.service.test.ts` and a real mongod `levy-payments.mongo.test.ts`. |
| A levy can be **over-paid** | **Done, with M1 unchanged.** A manual overpayment is **refused**, as a manual rent overpayment is. An overpayment whose money is already taken goes through the gateway *interface* (`recordGatewayLevyPayment`): it is recorded, the excess is Cr Owner Credit (a liability), and it writes the same `WAAFI_OVERPAYMENT` row a rent gateway overpayment writes. | Tests 4 and 5 below. **Round 6 candidate 2:** should a cash overpayment be accepted as credit? |
| A levy can be **corrected** | **Done** | A correction is a cancel by Reversal (cash + journal), which keeps the payment and its allocations, plus an optional replacement in the same transaction. Nothing is deleted. Unit and mongod tests. |
| **Same receipt, posting and alarm behaviour as a rent payment** | **Done** | Receipt numbers come from C's lifted counter (`nextDocumentNumber`, kind `ASSOC_RECEIPT`, a stub per §3). Cash goes through `postCashAndBank`, the journal through `postJournalEntry` / `reverseJournalEntry`, and alarms through `raisePostingFailure`. The behaviour is the same as rent: a manual payment is atomic (a failure refuses it whole and writes no row, as rent does), and a gateway path writes `WAAFI_APPROVED_NOT_RECORDED` / `WAAFI_OVERPAYMENT`. |
| **C5 and M1 overpay rules apply unchanged** | **Done** | Both are lifted to `src/utils/payment-application.ts`, and PM now calls the lifted code. M1 is `isOverpaymentRefused` (refused unless the money is already taken). C5 is `overAppliedNoExemption`: every levy write re-checks, inside its transaction, that no levy is paid more than it charged, with nothing exempt. |
| **The order of application decided, recorded, and visible on the owner's statement** | **Done.** OLDEST DUE FIRST (ties: earlier period, then levy id). It is stored on each payment as `applicationOrder`, and each `LevyAllocation` carries `sequence` 1, 2, 3… so E's statement can print it. | `APPLICATION_ORDER`, `orderOldestFirst`. **Round 6 candidate 1.** |
| **The arrears chase** | **Done** | `levyArrears` ages each owner's open levies through the **books** buckets (A5). `sendLevyArrearsReminders` sends through the platform `sendSmsLogged` and the `renderEmailTemplate` placeholder mechanism, behind the assoc switch (off by default). The tests use the `vi.mock` seam on `sms-outbound.service`, so nothing is sent. |
| **API** | **Done** | `GET/POST /api/v1/admin/associations/:associationId/levy-payments`, `POST …/levy-payments/:levyPaymentId/correct`, `GET …/arrears?asOf=`, `POST …/arrears/send-reminders`. They sit under the admin router (authenticate, writable company, ADMIN). The paths are mounted beside B's `/associations`. |
| **Ledger agent reviews every money path** | **Pending (reviewer).** Every posting is listed below. | |

## Every posting (for the ledger review)

All amounts are integer minor units in D's models. They become 2-decimal amounts at the books boundary (`/100`), and `postJournalEntry` validates them in cents. The accounts come from E's `ensureAssociationAccounts` (stub). "Cash & Bank" means the association's own money Account (`Association.moneyAccountId`), through its `cashAndBankAccountId` Ledger Account.

| # | Event | Cash & Bank (`postCashAndBank`) | Journal (`sourceType LEVY_PAYMENT`, `sourceId = LevyPayment.id`) | Alarm row |
|---|---|---|---|---|
| P1 | Levy payment, part or exact (manual: cash, bank or mobile money) | CREDIT `amount` to the association's Account, `referenceType LEVY_PAYMENT` | **Dr Cash & Bank `amount` / Cr Levies Receivable `amount`** | none |
| P2 | Levy payment whose money was already taken, above what the levies owed (gateway interface only) | CREDIT `amount`, `LEVY_PAYMENT` | **Dr Cash & Bank `amount` / Cr Levies Receivable `applied` / Cr Owner Credit `excess`** (LIABILITY; `amount = applied + excess`) | `WAAFI_OVERPAYMENT`, errorName `OVERPAYMENT`, sourceType `LEVY_GATEWAY_PAYMENT` (D-3; was `WAAFI_PAY_TRANSACTION`), sourceId = gateway reference, written after commit (as Q4-5) |
| P3 | Cancel (a correction without a replacement) | DEBIT `amount` from the same Account, `referenceType LEVY_PAYMENT_CANCEL` (`planPaymentReversalEntries`) | **Reversal** of P1/P2 (`reverseJournalEntry`): Dr Levies Receivable / Dr Owner Credit / Cr Cash & Bank. It is dated now, never before the original, and the original is kept and marked reversed | none |
| P4 | Correction with replacement | P3 then P1/P2, in **one** transaction | P3's Reversal, then a new P1/P2 entry for the replacement payment (`replacesLevyPaymentId` set) | as P1/P2 |
| F1 | Manual payment whose posting fails (e.g. inactive account) | nothing (rolled back) | nothing | **none**, the same as a rent manual payment: the request fails whole, so nothing is swallowed |
| F2 | Gateway-interface payment whose posting fails | nothing (rolled back) | nothing | `WAAFI_APPROVED_NOT_RECORDED`, errorName `FINALIZE_FAILED`, sourceType `LEVY_GATEWAY_PAYMENT`, sourceId = gateway reference; its message says nothing retries a levy (D-3) |

**Refused before any write** (no receipt number is used, nothing is posted):
- a manual payment above what the owner's open levies owe (M1);
- naming a levy that is already fully paid;
- any account other than the association's own;
- a date before the Books Start Date (`assertBooksOpenFor`);
- cancelling with no reason;
- cancelling twice (a conditional `updateMany` on `status: PAID`);
- cancelling a gateway payment (409 `GATEWAY_PAYMENT_USE_REFUND`, as PM).

**Before the Books Start Date is set:** the journal is SKIPPED and the cash still moves. That is PM's existing behaviour, unchanged.

**Every posting balances.** `assertBalanced` checks every journal entry and the whole ledger after every test. The mongod test checks the ledger after a real part payment, its correction, and a concurrent pair.

**What C posts, and is not D's:** a levy is Dr Levies Receivable / Cr Fund. D's tests post that themselves in setup, as C's run would, so the receivable clears to exactly 0 after an exact payment.

**Concurrency.** Two payments for the same owner both write the association's money `Account.balance` and the receipt counter, so MongoDB aborts one with a write conflict. `withCashAndBankTransaction` re-runs it, and the re-run sees the first payment's allocations. The in-transaction C5 check is the backstop. Proved on FakePrisma and on the real mongod: two concurrent payments for the last 100.00 leave exactly one accepted, and the other is refused with "exceeds what the levies still owe (0.00)".

**A7 caveat (bookRef).** The journal input carries `bookRef` from `ensureAssociationAccounts`. The base `postJournalEntry` ignores it, so **in this branch alone the levy entries land in the Company's Book**. Once E's books change is integrated they land in the association's Book. Two consequences at integration:
- D's tests read `getLedgerTotals(companyId)`, and must then read the association's book;
- the cash Ledger Account (`cashAndBankAccountId`) must resolve in the association's Book. That is E's resolution, not D's.

## Reuse table (R5)

| Kind | File | Lines | What |
|---|---|---|---|
| **reused unchanged** | `src/services/financial/cash-and-bank-posting.service.ts` (books) | 226 | `postCashAndBank`, `withCashAndBankTransaction` (retry on write conflict) |
| reused unchanged | `src/services/books/books.service.ts` | 639 | `postJournalEntry`, `reverseJournalEntry`, `assertBooksOpenFor`, `getLedgerTotals` |
| reused unchanged | `src/services/books/posting-failure.service.ts` | 111 | `raisePostingFailure`, `WAAFI_OVERPAYMENT`, `WAAFI_APPROVED_NOT_RECORDED` |
| reused unchanged | `src/services/books/posting-plans.ts` | 294 | `JournalLineInput` (the plan shape) |
| reused unchanged | `src/services/books/journal-rules.ts` | 173 | `JournalRuleError` |
| reused unchanged | `src/services/sms/sms-outbound.service.ts` (platform) | 225 | `sendSmsLogged`: the only sender |
| reused unchanged | `src/services/integration/email-template.service.ts` (platform) | 625 | `renderEmailTemplate`: the placeholder mechanism PM's reminder SMS uses |
| reused unchanged | `src/services/messaging/sms-actor.ts` | 24 | `resolveSmsActorUserId` |
| reused unchanged | `src/utils/money.ts`, `src/utils/company-context.ts`, `src/lib/prisma.ts`, `src/utils/logger.ts` | 33 + 10 + … | `formatMoney`, `getCompanyIdOrRespond`, machinery (A4) |
| reused unchanged | `src/test-support/fake-prisma.ts` | 735 | test client with write conflicts |
| reused unchanged | core `Person` (model) | n/a | owners and phones; no owner table |
| **extended** | `src/services/financial/cash-and-bank-rules.ts` (books) | +4 | two `CASH_AND_BANK_REFERENCE` values: `LEVY_PAYMENT`, `LEVY_PAYMENT_CANCEL`. `planPaymentEntries` / `planPaymentReversalEntries` are reused unchanged |
| extended | `src/services/books/books-subledgers.service.ts` (books) | +18 −2 | the Tenant Receivable ageing is now exported as `daysLate` + `receivableAgeBucket` (same expressions), and `tenantReceivableByTenant` calls them. This is reuse from books per A5, not a lift |
| **lifted (from → to)** | `src/services/financial/charges.ts` (`fillInOrder`, the overpay check in `resolveAllocation`, `overpaidCharges`) → `src/utils/payment-application.ts` (platform) | charges.ts +17 −10; new file 135 | `applyInOrder` (the application order), `isOverpaymentRefused` (M1), `overApplied` / `overAppliedNoExemption` (C5). PM passes its own `round2` and `TOLERANCE`, so its arithmetic is the same expressions as before |
| lifted | `src/services/financial/payment-split.service.ts` (the split suggestion loop) → the same `applyInOrder` | +6 −6 | PM's split report now calls the lifted order |
| **new (assoc domain)** | `src/areas/assoc/levy-payments.service.ts` | 460 | record, cancel, correct, list, the gateway interface |
| new | `src/areas/assoc/levy-arrears.service.ts` | 177 | arrears read + reminder |
| new | `src/areas/assoc/levy-posting-plans.ts` | 49 | the levy payment posting plan |
| new | `src/areas/assoc/levy-payment.controller.ts` | 145 | HTTP |
| **reused from another section, verbatim** | `src/middlewares/module-switch.ts` (F, platform; byte-identical to `origin/spike/b8-f-sales-listing` `bb120a0`, so integration merges cleanly) | 36 | `requireModule("assoc")` on every levy route, `isModuleEnabled("assoc", …)` in the reminder |
| new | `src/routes/admin/assoc/LevyPayment.Routes.ts` + 4 lines in `src/routes/admin/index.ts` | 19 + 4 | composition root |
| new | `prisma/schema.prisma` section D block (`LevyPayment`, `LevyAllocation`, `LevyPaymentStatus`) | ~60 | |
| **reused from another section, verbatim** | `src/services/books/document-numbering.ts` (C's lift, byte-identical to `origin/spike/b8-c-levy-run` `9816dc8`) | 120 | `nextDocumentNumber` with `format` / `isTaken` |
| **stubs (dropped at integration)** | `src/services/books/association-accounts.ts` (E), schema `Association` (B), `Levy` (C) | 47 + ~50 | written against the contract interfaces |
| register / map | `area-register.ts` +7, `code-area-map.ts` +3 | 10 | marked blocks (A9) |
| tests (new) | `levy-payments.service.test.ts` 370, `levy-payments.mongo.test.ts` 138, `payment-application.test.ts` 90 | 598 | |

**Totals:**
- **Reused unchanged:** 13 files, about 3,100 lines.
- **Extended:** 2 files, +22 / −2.
- **Lifted:** 2 PM files into 1 new platform file (135 lines; PM's files +23 / −16).
- **New domain code:** about 850 lines in assoc (service 460, arrears 177, plan 49, controller 145, plus routes 25) and about 60 schema lines.
- **Taken verbatim from another section:** 2 files (C's numbering, F's switch).
- **Stubs:** 47 lines (code), plus about 50 schema lines.
- **Tests:** 598 lines.

The largest new item, the 460-line service, is mostly the application rules, the correction and the gateway interface. The posting, cash, numbering and alarm mechanics are all calls into PM and books code.

## Golden master and architecture test

- **The golden master is identical to the base.**
  - Procedure: `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts golden-master:run --from-seed golden-master-out/t2-seed` on my mongod (27143, db `gm_b8d`), compared with the orchestrator's `three-base\golden-master-out\base-steps`.
  - `d-cand1`: 31/31 identical. It was the tree before the last switch, route-path and relative-import edits.
  - `d-cand3`: 31/31 identical, after the relative-import and route edits.
  - `d-cand4`: **31/31 identical**, at the exact committed tree `bffeb52`, holding a GM slot.
  - The evidence is in `C:\dev\sukaan-wt\b8-d\golden-master-out\d-cand*.compare.txt` (not committed).
- **The architecture test: 55/55** (`npx vitest run src/architecture`). It reports 5 assoc files mapped, through the automatic `src/areas/assoc/**` rule.
- **`tsc --noEmit`:** clean (exit 0).
- **The full suite:** 94 files / 1035 tests passed (with `TIER2_INDEX_TEST_URL`, so the mongod tests ran). Vitest exited 1 on one worker RPC timeout caused by machine load; no test failed. After the last edits (C's numbering file, F's switch) I re-ran the D tests, the architecture test and the survey's mongod test: 85/85, and `tsc` was clean.
  - **A real regression, caught and fixed before the commit.** The lift first imported `@/utils/payment-application` into `charges.ts`. But `scripts/gateway-overpayment-survey.ts` (release condition 4) loads `charges.ts` under plain ts-node, with no path aliases, so that import broke the survey's mongod test ("Cannot find module").
  - `charges.ts` now uses a relative import, with a comment saying why.
  - The golden master could not see this. Only `gateway-overpayment-survey.mongo.test.ts` with `TIER2_INDEX_TEST_URL` set catches it. **Other sections lifting out of `charges.ts` or other script-loaded files should run the mongod tests.**
- **PM's payment and split tests pass unchanged:** `payment-split.service.test.ts`, `payment-split.c5.test.ts`, `charges.test.ts`, `rent-postings.service.test.ts`, the waafi `*.test.ts` and the books tests. Not one test file was edited.

## Tests (new)

`src/utils/payment-application.test.ts` (10) covers the order, part / exact / over, the tie-breaks, integer guards, and M1 and C5 as pure functions.

`src/areas/assoc/levy-payments.service.test.ts` (15, FakePrisma):

| # | Case | What it proves |
|---|---|---|
| 1 | Part payment 250.50 across Jan / Feb / Mar | Allocations Jan 100 (seq 1), Feb 100 (seq 2), Mar 50.50 (seq 3). Receipt `LRC-<year>-00001`. Dr Cash 250.50 / Cr LR 250.50. Cash balance and AccountTransaction match. The list shows the sequence |
| 2 | Exact payment 300 | `EXACT`; the owner's receivable is 0 |
| 3 | A second payment continues where the first stopped | Receipts count up |
| 4 | Manual overpayment | Refused "Payment exceeds what the levies still owe (300.00)". No rows, no cash, no receipt number used |
| 5 | Gateway-interface overpayment 350 on 300 | Dr Cash 350 / Cr LR 300 / Cr Owner Credit 50 (LIABILITY). One `WAAFI_OVERPAYMENT` row. The same reference again returns the first payment, with no second row. Arrears show the credit |
| 6 | Posting failure | A manual payment is refused whole, with no row. The gateway interface writes `WAAFI_APPROVED_NOT_RECORDED` / `FINALIZE_FAILED`. Nothing is half-written |
| 7 | Payment against an already-paid levy | Refused. Once all levies are paid, a manual payment is refused (owed 0.00) |
| 8 | Wrong account | Refused |
| 9 | Concurrency | Two payments for the last 100: exactly one is accepted |
| 10 | Correction | Cancel by Reversal plus a replacement of 120. Both payments and all 4 allocations are kept. Cash goes 150 in, 150 out, 120 in. The original journal is reversed, the LR nets 120, and the ledger balances |
| 11 | Correction refusals | No reason; a second cancel; a gateway payment |
| 12 | Ageing at the books boundaries | Day 0 (the due date itself) is current; 1, 30 / 31, 60 / 61 move up a bucket; fractions are refused |
| 13 | Arrears per owner | Feb at 30 days is 1-30, Jan at 61 days is over 60 |
| 14 | Switch off | No SMS |
| 15 | Switch on | One SMS through the platform sender with the rendered template. The owner with no phone is reported `NO_PHONE` |

`src/areas/assoc/levy-payments.mongo.test.ts` (2, real mongod, skipped unless `TIER2_INDEX_TEST_URL` is set) covers a part payment then a correction with real transactions, and the real write-conflict concurrency case. **Both pass on 27143.** The transactions there take `timeout: 60s`, because the shared machine pushed some over Prisma's 5 s default under load.

## Redone because of Amendment 1

- **A5 ageing.**
  - I had lifted the Overdue report's 1-30 / 31-60 / 61-90 / 90+ buckets (`src/services/report/overdue.service.ts`) and the books receivable bucket into a new `src/utils/ageing.ts`, with PM calling it.
  - I **reverted all of it**: deleted `ageing.ts` and its test, and restored `overdue.service.ts` and `books-subledgers.service.ts`.
  - Instead I exported the books bucket from `books-subledgers.service.ts`. Levy arrears now use current / 1-30 / 31-60 / over 60, not the Overdue report's four.
- **A6.**
  - The receipt kind went from `LEVY_RECEIPT` to `ASSOC_RECEIPT`, and the period from `<year>` to `<associationId>:<year>`.
  - The unique index went from `[companyId, receiptNumber]` to `[associationId, receiptNumber]`, because numbers now repeat across associations.
  - The `nextDocumentNumber` stub now takes `format` and `isTaken` and returns the formatted number.
- **A7.** `bookRef` is threaded from `ensureAssociationAccounts` into the journal input (see the caveat above).
- **A9.** The register and code-map lines are in marked `----- brief 8 section D -----` blocks.
- **A5 gateway.** It was already manual-only plus an interface. No rework.

## RUN-DECISIONS

- **Gateway:** manual (cash, bank, mobile money) levy payments tonight. The gateway is the interface `recordGatewayLevyPayment(input & { gatewayReference })`, which nothing calls. **The gap:** `WaafiPayTransaction` requires a pm Invoice and Tenant, so a WaafiPay levy flow needs a module-neutral transaction link first (A5).
- **Tolerance:** levy money is integer minor units, so the M1 refusal and the C5 check compare exactly (`LEVY_TOLERANCE_MINOR = 0`). PM's 0.02 absorbs Float noise, and integer minor units have none.
- **Excess:** the excess is stored on `LevyPayment.overpaymentMinor`, not as an allocation row. `LevyAllocation.levyId` stays required, as in the contract.
- **No typed receipt numbers** for levy payments: the counter only.
- **One account:** a levy payment lands only in the association's own money Account (`Association.moneyAccountId`, else E's `bankAccountId`), and any other account is refused. This keeps E's three-way reconciliation whole.
- **Cancelling a gateway levy payment is refused**, as PM refuses it (refund instead).
- **A cancelled payment's allocations are kept** and stop counting. Later payments are not re-applied (see round 6 candidate 4).
- **Naming levies:** a request that names levies is refused if any named levy is fully paid. This is PM's "Cannot record payment on … fully paid invoice".
- **The gateway overpayment alarm reuses `WAAFI_OVERPAYMENT`**, with the same row shape. Its message says the excess is held as Owner Credit, not "on rent".
- **The reminder** is a manual trigger only (`POST …/arrears/send-reminders`): no cron, no dedupe, SMS only. Its template is a constant in the platform placeholder syntax, as PM's reminder SMS is.
- **The assoc switch** is F's, taken verbatim: `requireModule("assoc")` on every levy route (403 `MODULE_DISABLED`), and `isModuleEnabled("assoc", …)` in the reminder. `ENABLED_MODULES` unset means off. The levy router is mounted at `/associations/:associationId` with the gate on it, so with assoc off it also answers 403 for B's `/associations/:id/...` paths that reach it. B gates the same module, so the behaviour is the same.
- **Paths:** the routes are mounted at `/admin/associations/:associationId/...`, beside B's.
- **Journal source:** `LEVY_PAYMENT` is defined in assoc (`LEVY_JOURNAL_SOURCE`), not added to books' `JOURNAL_SOURCE`, because `JournalSourceType` accepts any string.

## Round 6 candidates

1. **The order of application (money, user-visible).**
   - *Question:* in what order does a part payment settle an owner's levies?
   - *Options:* (a) oldest due first; (b) the owner or staff choose the levies; (c) newest first; (d) pro rata.
   - *Default followed:* (a), with ties broken on the earlier period, then the levy id. (b) is also supported (`levyIds`), still oldest first among those named. The order is stored per payment (`applicationOrder`) and per step (`sequence`).
   - *If wrong:* change `orderOldestFirst`. Past payments keep their stored allocations; nothing is re-read.
2. **Manual overpayment (money, user-visible).**
   - *Question:* an owner brings more cash than is owed (a prepayment). Refuse it, or accept the excess as Owner Credit?
   - *Default followed:* refuse, which is M1 unchanged.
   - *If wrong:* pass `moneyAlreadyTaken: true` for staff-confirmed prepayments. The posting (Cr Owner Credit) and the arrears display already exist.
3. **Owner Credit is held, not applied (money).**
   - *Question:* should credit settle the next levy automatically when C's run issues it?
   - *Default followed:* held as a liability and shown on the arrears read. Applying it needs an explicit "apply credit" posting: Dr Owner Credit / Cr Levies Receivable.
4. **A cancelled earlier payment reopens an older levy while a later payment stays on a newer one (user-visible).**
   - *Default followed:* no re-application. This is how PM treats a cancelled rent payment.
   - *If wrong:* re-apply the owner's later payments oldest first after a cancel, as reversals and new allocations.
5. **Per-association receipt numbering (A6, already the orchestrator's).** `LRC-<year>-N` repeats across associations of one Company. A printed receipt should therefore name its association.

## What in the brief is wrong, and why

- **"The arrears ageing".** There are **two**, and neither was at the place the brief implied:
  - the Overdue report (`src/services/report/overdue.service.ts`, unmapped: 1-30 / 31-60 / 61-90 / 90+);
  - the books Tenant Receivable (`books-subledgers.service.ts`: current / 1-30 / 31-60 / 60+).
  
  A5 settled it on books.
- **"The SMS sender and its templates".** The sender is platform. **PM's SMS "templates" are hard-coded strings inside pm services** (`invoice-reminder.service.ts` `defaultTemplates`), and there is no stored SMS template model. What is reusable is the placeholder renderer (`renderEmailTemplate`, platform), so the levy template is a constant in that syntax.
- **"Per-company module switches"** do not exist in the base. F is adding the smallest one (`ENABLED_MODULES`), and D reads the same setting.
- **"A posting failure writes the same PostingFailure alarm rows" as a rent payment.**
  - A **manual** rent payment writes **no** row on a posting failure. It posts in the payment's own transaction, so the request fails whole and nothing is swallowed.
  - Rows exist only where a failure is swallowed (invoice sync, catch-up, reconcile) or where money is already taken (the gateway).
  
  So "the same" means: no row for a manual levy payment, and the gateway rows for the gateway interface. That is what D does.
- **"The split service with C5's no-exemption rule".** A levy has nothing to split between charge types. C5's substance carries over as the in-transaction "no levy paid more than it charged, nothing exempt" check. It never needs M1's rent exemption, because a levy payment's excess goes to Owner Credit, not onto a levy.
- **A lifting hazard the contract does not mention:** some PM files load under plain ts-node in release scripts. Adding a `@/` import to them breaks those scripts, and only the mongod tests catch it (see above).

## Reopened after ledger review (LEDGER-REVIEW-D.md)

The lift (question 1) and the order of application (question 3) were ACCEPTED. The fixes below are in a new commit, `c0daf7d`, on the same branch, pushed.

**D-1 (money): fixed.**
- *The defect:* with no home money Account, a levy was accepted into any Account named in the request, the Company's own bank included.
- *Now:* `recordLevyPayment` refuses when the association has no money Account ("This association has no Cash & Bank Account to receive levies"). It always compares the request's account to the home one.
- *New test:* `ledger review D-1`. With `moneyAccountId: null`, a payment naming the Company's bank is refused, and so is a payment naming no account. The Company's bank balance stays 0, and no cash row, payment or allocation is written.

**D-2 (integration): fixed against E's real interface (E @ `b05c6b1`).**
- **The call.** D now calls E's `associationAccounts(db, { companyId, associationId })` from `src/areas/assoc/association-books.ts`. The file is **byte-identical to E's** (blob `4fec3e7`). It reads the Association and passes `moneyAccountId` and `associationName` to books' `ensureAssociationAccounts`.
- **The home account.** It is now `accounts.moneyAccountId`, and `?? accounts.bankAccountId` is gone, because E's `bankAccountId` is a Ledger Account id.
- **The Dr line.** It posts to `ledgerAccountId: accounts.bankAccountId`, the bank's Ledger Account, which E moves into the association's Book. Before, it was `cashAndBankAccountId: accountId`, which resolved to the Company's mirror and would have been refused as mixing two Books.
- **`bookRef`.** D no longer passes it on the journal input. E stamps the Book from the lines' accounts.
- **The stub of E** (`src/services/books/association-accounts.ts`) now has **E's exact exports, input and return shape**. It is **not byte-identical, and cannot be on this branch.** E's file writes `bookRef` on `LedgerAccount` and `Account`, and `createLedgerAccount` takes a `bookRef` seed. Both are E's schema and `books.service.ts` changes, which this branch does not have.

  So on this branch alone, the stub keeps the accounts in the Company's Book, and it resolves `bankAccountId` through the base `ensureCashAndBankLedgerAccount`. **Integration takes E's file**, and with it the Book move. The review's I-1 to I-6 checks stand, and so does "never ship D without E".

**D-3 (before the gateway is wired): partly fixed.**
- **Distinguishable rows:** levy alarm rows now carry `sourceType LEVY_GATEWAY_PAYMENT` (sourceId = the gateway reference), so they are told apart from rent rows by a field.
- **No false retry promise:** the `FINALIZE_FAILED` message no longer says "do not record it by hand". It says nothing retries a levy payment: reconcile it with the provider and record it by hand once the cause is fixed.
- **Cosmetic:** a replayed reference no longer claims `fit: "EXACT"`.
- **Not done:** the partial unique index on `assoc_levy_payments {companyId, gatewayReference}` through `indexes-up.ts`. It belongs with wiring the gateway, which is not done.

**Gates on the fix commit:**
- golden master **31/31 identical** to `base-steps` (run in GM slot 2, at `c0daf7d`'s tree);
- architecture test 55/55;
- `tsc --noEmit` clean;
- tests: 46 files / 507 tests passed (`src/areas/assoc`, `src/services/financial`, `src/services/books`, `payment-application`, `src/architecture`, with the mongod tests on).

## Orchestrator rules applied mid-run

- **Prisma on MongoDB, nulls:**
  - Every optional field a query might test is written explicitly on create: `paymentMethodId`, `gatewayReference`, `notes`, `recordedById` and `replacesLevyPaymentId` are written as `null`; `status` and `overpaymentMinor` always as values.
  - No D query matches on `null`. The open-levy, allocation and correction reads key on `status: "PAID"`, ids and `gt: 0`, all of them always written.
  - `cancelledAt`, `cancelReason` and `cancelledById` are only ever written, never queried.
- **GM slots:** used for the last run. `git stash` was never used.

## Not done, or unproven

- **Gateway levy payments:** the interface only, not wired.
- **No HTTP-level test** of the controller: the services are tested directly. **No audit-log rows** for levy payments either; PM's PaymentController writes them, and this is a gap to close.
- **The owner's statement (E)** has to read `LevyAllocation.sequence` and `LevyPayment.overpaymentMinor`. No PDF change was made here.
- **The stubs** (`Association`, `Levy`, `nextDocumentNumber`, `ensureAssociationAccounts`) must be dropped for B's, C's and E's versions at integration. Then re-run D's tests, with the ledger reads scoped to the association's `bookRef`.
- **`Levy` has no cancelled or deleted state in the contract**, so every Levy row counts as owed. If C adds one, `ownerLevyBalances` must filter on it.
