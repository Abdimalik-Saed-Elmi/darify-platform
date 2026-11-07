# Brief 8, section G: offer, reservation, closing — report

**Branch:** `sukaan-api` `spike/b8-g-sales-deal`, from `spike/three-lines-base` @ `9043585`. Worktree `C:\dev\sukaan-wt\b8-g`.
**Tip:** `25f682d` (pushed to origin, author abdimalik, no co-author line).
**Mongod:** my own, port 27146, dbpath `C:\dev\sukaan-wt\.mongo-b8-g`, databases `gm_b8g` (golden master) and `b8_sales_deal_test` (mongo-backed test, dropped after). Stopped at the end (`local-mongo.ts status`: not running; nothing listens on 27146).

## 1. Done against the brief's "done when"

| Done when | State | Evidence |
|---|---|---|
| A sale runs end to end in a test | **Done** | `deal.service.test.ts` "a sale end to end" (FakePrisma) and `deal.service.mongo.test.ts` (real mongod, real transactions): offer → reservation (deposit) → closing → closed, with every DealEvent dated and attributed |
| A withdrawn offer returns the deposit | **Done** | "a withdrawn reservation refunds the deposit with an explicit refund posting" (both test files); "a deal that falls through at closing refunds the deposit"; a refund the account cannot pay is refused and rolls everything back |
| A forfeited deposit posts correctly | **Done** | "moves out of the held liability only by forfeiture, explicitly, to what is owed to the seller (not income)" (both test files); forfeiture at closing, once only |
| Illegal transitions refused | **Done** | `deal-rules.test.ts`: the 10 legal moves listed exactly, the other 54 pairs refused; `deal.service.test.ts`: refusals write nothing (no event, no posting); two concurrent exits → exactly one wins, on FakePrisma and on real MongoDB |
| A double-sale block keeps the deal open | **Done** | "keeps the deal in closing, records the refusal and returns the hold record; it closes once cleared"; a non-block error from the check is not swallowed |
| Every posting balances under ledger review | **Done by test; ledger review pending** | every Journal Entry nets to zero and no sales line touches a REVENUE account, asserted after every step. Postings listed in section 3 for the ledger agent |

## 2. What was built

