# Section E: owner statements and the fund ledger (report)

**Section:** E, Brief 8 (association owner statements, the fund, the three-way reconciliation).
**Contract:** `BRIEF-8-contracts.md` §1 to §4, with Amendment 1 (§5) and the orchestrator's binding notes of 06:50 and later.

## Branches and tips

| Repo | Branch | Base | Tip |
|---|---|---|---|
| sukaan-api | `spike/b8-e-assoc-statements-fund` (worktree `C:\dev\sukaan-wt\b8-e`) | `spike/three-lines-base` @ `9043585` | `b05c6b1` (pushed) |
| sukaan-web | `spike/b8-e-assoc-statement-pdf` (worktree `C:\dev\sukaan-wt\b8-e-web`) | `origin/main` @ `09a6374` | `d7ff2dd` (pushed) |

**Which web branch I based on, and why: `origin/main`.** The three sukaan-web spike branches (`spike/tier2-rc4-refused-not-paid`, `spike/tier2-m9-no-hard-delete` and `fix/s2-proxy-image`) are each one or two commits off `main`, and none of them touches `components/pdf-html/**`, `lib/money.ts` or anything owner-related. I checked with `git diff --name-only`: 0 files in each. So `main` gives the smallest diff, and the branch merges onto any of them without conflict.

API commits:
- `91249f7`: lift statement line assembly to `src/utils/statement-lines.ts` (PM's owner ledger and tenant statement call it).
- `b05c6b1`: the association Book (`bookRef`), the fund accounts, the owner statement, and the three-way reconciliation with its alarm.

## Against the brief's "done when"

| Done when | State |
|---|---|
| Statements render as PDFs through the existing templates | **Done (web).** `AssocOwnerStatementPdfTemplate` is the utility statement's document: the same page and table styling, and the same shared header and footer. It goes through the same `generatePdfFromElement` path and uses the company's `CompanyPdfSettings` branding. I extracted the header into `shared/PdfStatementHeader.tsx`, so it is reused, not copied. The utility statement's markup is identical in 6 of 6 fixture variants (proof below). There is a report page with a Download PDF button. The PDF was rendered to static HTML and checked for figures; I did not click it in a browser. |
| The three-way reconciliation runs per association per period and alarms on any mismatch | **Done.** `runAssocReconciliation`, `runAssocReconciliationsForPeriod`, `POST/GET /admin/associations/:id/reconciliations`. Every run writes an `AssocReconciliation` row. A mismatch raises the existing M4 alarm: a `[BOOKS_POSTING_FAILED]` log line plus a durable `PostingFailure` row, with operation `ASSOC_RECONCILIATION_MISMATCH`. |
| A deliberately injected one-cent error is caught | **Done**, three ways, on a real mongod: a levy document, a bank journal line, and an allocation, each off by one cent. Each one is caught, recorded and alarmed, and each matches again once undone. |
| (task) Lift statement assembly; PM's statement calls it; golden master byte-identical | **Done.** `src/utils/statement-lines.ts`. PM's owner statement (`owner-ledger.service.ts` running balances) and tenant statement both call it. Golden master: see below. |
| (task) `ensureAssociationAccounts`, one fund per association | **Done**, in the association's own Book (A7). |
| (task) Owner statement per owner per period: levies, payments with D's allocation order visible, arrears, credit, via the API | **Done.** `GET /admin/associations/:associationId/owners/:personId/statement?from&to`. |

## What I found in the code (the brief's premise, corrected)

1. **PM has no owner-statement document with a PDF.** "The owner statement" in PM is the Owner Ledger, `GET /admin/owners/:ownerId/ledger`. The golden-master scenario names it "the owner statement as delivered today; it has no period filter". Its running balance is computed at write time (`postOwnerLedgerEntry`) and recomputed by `recalculateOwnerRunningBalances`. Its only rendering is the web `OwnerLedgerTab`, which has no PDF.
   - The statement-shaped assembly is in two PM places: `recalculateOwnerRunningBalances` (pm), and `src/services/report/tenant-statement.service.ts`, which has the opening balance, sorted lines, running balance, totals and closing balance. That file is unmapped (A5).
   - I lifted from both. Both now call `src/utils/statement-lines.ts`.
   - Books has a third running-balance function (`journal-rules.ts` `runningBalances`, in cents). I left it alone: it is books, and assoc may already read it.
2. **The only statement-shaped PDF in sukaan-web is `UnitUtilityStatementPdfTemplate`.** The PM owner documents are an invoice and a receipt (`OwnerInvoicePdfTemplate`, `OwnerReceiptPdfTemplate`). So the association owner statement extends the statement template family, and this is the only honest reading of "the existing templates".
3. **books cannot read `Association`.** books reads only core and platform, so `ensureAssociationAccounts(db, { companyId, associationId })` cannot resolve `Association.moneyAccountId` by itself as §3 implied.
   - It takes `moneyAccountId` and `associationName` as optional inputs.
   - The assoc-side caller `associationAccounts(db, { companyId, associationId })` (`src/areas/assoc/association-books.ts`) reads the Association and passes them in.
   - **C and D should call `associationAccounts`**, or pass `moneyAccountId` themselves.
4. **`src/services/report/**` is unmapped, not pm** (as A5 says). I edited two report files only to route them through the lift and the Book filter, which are PM-side changes. No assoc code imports them.
5. **ADR-041(h) says "No `assoc` code merges until [P2-1] is done."** This branch is a spike, so I mention it only so that it isn't forgotten at integration.

## The reconciliation, precisely (this is money)

It runs per association and per period, as at `periodEnd` inclusive (`POST` takes whole UTC days `YYYY-MM-DD`). All arithmetic is in integer minor units: each journal line is converted with books' `toCents` and summed one line at a time, never with a float `_sum`. The sides are read inside one transaction, which gives a consistent snapshot.

| Side | Record | Computed from |
|---|---|---|
| **bank** | books, the association's Book | Σ over JournalLines with `bookRef = assoc:<id>`, `date ≤ periodEnd`, on the association bank Ledger Account (the Cash & Bank mirror of `Association.moneyAccountId`, moved into the association's Book): `toCents(debit) − toCents(credit)` |
| **fund** | books, the association's Book | the same lines on the FUND Ledger Account: `credit − debit` |
| **owners** | source documents only (never the books) | `arrears − ownerCredit`. **arrears** = Σ Levy.amountMinor (levy counts from `periodStart ≤ periodEnd`) − Σ LevyAllocation.amountMinor that count. **ownerCredit** = Σ LevyPayment.amountMinor (`paidAt ≤ periodEnd`) − Σ the allocations of those payments that count. An allocation counts once both its payment and its levy count, i.e. from max(paidAt, levy.periodStart). |
| books receivable | books | LEVIES_RECEIVABLE lines, `debit − credit` |
| books owner credit | books | OWNER_CREDIT lines, `credit − debit` |
| book net | books | Σ(debit − credit) over every line of the association's Book |