- **The state machine** (`src/areas/sales/deal-rules.ts`, pure): `LISTED → OFFER → RESERVATION → CLOSING → CLOSED`, exits `WITHDRAWN` (from OFFER, RESERVATION), `FALLEN_THROUGH` (from RESERVATION, CLOSING), `FORFEITED` (from RESERVATION, CLOSING). One table, `DEAL_TRANSITIONS`, holds every legal move and its deposit effect (`NONE | RECEIVE | REFUND | FORFEIT | APPLY`). Anything else throws `IllegalDealTransition` (409). `LISTED` is never stored on a Deal; the first DealEvent records `LISTED → OFFER`.
- **Modelled on the WaafiPay transaction's states** (`writeIfStillInFlight`, `waafi-invoice-payment.service.ts`): every move is a compare-and-set (`updateMany where { state, version }`). A writer that finds nothing to move gets `DealStateChanged` (409). There was no transition table to copy (lease and WaafiPay states are open-coded), so the table is new.
- **No transition is inferred.** Each is a named call (`reserve`, `withdraw`, `fallThrough`, `forfeit`, `startClosing`, `close`) by a user, with `occurredAt` (business date, default now, not in the future, not before the previous change), `byUserId` and `note`, written as a `DealEvent` in the same transaction as the state change and its money. `facts` records the effect, the amounts in minor units, the Journal Entry and AccountTransaction ids, the listing move, and a hold id.
- **The Deal drives the Listing explicitly**, through F's exported `transitionListing(db, { …, by: "DEAL" })` (stubbed here, `listing-transition.ts`): reservation → `UNDER_OFFER`, an exit from reservation or closing → `LISTED`, closing → `SOLD`. It runs inside the Deal's transaction, so F's refusal (for example a second reservation on a listing already under offer) rolls the Deal transition back (tested with the stub made to refuse).
- **The deposit** goes through the books money rails exactly as PM's money does: `withCashAndBankTransaction` + `postCashAndBank` (Account balance + AccountTransaction, referenceType `SALES_DEPOSIT` / `SALES_DEPOSIT_REFUND`, referenceId = Deal id) and `postJournalEntry` in the same transaction. It is staff-recorded (cash, bank or mobile money into a money Account, optional PaymentMethod): `WaafiPayTransaction` requires a pm Invoice and Tenant (amendment A5), so the gateway is a gap.
- **Posting is strict:** before the Books Start Date a deposit is refused, so cash can never land without its liability entry (tested). Refunds use `requireFunds`.
- **Seller:** named on the offer, or the Unit's one owner Person from core `Ownership` (joint owners must be named).
- **Signed papers** (`attachSignedPaper`): uploaded with the existing `uploadFile` (`src/lib/digitalocean-spaces.ts`), stored as a core `Document` on the Unit (type `SALES_<KIND>`), attached by a sales `DealDocument` link row (ADR-014). The test clears the Spaces credentials before import, so it runs the storage's own fallback seam (`fallback://` URL); nothing touches real Spaces.
- **Closing** calls `assertNoDoubleSale(db, { companyId, dealId })` before the transition and **outside** its transaction, so a hold record H writes survives the refusal. On `DoubleSaleBlocked` the Deal stays in CLOSING, a `CLOSE_BLOCKED` DealEvent (CLOSING → CLOSING, `facts.holdId`) records the refusal, and `close()` returns `{ closed: false, deal, hold, reason }`; the API answers 409 with the hold.
- **The API**, `/api/v1/admin/sales/deals`, ADMIN (the admin router), behind the sales module switch, which is **F's own** `requireModule("sales")` (`src/middlewares/module-switch.ts`, a byte-identical copy of F's file and test at `bb120a0`, sha256 `5c6c940e…`, so integration finds one switch; `ENABLED_MODULES` must contain `sales`, else 403 `MODULE_DISABLED`):

| Route | Does |
|---|---|
| `GET /` `?state=&listingId=&unitId=` | list |
| `GET /:dealId` | the Deal with its events and signed papers |
| `POST /` `{ listingId, buyerPersonId, sellerPersonId?, offerPriceMinor, occurredAt?, note? }` | LISTED → OFFER (201) |
| `POST /:dealId/reserve` `{ depositMinor, moneyAccountId, paymentMethodId?, agreedPriceMinor? }` | OFFER → RESERVATION, deposit received |
| `POST /:dealId/withdraw` `{ refundAccountId? }` | → WITHDRAWN, deposit refunded |
| `POST /:dealId/fall-through` `{ refundAccountId? }` | → FALLEN_THROUGH, deposit refunded |
| `POST /:dealId/forfeit` | → FORFEITED, deposit owed to the seller |
| `POST /:dealId/start-closing` | RESERVATION → CLOSING |
| `POST /:dealId/close` | CLOSING → CLOSED (200), or 409 `{ deal, hold }` on a double sale |
| `POST /:dealId/documents` multipart `file`, `kind`, `name?` | attach a signed paper (201) |

Every change body takes `occurredAt?` and `note?`. Errors: 400 rule, 404 not found, 409 illegal / changed / blocked, 403 module off.

## 3. Every posting (for the ledger agent)

Amounts are integer minor units on the Deal (`depositMinor`), converted once at the books boundary (`minorToMajor`, `/100`, exact for any safe integer of cents) because JournalLine and Account amounts are 2-dp Floats, as PM's are. Every line carries `unitId`. Journal source id = Deal id, so each posting is once per Deal by the unique `postingKey`. Both sales accounts are **LIABILITY** (created per Company on first use, `isBuiltIn`, not added to `DEFAULT_CHART`).