**The checks** (`src/areas/assoc/reconciliation-rules.ts`). Any difference of 1 minor unit makes the result MISMATCH:

1. **THREE_WAY:** `bank = fund − owners` (equivalently `bank = fund − arrears + ownerCredit`). This is the accrual reading of ADR-045's "bank balance = sum of fund balances = sum of owner balances and liabilities". Every unit of money in the bank is either fund money already collected or an owner's credit held as a liability.
2. **RECEIVABLE:** books LEVIES_RECEIVABLE = the documents' arrears.
3. **OWNER_CREDIT:** books OWNER_CREDIT = the documents' unapplied payments.
4. **BOOK_BALANCE:** the association's Book balances on its own.
5. **NOT_INTEGER:** any side that is not a safe integer is refused, never rounded.

**What each check catches**, as shown by the tests:
- A levy document one cent high fails THREE_WAY and RECEIVABLE.
- A bank journal line one cent high fails THREE_WAY and BOOK_BALANCE.
- An allocation one cent short fails RECEIVABLE and OWNER_CREDIT. THREE_WAY still holds, because arrears and credit move by the same cent.
- So no single one-cent error passes all of them.

**The row.** `AssocReconciliation` stores companyId, associationId, periodStart, periodEnd, bankMinor, fundMinor, ownersMinor, arrearsMinor, ownerCreditMinor, booksReceivableMinor, booksOwnerCreditMinor, bookRef, bookNetMinor, differenceMinor (= bank − (fund − owners)), status (MATCHED or MISMATCH), mismatches[] and createdAt. A row is written on every run and is never edited, so a mismatch and its correction are both kept.

**The alarm.** On a mismatch, `raisePostingFailure` runs with operation `ASSOC_RECONCILIATION_MISMATCH`, sourceType `ASSOC_RECONCILIATION` and sourceId = the row. It writes the tagged error log and the PostingFailure row. It never throws, and it is never only a log line.

**Not built** (ADR-045 says "a difference blocks the period close"): there is no period close in the code to block. The reconciliation is on demand, by API or by `runAssocReconciliationsForPeriod`. No cron job yet.

## The fund and the association's Book (A7)

- **`bookRef String?` on four books models:** `Account`, `LedgerAccount`, `JournalEntry`, `JournalLine`.
  - Company rows never carry it.
  - Association rows carry `assoc:<associationId>`.
  - It is hidden from every frozen response through `FROZEN_RESPONSE_OMIT`.
- **`COMPANY_BOOK` = `OR: [{ bookRef: null }, { bookRef: { isSet: false } }]`** (binding note 3). It is used at the Company-level chokepoints:
  - `getLedgerTotals`, the source of the TB, Balance Sheet, P&L and health check;
  - chart seeding (`ensureChartOfAccounts`, both its Ledger Account and Cash & Bank queries);
  - `getChartOfAccounts`, and through it the Manual Journal account picker;
  - `createLedgerAccount`'s name and code clash check;
  - Manual Journal posting, which **cannot write to an association's Book** (ADR-045 control 1);
  - the Books-settings entry counts;
  - `loadStatementAccounts`;
  - the health check's Cash & Bank list;
  - the catch-up and Opening Balance Cash & Bank lists.
- **`writeEntry`** stamps the Book of the lines' Ledger Accounts on the entry and its lines. It **refuses an entry whose lines are in two Books**. Reversals inherit the Book, because they go through the same `writeEntry`.
- **`ensureAssociationAccounts`** creates LEVIES_RECEIVABLE (asset), FUND (liability) and OWNER_CREDIT (liability) in the association's Book.
  - uniqueKey `<companyId>:assoc:<associationId>:<ROLE>`, built in, no code, named `"<Name> – <Association>"`.
  - It puts the bank in the Book. If the chart already seeded a Company mirror that never posted, it moves that mirror into the association's Book. Otherwise it creates the mirror there.
  - It **refuses** an Account that already holds Company money or belongs to another association. It never falls back silently to the Company's Book.
  - It returns `{ bookRef, leviesReceivableId, fundId, ownerCreditId, bankAccountId?, moneyAccountId? }`.