| # | Transition | Journal `sourceType` | Debit | Credit | Cash & Bank (AccountTransaction) |
|---|---|---|---|---|---|
| P1 | OFFER → RESERVATION | `SALES_DEPOSIT_RECEIVED` | the receiving Cash & Bank Account's ledger account | **2050 Buyer Deposits Held** (liability) | CREDIT (money in), `SALES_DEPOSIT` |
| P2 | RESERVATION → WITHDRAWN; RESERVATION or CLOSING → FALLEN_THROUGH | `SALES_DEPOSIT_REFUND` | 2050 Buyer Deposits Held | the paying Cash & Bank Account (the receiving one by default) | DEBIT (money out), `SALES_DEPOSIT_REFUND`, `requireFunds` |
| P3 | RESERVATION or CLOSING → FORFEITED | `SALES_DEPOSIT_FORFEIT` | 2050 Buyer Deposits Held | **2060 Owed to Sellers** (liability) | none |
| P4 | CLOSING → CLOSED | `SALES_DEPOSIT_APPLIED` | 2050 Buyer Deposits Held | 2060 Owed to Sellers | none |
| — | LISTED → OFFER, OFFER → WITHDRAWN, RESERVATION → CLOSING, a blocked close | nothing | | | |

Observed in the tests (deposit 25,000.00 / 12,345.67, opening bank 1,000):
- sale: P1 `Dr Salaam Bank 25000 / Cr Buyer Deposits Held 25000`; P4 `Dr Buyer Deposits Held 25000 / Cr Owed to Sellers 25000`. End: Held 0, Owed to Sellers 25,000, bank 26,000.
- withdrawn: P1; P2 `Dr Buyer Deposits Held 25000 / Cr Salaam Bank 25000`. End: Held 0, bank back to 1,000, bank ledger 0.
- fallen through at closing, refunded from another account: P2 `Dr Buyer Deposits Held 25000 / Cr Cash box 25000`.
- forfeited: P1 12,345.67; P3 `Dr Buyer Deposits Held 12345.67 / Cr Owed to Sellers 12345.67`. No REVENUE line anywhere in the books.

**Why nothing posts to income.** The deposit is the buyer's while held (2050). Forfeiture is the only exit that keeps it from the buyer, and the default sends it to the seller as a payable (2060), not to the Company (round 6, R6-G-1). At closing it is applied to the price, which is the seller's money too, so it moves to 2060 as well. The held-deposit plan also refuses any built-in held account that is not a LIABILITY, and `ensureSalesDepositAccounts` refuses to post if either account is not a LIABILITY.

**Not posted tonight (deliberately):** the rest of the price (the buyer pays the seller; brokerage P&L is deferred by the brief), any commission (Company income, deferred), and paying 2060 out to the seller (needs a payout record; R6-G-2).

## 4. The lift: PM's Security Deposit → a module-neutral held-deposit plan

**What PM did.** PM holds a Tenant's Security Deposit in `SECURITY_DEPOSITS_HELD` (2000, LIABILITY): the Invoice credits it, a deposit applied to unpaid rent debits it (`planPaymentJournal` `fromSecurityDeposit`), and two plans in `src/services/books/rent-posting-plans.ts` move it out: `planSecurityDepositRefundJournal` (Dr Held / Cr Cash) and `planDepositSettlementJournal` (Dr Held / Cr Owner Funds Payable or Other Income). The plans were already in books, but rent-shaped and in a file that imports pm (`ChargeAmounts` from `services/financial/charges`).

**The lift.** `src/services/books/deposit-posting-plans.ts` (books, imports only books): `planHeldDepositReceiptJournal`, `planHeldDepositRefundJournal`, `planHeldDepositReleaseJournal`, over a `HeldDepositAccount` (a built-in key, which must be a LIABILITY, or a ledger account id). **PM's two plans now call it** (`rent-posting-plans.ts`, +25/−18), so there is one implementation. Sales calls it through `deal-posting-plans.ts`.

**Proof it moved nothing (R2).**
- **An oracle test** (`deposit-posting-plans.test.ts`) holds the base's code for the two PM plans verbatim and compares `JSON.stringify` output (so key order too) over 800 settlement inputs and 40 refund inputs, NaN, negatives and half-cents included. **It caught a real difference on my first version:** with a NaN damages amount, the base returned null and my release posted the other part. PM's callers never pass NaN (`settleSecurityDeposit` maps non-finite to 0), but the lift was changed to reproduce the base exactly, and the oracle passes.
- PM's own tests pass unchanged (`rent-posting-plans.test.ts`, `rent-postings.service.test.ts`, the full suite: section 6).
- Golden master identical to the base (section 5).