- **The smaller lawful route I took (A7's escape clause), and why.** About 70 call sites in the code read `journalLine`, `journalEntry` or `ledgerAccount`. Filtering every one of them is far more than "a few files". So I filtered only the Company-level chokepoints listed above.
  - Per-id reads are left unfiltered: ledger-account history by id, journal-entry detail by id, `ensureSystemLedgerAccount` by systemKey, and opening-balance lookups by systemKey or id. An association account has no systemKey, and its id appears on no Company screen.
  - **The residual risk:** a Company screen that lists journal entries without a Ledger Account filter would show association entries. `listManualJournals` lists only `isManual` entries, which are always Company entries, so it is safe. I found no other such list. This is round 6 candidate R6-E-1.

## Reuse table (R5)

**sukaan-api**

| Kind | File | Lines |
|---|---|---|
| reused unchanged | `src/services/books/books.service.ts` `postJournalEntry`, `ensureCashAndBankLedgerAccount`, `createLedgerAccount` (now exported) | 0 |
| reused unchanged | `src/services/books/journal-rules.ts` (`toCents`, `JournalRuleError`) | 0 |
| reused unchanged | `src/services/books/chart-of-accounts.ts` `cashAndBankLedgerSeed`, `LedgerAccountSeed` | 0 |
| reused unchanged | `src/services/books/posting-failure.service.ts` `raisePostingFailure` (the M4 alarm) | 0 |
| reused unchanged | `src/services/company-currency.ts`, `src/utils/company-context.ts`, `src/utils/errors.ts`, `src/utils/logger.ts`, `src/lib/prisma.ts`, `src/middlewares/auth.ts` | 0 |
| reused unchanged | the controller and route pattern of `AdminReportController` / `Report.Routes` (zod query, `getCompanyIdOrRespond`, `{ success, data }`) | 0 |
| lifted (from → to) | statement assembly: `src/services/report/tenant-statement.service.ts` (loop) and `src/services/owner-ledger.service.ts` `recalculateOwnerRunningBalances` (loop) → `src/utils/statement-lines.ts` | +83 new; callers +29 / −26 |
| extended | `src/services/books/books.service.ts`: `COMPANY_BOOK`, Book stamping and the one-Book rule in `writeEntry`, a Book option on `getLedgerTotals`, chart seed scoped, `createLedgerAccount` exported and Book-aware | +32 / −5 |
| extended | `src/services/books/accounting.service.ts` (Company-Book filters, 5 sites) | +7 / −5 |
| extended | `src/services/report/accounting-reports.service.ts` (2 sites), `books-catch-up.service.ts` (1), `opening-balances.service.ts` (1) | +7 / −6 |
| extended | `src/services/books/chart-of-accounts.ts` (`LedgerAccountSeed.bookRef?`) | +2 |
| extended | `src/services/books/posting-failure.service.ts` (`ASSOC_RECONCILIATION_MISMATCH`) | +8 |
| extended | `src/lib/prisma-client-options.ts` (omit `bookRef` ×4) | +6 |
| extended | `prisma/schema.prisma`: `bookRef` ×4 on existing models (+12) | +12 |
| extended | `src/architecture/area-register.ts` (+9), `code-area-map.ts` (+4), `src/routes/admin/index.ts` (+4) | +17 |
| new (domain) | `src/services/books/association-accounts.ts`: the association's Book and accounts | 169 |
| new (domain) | `src/areas/assoc/owner-balances.ts`: the owners' register as at a date | 112 |
| new (domain) | `src/areas/assoc/reconciliation-rules.ts`: the checks | 104 |
| new (domain) | `src/areas/assoc/reconciliation.service.ts`: the sides, the row, the alarm | 155 |
| new (domain) | `src/areas/assoc/owner-statement.service.ts`: the statement (lines through the lift) | 226 |
| new (domain) | `src/areas/assoc/association-books.ts`: the assoc-side caller of the books function | 30 |
| new (HTTP) | `src/controller/admin/association/AssociationStatementController.ts` (85), `src/routes/admin/association/AssociationStatement.Routes.ts` (19) | 104 |
| new (schema) | `prisma/schema.prisma`: `AssocReconciliation` (+38, mine), STUBs of B/C/D (+74, dropped at integration) | 112 |
| new (STUB) | `src/middlewares/module-switch.ts`: STUB of F's `requireModule` (dropped at integration) | 21 |
| new (tests) | `statement-lines.test.ts` (84), `reconciliation-rules.test.ts` (60), `assoc-statements-fund.mongo.test.ts` (370) | 514 |

**sukaan-web**

| Kind | File | Lines |
|---|---|---|
| reused unchanged | `components/pdf-html/generatePdf.ts` (`generatePdfFromElement`, `PDF_OFFSCREEN_MOUNT_STYLE`, `safePdfFilename`), `useCompanyPdfContext.ts`, `types.ts`, `shared/PdfFooter.tsx`, `shared/PdfHeaderLogo.tsx`, `shared/helpers.ts` (`formatPdfMoney`, `formatPdfDate`, `brandGradient`) | 0 |
| reused unchanged | `app/dashboard/admin/reports/_components/` (`ReportLayout`, `ReportHeader`, `ReportFilters`, `useDateRangeFilters`, `formatMoney`), `components/ui/input`, `label`, `button`, `lib/api-client`, `lib/admin-toast` | 0 |
| lifted (from → to) | the statement header: `UnitUtilityStatementPdfTemplate.tsx` → `components/pdf-html/shared/PdfStatementHeader.tsx` | +71 new; template +10 / −41 |
| extended | `components/pdf-html/index.ts` (exports) | +7 |
| new (domain) | `components/pdf-html/AssocOwnerStatementPdfTemplate.tsx`: the body (levies, payments with allocation order, arrears, credit) | 242 |
| new | `components/pdf-html/DownloadAssocOwnerStatementPdfButton.tsx` (the per-document button pattern every PDF here follows) | 82 |
| new | `lib/association-statements.ts` (the API type, path helper) | 68 |
| new | `app/dashboard/admin/reports/association-owner-statement/page.tsx` (Tenant Statement page pattern) | 129 |

**Totals** (non-test, non-stub):
- api: new domain or HTTP **900** lines, of which **169** are books; lifted **83**; extended **+91 / −42** across 13 files.
- web: new **521**; lifted **71**; extended **+17 / −41**.
- tests: **514** lines. Stubs: **95** lines.

## Golden master and architecture test

| Commit | Golden master vs the orchestrator's `base-steps` (`9043585`) | Architecture test |
|---|---|---|
| `91249f7` (tree of draft `0ef22e7`) | **31/31 identical**, compare exit 0 | 55/55 |
| `b05c6b1` (tree of draft `4e180c5`) | **31/31 identical**, compare exit 0 | 55/55: assoc has 6 files mapped, and the unmapped count is unchanged at 67 |

- **How the runs were made:** my own mongod on 27144, with `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts --from-seed golden-master-out/t2-seed` (the orchestrator's seed, copied) and `GM_DIFF_LINES=100000`. Each run held a `.gm-slot-N`. The logs confirm "restored seed … t2-seed" and the hook.
- **Draft messages, then restamped.** I committed with draft messages and ran the golden master on each commit checked out detached (no `git stash`, per binding note 2). I then recreated the two commits with `git commit-tree` on the **same trees** (the same tree hashes), with the results in their messages, before the first push. Nothing pushed was rewritten.
- **The first commit-2 run was killed** by the harness for low memory at about 08:40. I re-ran it at 09:23, after the rate-limit pause.
- `tsc --noEmit` is clean on both repos.

## Tests

- `src/utils/statement-lines.test.ts` (4 tests). These replay the two PM loops the lift replaced, verbatim, on 2000 pseudo-random lines (some not exactly two-decimal), and compare every running balance **bit for bit** (`Object.is`). They also cover integer minor units and the stable same-day order.
- `src/areas/assoc/reconciliation-rules.test.ts` (10 tests). One cent on each side, and which checks it trips. A float side is refused. A credit allocated to a later levy stays credit until that levy counts.
- `src/areas/assoc/assoc-statements-fund.mongo.test.ts` (**11 tests, real mongod**, `TIER2_INDEX_TEST_URL` as in the other `*.mongo.test.ts`; `prisma db push` into its own DB). It seeds through the C and D stubs, posting exactly what the contract says C and D post, through `postJournalEntry`.
  - **January:** a 1000.00 levy run at quotas 3333/3333/3334 (333.33 / 333.33 / 333.34). A pays in full, B part-pays 150.00, and C overpays 400.00, leaving 66.66 credit.
  - **February:** a second levy run. C's credit is applied to the new levy. B pays 300.00 across two periods, oldest first (183.33 to January, 116.67 to February).
  - **Asserted:** MATCHED for January (bank 883.33, fund 1000.00, arrears 183.33, credit 66.66) and February (bank 1183.33, fund 2000.00, arrears 816.67, credit 0).
  - The Company's Book is unchanged: `getLedgerTotals` is byte-equal to before, and no association account is in it.
  - A mixed-Book entry is refused, and a bank holding Company money is refused.
  - The Company-seeded bank mirror is moved, not duplicated, even after re-seeding the chart.
  - The statements: lines, running balances, allocation order (B: 1. LV-B1 183.33, 2. LV-B2 116.67), the CREDIT_APPLIED line, arrears and credit.
  - **Statement totals tie to the ledger:** Σ owners' closing balance = receivable − owner credit; Σ levied = fund credits in the period; Σ paid = bank debits in the period.
  - **Three injected one-cent errors**, each caught, recorded as a row and alarmed (both the PostingFailure row and the tagged log line naming the row). Each matches again once undone.
- **One flaky run, recorded.** In one combined run, the mongo file's `beforeAll` (`prisma db push`) failed under machine load and its 11 tests were skipped. Re-run, they pass 11/11, and 25/25 with the pure tests, after the final `COMPANY_BOOK` change.
- **Full API suite:** 996 passed and 2 failed, then re-run: both failures were 5-second timeouts under machine load (`ownership-single-writer.test.ts`, `waafi-second-charge.rc6.test.ts`). Run alone, they pass 11/11. `tsc --noEmit` is clean.
- **Web:** the markup-identity proof below. `tsc --noEmit` (web) is clean. The web repo has no test runner.

**Web PDFs, existing ones unchanged.** `UnitUtilityStatementPdfTemplate` now renders its header through `PdfStatementHeader`. A throwaway esbuild script (scratchpad, not committed) rendered the **old** template (`git show HEAD:`) and the **new** one with `react-dom/server` `renderToStaticMarkup`. It used 2 statements × 3 branding contexts: subtitle and website on or off, logo, with and without tenant and bills. **6 of 6 had identical markup.** html2canvas rasterises that DOM, so the utility statement PDF is unchanged. No other existing template was touched.

## RUN-DECISIONS

- RUN-DECISION (E): association Ledger Accounts have **no account code** (`code: null`), like a Cash & Bank Ledger Account. This is the smaller option against allocating codes in the 1xxx/2xxx ranges.
- RUN-DECISION (E): `ensureAssociationAccounts` takes `moneyAccountId` and `associationName` as inputs, because books may not read Association. The assoc-side `associationAccounts(db, { companyId, associationId })` reads them.
- RUN-DECISION (E): the posting dates C and D must use: a levy on `Levy.periodStart`; a payment on `paidAt`; a credit applied to a later levy on that levy's `periodStart`. The reconciliation's document side uses the same dates.
- RUN-DECISION (E): the reconciliation runs on demand (API, or per period across a Company). There is no cron job and no period-close gate, because no period close exists.
- RUN-DECISION (E): the reconciliation alarm reuses `PostingFailure` and the `[BOOKS_POSTING_FAILED]` tag, under a new operation `ASSOC_RECONCILIATION_MISMATCH`, rather than adding a new alarm model.
- RUN-DECISION (E): the statement and reconciliation periods are whole UTC days (`from 00:00:00.000Z` to `to 23:59:59.999Z`), not the business timezone.
- RUN-DECISION (E): `assoc` routes are mounted at `/admin/associations` behind `requireModule("assoc")`. This is a STUB of F's switch: ENABLED_MODULES unset means PM only.
- RUN-DECISION (E): the web branch is based on `origin/main` (reason above).
- RUN-DECISION (E): the A7 escape clause. I filtered only the Company-level chokepoints, not all ~70 reads (reason above).

## Round 6 candidates

- **R6-E-1 (money, contradicts nothing but limits A7). Is filtering the Company Book at the chokepoints enough?**
  - **Options:** (a) the chokepoints only, as built; (b) every Company read filtered, about 70 sites, or a Prisma query extension that adds the filter by default.
  - **Default:** (a).
  - **If wrong:** a Company list I missed could show association entries. It cannot change Company totals, because those go through `getLedgerTotals`.
- **R6-E-2 (money). The fund is a LIABILITY.**
  - **Options:** in an association's own Book, the fund could be equity, the owners' net assets. As a liability it reads as "held for the owners", which matches ADR-046's "never Company income".
  - **Default:** LIABILITY.
  - **If wrong:** the kind changes on three accounts, and the Balance Sheet of an association Book moves the fund from Liabilities to Equity. No postings change.
- **R6-E-3 (money). How to read "bank = Σ fund = Σ owner balances and liabilities".** Under accrual (a levy credits the fund when it is issued), the three are not equal numbers. I implemented `bank = fund − arrears + ownerCredit`, plus the control-account ties.
  - **Options:** (a) as built; (b) a cash-basis fund, credited only when collected, so that bank = fund + credit literally.
  - **Default:** (a).
  - **If wrong:** the levy posting (C) changes to Dr receivable / Cr deferred levies, and the identity is rewritten. The checks stay.
- **R6-E-4 (money). The bank side comes from the books' bank Ledger Account, not from the bank.** The truly independent bank side is the bank's own statement. No import of bank statements exists yet.
  - **Default:** the books.
  - **If wrong:** the reconciliation gains a fourth input. Until then, a deposit recorded in neither the books nor the documents is invisible to it.
- **R6-E-5 (user would notice). The association's money Account.** It must be an account of its own; the code refuses one that already holds Company money. It still appears in PM's Cash & Bank lists, because I filtered the books screens, not the financial ones.
  - **Options:** hide it from PM payment pickers, or not.
  - **Default:** visible.
  - **If wrong:** staff could take a rent payment into the association's bank. The books would then refuse the entry as mixing Books. Where the journal posts inside the payment's own transaction, the payment rolls back. Where a path posts the books afterwards (the M4 paths), it raises the PostingFailure alarm. Either way the error shows rather than money moving silently. I have not traced every PM path for this.
  - **The same holds for a Transfer** between a Company account and the association's account: it is refused. Moving money between the Company and an association needs a designed two-Book posting, which is ADR-045's "approved fee line, reimbursement or resolution" (control 2) and is not built.
- **R6-E-6 (ADR-045). "A difference blocks the period close"** has nothing to block yet.
  - **Default:** alarm only.
  - **If wrong:** the period close, when it is built, must read the latest `AssocReconciliation` for the period and refuse unless it is MATCHED.

## What this forced me to redo

- **A7 arrived after I had built the fund as plain Ledger Accounts in the Company's Book** (§3's original wording). I redid `association-accounts.ts` around the association's Book, added `bookRef` and the Company-Book filters, moved the bank into the Book, and added the BOOK_BALANCE check and the Book column on `AssocReconciliation`.
- **Binding note 3** changed `COMPANY_BOOK` from `isSet: false` alone to null-or-unset.
- **My first golden-master base run** was started before I knew of the orchestrator's baseline. It was contaminated, because I edited tracked files while it ran. I stopped it and discarded it, and compared against the orchestrator's `base-steps` instead, as instructed.

## Interfaces for C and D (what I wrote against)

**Exact signatures, for integration to fix D's (and C's) calls.** D's stub passes neither the Book nor `moneyAccountId`.

```ts
// src/areas/assoc/association-books.ts  (assoc): THE ONE C AND D SHOULD CALL
associationAccounts(db: Prisma.TransactionClient, input: { companyId: string; associationId: string })
  : Promise<AssociationAccounts & { associationName: string }>
// reads Association { name, moneyAccountId } and calls the books function below.

// src/services/books/association-accounts.ts  (books)
ensureAssociationAccounts(db: Prisma.TransactionClient, input: {
  companyId: string; associationId: string;
  moneyAccountId?: string | null;    // REQUIRED for a bankAccountId; books cannot read Association
  associationName?: string | null;   // optional, for account names only
}): Promise<AssociationAccounts>

type AssociationAccounts = {
  bookRef: string;                   // "assoc:<associationId>", never passed in: derived from associationId
  leviesReceivableId: string; fundId: string; ownerCreditId: string;   // LedgerAccount ids
  bankAccountId?: string;            // LedgerAccount id of the bank (in the association's Book)
  moneyAccountId?: string;           // the books money Account id, for postCashAndBank
};
associationBookRef(associationId: string): string
```

- **Posting with the Book.** Callers do **not** pass `bookRef` to `postJournalEntry`. `writeEntry` derives it from the lines' Ledger Accounts and refuses a mix.
- **What to post.** Use `ledgerAccountId` lines with the ids above (or `cashAndBankAccountId: moneyAccountId` for the bank line, which resolves to the same association-Book Ledger Account).
- **What to fix in D.** D's calls of the form `ensureAssociationAccounts(db, { companyId, associationId })` must become `associationAccounts(db, { companyId, associationId })`. Otherwise `bankAccountId` is undefined.

- C posts each levy as `Dr leviesReceivableId / Cr fundId`, dated `periodStart`, with source type `ASSOC_LEVY` or similar. Its accounts come from `associationAccounts(tx, { companyId, associationId })`.
- D posts each payment as `Dr bankAccountId / Cr leviesReceivableId (applied) / Cr ownerCreditId (excess)`, dated `paidAt`. A later application of credit posts `Dr ownerCreditId / Cr leviesReceivableId`, dated the levy's `periodStart`. Allocations carry `sequence` in application order.
- Every line must be on one association Book: `writeEntry` refuses a mix.
- Stubs used: `Association`, `Levy`, `LevyPayment` and `LevyAllocation`, with contract fields only (plus `moneyAccountId`), and F's `requireModule`.

## Environment

- My mongod was on 27144 (`C:\dev\sukaan-wt\.mongo-b8-e`). It is stopped: `local-mongo status` reports it not running.
- Golden-master runs held a `.gm-slot-N` directory.
- No `git stash`: I committed, then ran the golden master on each commit checked out detached.
- No force-push, no branch deletion, no merge. No secrets in any file. Nothing was executed from the runbook.