## 5. Golden master and architecture test

- **Baseline:** the orchestrator's `C:\dev\sukaan-wt\three-base\golden-master-out\base-steps` (9043585, `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts`, `--from-seed t2-seed`). Seed copied into my worktree (`golden-master-out/t2-seed`).
- **Candidate runs**, my mongod (27146), same hook, same seed, `GM_DIFF_LINES=100000`:
  - `g-cand1` (the first lift, before the NaN fix; sales code present): **31/31 identical**, run exit 0, compare exit 0, leak check clean.
  - `g-commit` (the tree after the NaN fix, before F's switch was adopted): **31/31 identical** (run without a slot: it started before the slot rule arrived).
  - `g-final`, **the commit's exact tree** (`git write-tree` = `9efb8d7`, checked equal at commit time), holding GM slot 2 (08:20:25 to 08:25:44): **31/31 identical**, run exit 0, compare exit 0, leak check clean, 6 simulated provider calls, 0 refused. This is the result in the commit message.
- **Architecture test:** **55/55** (`architecture.test.ts` 13 + `architecture-negative.test.ts` 42) on the commit's tree; sales registered with 3 models + 2 F stubs, `src/controller/admin/sales/**` mapped.
- **tsc --noEmit:** clean.

## 6. Tests

New: `deal-rules.test.ts`, `deal.service.test.ts`, `deal.service.mongo.test.ts` (`src/areas/sales`), `deposit-posting-plans.test.ts` (books); F's `module-switch.test.ts` carried with its file. 
- **On the commit's tree** (`tsc` clean; `vitest run src/areas src/middlewares src/services/books src/architecture` + the m4 file, `--testTimeout=120000`): **365 passed, 4 skipped** (the 4 are the mongo cases, skipped without the URL). Sales: `deal.service.test.ts` 21, `deal-rules.test.ts` 10, `deposit-posting-plans.test.ts` 8, `module-switch.test.ts` 2.
- **Full suite** (`npx vitest run`, one tree earlier, default 5 s timeout): 1020 passed, 4 failed. One was my own file read mid-edit; `ownership-single-writer.test.ts` and the two `waafi-reconcile-alarm.m4.test.ts` cases failed on **5 s timeouts under the saturated machine** (the second m4 case follows from the first's shared state). All three pass when re-run with a longer timeout (above). Not caused by this change: neither file touches the code I changed.

Mongo-backed: `TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27146/?replicaSet=rs0&directConnection=true npx vitest run src/areas/sales/deal.service.mongo.test.ts` (the existing `*.mongo.test.ts` switch, local only, own database, `prisma db push` once). **4/4 passed** on the real mongod (sale end to end, withdrawn refund, forfeit, two concurrent exits on real MongoDB transactions: one wins, the deposit moves once). It first caught two things the fake cannot: a test fixture using a non-existent `PersonOrigin`, and that the cash ledger account is named "Cash & Bank" (fixtures fixed; no service change). One vitest-worker RPC timeout was reported after the tests finished (machine load), not a test failure.

## 7. Reuse table (R5)

**Reused unchanged** (called, not copied):

| File | Lines | For |
|---|---|---|
| `src/services/financial/cash-and-bank-posting.service.ts` (books) | 226 | `withCashAndBankTransaction`, `postCashAndBank`: the deposit's cash, balance and AccountTransaction, write-conflict retry |
| `src/services/books/books.service.ts` (books) | 640 | `postJournalEntry` (strict), `assertBooksOpenFor`, `getLedgerTotals` (tests) |
| `src/services/books/journal-rules.ts` | 173 | `roundMoney`, `JournalRuleError`, line normalisation (via postJournalEntry) |
| `src/services/books/chart-of-accounts.ts` | 288 | `builtInAccount`, `ledgerAccountUniqueKey` |
| `src/lib/digitalocean-spaces.ts` (platform) | 542 | `uploadFile` for the signed papers, and its fallback seam in tests |
| `src/middlewares/uploadMiddleware.ts` (platform) | 111 | `singleFileUpload` |
| core `Document`, `Person`, `Ownership`, `Unit` (schema) | — | the papers, buyer/seller, seller default, unit for the paper |
| books `Account`, `AccountTransaction`, `PaymentMethod`, `LedgerAccount`, `JournalEntry/Line` (schema) | — | the money rails and the ledger |
| `src/services/company-currency.ts` | 14 | the Deal's currency |
| `src/utils/errors.ts`, `src/utils/company-context.ts`, `src/utils/logger.ts`, `src/lib/prisma.ts` | 60 + 10 + 204 + 34 | as PM uses them (R4: direct, no wrapper) |
| `src/test-support/fake-prisma.ts` | 735 | the service tests |
| `src/middlewares/module-switch.ts` + test (F's, byte-identical copy) | 36 + 27 | the sales module switch |
| **Total reused unchanged** | **~3,100** | |

**Extended or parameterised:**

| File | Change | For |
|---|---|---|
| `src/services/books/books.service.ts` | +2/−1: `createLedgerAccount` exported | the sales liabilities are created by the books' own creator |
| `src/services/books/posting-plans.ts` | +8: four `JOURNAL_SOURCE` values `SALES_DEPOSIT_*` | the registry every posting names its source in |
| `src/services/financial/cash-and-bank-rules.ts` (books) | +4: `SALES_DEPOSIT`, `SALES_DEPOSIT_REFUND` references | the AccountTransaction registry |
| `prisma/schema.prisma` | +122: G block (enum, Deal, DealEvent, DealDocument) and F stub | |
| `src/architecture/area-register.ts` | +8 (marked block) | 3 models + 2 stubs → sales |
| `src/architecture/code-area-map.ts` | +7 (marked block): `src/controller/admin/sales/**` → sales; `src/middlewares/module-switch.ts` → platform, F's own line (A2) | |
| `src/routes/admin/index.ts` | +3: mount `/sales/deals` | composition root |
| **Total extended** | **154** | |

**Lifted (from → to):**

| From | To | Lines |
|---|---|---|
| `src/services/books/rent-posting-plans.ts` (`planSecurityDepositRefundJournal`, `planDepositSettlementJournal`: the held-liability movements) | `src/services/books/deposit-posting-plans.ts` (`planHeldDepositReceiptJournal`, `…RefundJournal`, `…ReleaseJournal`); PM's two plans now call it | 105 new home (of which ~40 the moved logic, the rest the liability guard and docs); PM side +25/−18 |

**New** (only what is about the sales Deal):

| File | Lines | What |
|---|---|---|
| `src/areas/sales/deal-rules.ts` | 153 | the state machine, deposit effects, listing moves, date and money rules (pure) |
| `src/areas/sales/deal.service.ts` | 467 | the transitions, deposit money, papers, reads |
| `src/areas/sales/deal-posting-plans.ts` | 62 | the four sales postings over the lifted plan |
| `src/services/books/sales-deposit-accounts.ts` | 57 | the two sales liabilities |
| `src/controller/admin/sales/DealController.ts` | 194 | HTTP, existing pattern (most of it handler boilerplate) |
| `src/routes/admin/sales/Deal.Routes.ts` | 33 | routes |
| **STUBS** (integration replaces): `double-sale.ts` (H), `listing-transition.ts` (F); schema: F's `SalesInventoryItem`, `Listing` | 30 + 18 (+ 22 schema) | interfaces only |
| **Total new production** | **1,014** (966 domain + 48 stub lines; schema in "extended") | |
| Tests (new) | 802 | 4 files: `deal-rules.test.ts` 110, `deal.service.test.ts` 413, `deal.service.mongo.test.ts` 136, `deposit-posting-plans.test.ts` 143 |

## 8. Amendment 1: what it forced me to redo

- **A1:** the Listing stub's `inventoryItemId` became `salesInventoryItemId`, and I stubbed `SalesInventoryItem` with the contract fields so the reference resolves (before, `inventoryItemId` resolved to the **stock** `InventoryItem`, which is exactly the collision A1 names).
- **A9:** register and code-map lines moved into `// ----- brief 8 section G -----` blocks.
- **A5:** confirmed, no change needed: the deposit was already a staff-recorded receipt into a money Account; WaafiPay is not used.
- **A6:** no receipt number is issued tonight (RUN-DECISION below); when one is, its kind is `SALES_DEPOSIT_RECEIPT`.
- **A2, A3, A4:** already met: one new folder outside `src/areas`/books (`src/controller/admin/sales/**`, mapped; `src/routes/**` is the composition root); every reference is a plain ObjectId scalar with no `@relation`; the Unit is read with an explicit select (`buildingId`, `unitNumber`); no raw `db.collection` in module code.
- **F's report and the orchestrator's 'F is done' message:** F built `requireModule("sales")` (env `ENABLED_MODULES`) and exports `transitionListing`. I **deleted my own switch** (`SALES_MODULE_ENABLED`, written before F's existed) and took a **byte-identical copy of F's `module-switch.ts` and its test** (as H did), mounted as `requireModule("sales")`; and I added the explicit Listing moves through a stub with F's real signature (`Promise<ListingRow | null>`; the stub returns null), so integration swaps one import. Test fixtures use F's Listing state `LISTED`.

## RUN-DECISIONS

- G: No receipt number on a sales deposit tonight; the DealEvent, AccountTransaction and Journal Entry (all keyed to the Deal) are the record. Integration can add `nextDocumentNumber(…, kind: "SALES_DEPOSIT_RECEIPT")` from C. Smaller than stubbing C's counter.
- G: A deposit is refused before the Books Start Date (`postJournalEntry` strict), rather than taking cash without its liability entry as PM's skip rule would. A Company selling must start its books first.
- G: The two sales liabilities (2050 Buyer Deposits Held, 2060 Owed to Sellers) are created per Company on first use, with their own unique keys, and are not added to `DEFAULT_CHART` (which would top up every Company's chart and change the golden master).
- G: At closing the held deposit moves to 2060 Owed to Sellers (applied to the price), not left in 2050.
- G: The seller defaults to the Unit's one owner Person from core Ownership; joint owners, or an owner with no Person, must be named.
- G: A deposit may not exceed the agreed price; the agreed price defaults to the offer price.
- G: A transition may not be dated in the future (more than a day) or before the Deal's previous transition.
- G: A refund comes from the account the deposit went into unless another is named, and is refused if that account cannot pay (`requireFunds`).
- G: The double-sale check runs before and outside the closing transaction, so H's hold record survives the refusal. Between the check and the close another deal could close; H's check on that other deal is what catches it (noted for H).
- G: A blocked close is recorded as a `CLOSE_BLOCKED` DealEvent (CLOSING → CLOSING), not only returned.
- G: Signed papers may be attached in any state, closed deals included.
- G: The module switch is F's (`ENABLED_MODULES` must contain `sales`), carried as a byte-identical copy of F's file rather than a second switch.

## Round 6 candidates

**R6-G-1. Who gets a forfeited deposit?** (money)
- Options: (a) the seller, as a liability payable until paid over; (b) the Company, as income; (c) a split by an agreed percentage (often the agent's commission share).
- Default followed: **(a)**. `SALES_DEPOSIT_FORFEIT` posts Dr 2050 Buyer Deposits Held / Cr 2060 Owed to Sellers. Nothing goes to income.
- If wrong: (b) or (c) adds a credit line to a REVENUE account in `planDealDepositForfeit`, the one place it is decided, plus a percentage on the Deal for (c). Already-forfeited deposits would need a dated correction entry moving 2060 → income; nothing is recomputed.

**R6-G-2. Paying what is owed to the seller out.** (money)
- Options: (a) a seller payout record (Dr 2060 / Cr Cash & Bank) in sales, like PM's Owner Payout; (b) net it against the commission invoice to the seller; (c) leave it to a Manual Journal.
- Default followed: none built; 2060 accumulates until a decision. A user would notice: the seller's money shows as owed with no button to pay it.
- If wrong: nothing is lost; (a) is one more posting on the same lifted plan family.

**R6-G-3. The deposit at closing.** (money)
- Options: (a) applied to the price, owed to the seller (2060); (b) kept by the Company against its commission; (c) refunded and the full price paid separately.
- Default followed: **(a)**.
- If wrong: `planDealDepositApplied` changes; the closing transition and its event do not.

**R6-G-4. Per-seller sub-ledger for 2060.** (money)
- `JournalLine.ownerId` means a login User in PM, not a Person, so 2060 lines carry the Deal (sourceId) and the unit, not the seller. Options: (a) as now, reported by Deal; (b) a seller dimension once Owner → Person moves (ADR-026). Default (a).

**R6-G-5. Joint sellers.** Ownership supports joint shares (ADR-042); a Deal has one `sellerPersonId`. Options: (a) one named seller who receives for all; (b) sellers with shares on the Deal, forfeiture split by `ownerShare`. Default (a), with joint owners forced to name one. A user would notice.

## Anything in the brief that is wrong

1. **"Reuse the payment service for the deposit."** PM's payment service is pm-area and sales may not read it (contracts §1). What sales reuses is the books money rails under it (`withCashAndBankTransaction`, `postCashAndBank`, `postJournalEntry`), which is what PM's payment service itself calls.
2. **"Per-company module switches" are listed as built. They are not** (F found the same; G carries F's switch byte-identically).
3. **There is no core Document service**: Document rows are written directly by controllers (`UnitCompanyController`, `LeaseDocumentController`). "Reuse the document store" therefore means the Spaces `uploadFile` plus the core `Document` model, which is what G does.
4. **PM's deposit plans were already in books**, not in `services/financial/**`; the lift was out of a rent-shaped books file that imports pm into a module-neutral one, not out of the pm area.
5. **WaafiPay cannot carry a sales deposit** (A5): `WaafiPayTransaction` requires an Invoice and a Tenant.
6. The contract's `InventoryItem` collided with stock (A1 fixed it).

## Incident (reported, not hidden)

At about 06:40 I used `git stash -u` to run the base golden master on clean base code. `refs/stash` is **shared by every worktree of the repository**, and section F stashed (`f-wip`) 24 seconds after me, so my `git stash pop` applied **F's** stash in my worktree and dropped it from the list. I noticed at once (F's files appeared in my tree), removed F's files from my worktree without touching F's, applied my own stash by its hash, dropped my entry (verified by hash first), and restored F's stash commit to the top of the list with `git stash store` (same commit, `6ff2c49`, same message). `git stash list` afterwards showed F's entry at `stash@{0}`, as before. No other branch or worktree was touched. **I recommend no section uses `git stash` tonight.**

A second, smaller crossing: the agents' **scratchpad directory is shared** too. Section H wrote its commit message to the same `scratchpad\commit-msg.txt` path I had used, overwriting mine. Nothing was committed from it (I noticed before committing); my commit message was rewritten under a section-unique name. Any agent that reuses a generic scratch filename can pick up another section's text.

## Commits

| Commit | What | Gates |
|---|---|---|
| `25f682d` | the whole section: state machine, deposit postings, the lift, papers, closing check, API, tests, stubs | golden master 31/31 identical (g-final, this tree, slot 2); architecture 55/55; tsc clean; 365 passed + mongo 4/4 |

**Still missing, so a later commit or integration can pick it up:** a deposit receipt number (`SALES_DEPOSIT_RECEIPT` through C's `nextDocumentNumber`); paying 2060 out to the seller (R6-G-2); the WaafiPay gateway for deposits (A5, a gap); swapping the three stubs for F's and H's real code at integration (`listing-transition.ts` → F's `transitionListing`, `double-sale.ts` → H's file, the schema stub block → F's models). Not tried: a full-suite run on the final tree (the targeted run above covers every area the change touches; the earlier full run differs from it only in sales files and F's switch).
