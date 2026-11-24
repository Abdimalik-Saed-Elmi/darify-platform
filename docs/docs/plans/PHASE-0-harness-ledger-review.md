# Phase 0 golden-master harness: ledger review (money correctness and gate strength)

**Date:** 2026-11-06
**Reviewer role:** ledger (plan steps 1, 8 and 9 need this review).
**Scope:** read-only. I didn't run the harness, because its MongoDB port was in use. I read `sukaan-api` branch `spike/golden-master-harness` at `051f8c4` (`scripts/golden-master/*`, `src/prisma/demo-company.ts` and the services it reaches), the sample output `golden-master-out/run-1/`, the proof document, the mask register and `docs/known-bugs-phase0.md`. Two things were executed:
- a pure probe of `canonicalize()`, described in §2;
- `npx vitest run src/controller/admin/known-bugs-row-order.test.ts`, which passed (2 tests).

Paths are relative to the harness worktree `C:\dev\sukaan-wt\harness\` unless stated. `controls.ts` line numbers are the file's own.

## Verdict

- **Steps 3 to 7: adequate as a money gate, with two cheap fixes.** These steps don't move money inputs. Each money path they could disturb (building and unit includes, tenant and owner identity on payments, the active-Ownership lookup) appears in at least one output with natural keys next to it. Two fixes are needed:
  - Label ids by creation ordinal, not first appearance (§2, R1).
  - Dump all six Owners' statements, not two (§4).

  Step 4 (Address) and step 7 (Unit History) don't appear in any of the four outputs at all. Their own "done when" checks have to carry them, and the plan already says so.
- **Steps 8 and 9: not adequate yet.** Three structural problems, each enough to block on its own:
  1. **The backfill isn't what gets tested.** The candidate run seeds with *candidate* code (`run.ts:88`), and the migration hook runs only *after* the seed (`run.ts:91-95`). The seed mixes raw writes in the legacy shape (`demo-company.ts:374, 406, 421-422`) with service calls that, after repointing, read the new homes. Those new homes are still empty during the seed. So either the seed gets edited to write the new homes, and the backfill is never exercised, or the run fails falsely. Either way a step 8 or 9 commit has to change the harness's inputs, which is exactly what the gate should stop.
  2. **The demo data has no case where a step 8 or 9 mistake would show.** It has:
     - no change of Owner, so no closed Mandate and no ended Ownership;
     - no `serviceChargeOverride`;
     - no `additionalFees` (always `[]`, `demo-company.ts:422`);
     - no owned Unit without `UnitFeeSettings`, and no soft-deleted `UnitFeeSettings`;
     - no deposit settlement and no `fixPaymentSplit`.

     Each of these is a code path that reads exactly the fields steps 8 and 9 move.
  3. **The outputs can't see where a line went, only how much.** The trial balance is per account only, and only two of six Owner ledgers are dumped. No journal lines are dumped, so the `ownerId`, `unitId` and `buildingId` dimensions and the posting dates inside a month are invisible. A step 8 mistake that sends rent to the wrong Owner, with the account totals unchanged, passes.

None of this needs a register entry. The fixes are scenario and output additions, plus one change to how the run is put together (§5, item 1).

---

## 1. Coverage against Phase 0 risk

### 1.1 What reads the fields Phase 0 moves

| Moved field (step) | Code that reads it on a money path | Exercised? | Visible in which output |
|---|---|---|---|
| `UnitFeeSettings.serviceFeeType/Value` → Mandate (8) | `postOwnerRentCollection` (`src/services/owner-ledger.service.ts:180-184`), called from `recordPaymentInBooks` (`src/services/books/rent-postings.service.ts:196-198`) | **Yes.** Seed payments, plus 10 scripted payments (P01, P02, P04, P06–P10, `scenario.ts:220-250`). PERCENTAGE 10 % and FIXED 25 appear line by line; 8, 9 and 12 % only in TB totals | `payments.json` (`ownerAccount.feesTotal/netAmount`), both Owner ledgers, TB (Service Fee Income, Owner Funds Payable) |
| `UnitFeeSettings.additionalFees` → Mandate (8) | same function, `:186`, which writes `OTHER_FEE` rows | **No.** Always `[]` (`demo-company.ts:422`) | the feeSettings echo in the Owner ledger shows `[]` only |
| `UnitFeeSettings.isDeleted` (8, ADR-030 carries the flag) | `findFirst({ isDeleted:false })` (`owner-ledger.service.ts:180-182`); the Owner ledger masks a deleted fee to `null` (`OwnerFinanceController.ts:263-275`) | **No** | — |
| Owned Unit with **no** `UnitFeeSettings` (8: the Mandate's fee defaults) | `serviceFee = feeSettings ? … : 0` (`owner-ledger.service.ts:183-185`) | **No.** Every owned demo Unit gets one (`demo-company.ts:421`) | — |
| Representative Owner: active Ownership → Mandate (6, 8) | `postOwnerRentCollection` `:150-158`; `findActiveUnitOwnerId` (`src/services/owner-charge.service.ts:15-26`), used for the invoice rent side (`rent-postings.service.ts:107-109`) and the damage deduction (`:420-422`); the opening balances (`src/services/books/opening-balances.service.ts:179-183`) | **Partly.** One Ownership per Unit, all starting the same day (`demo-company.ts:417-418`). No ended Ownership, so no closed Mandate | the Owner shows per payment in `payments.json`, but only for Owners 0 and 2; the ownerId dimension isn't output |
| Ownership dates for the Management Charge "held on the 1st" (6, 8) | `unitsHeldOnFirstDay` (`src/services/owner-invoice/owner-invoice.service.ts:225-260`) | **Seed only** (`issueOwnerInvoices`, `demo-company.ts:878-895`). No mid-month change of Owner | TB (Owner Receivable, Owner Service Charge Income); balance-paid `OWNER_INVOICE_PAYMENT` rows |
| `serviceChargeOverride` → pm (9) | `resolveServiceChargeRate` (`src/services/service-charge-rate.service.ts:36-50`), override checked first | **No.** No demo Unit sets one | — |
| `UnitType.serviceChargeRate` → pm (2, 9) | same function, the UNIT_TYPE branch | **Seed only.** Rates are 20/30/40/15 (`demo-company.ts:374-377`). A null rate is silently turned into 0 (`:888`) | TB totals only. No Owner Invoice is output |
| Unit rents `monthlyRent` etc. → pm (9) | **None of the four outputs read them.** Invoicing uses the Lease (`resolveLeasePeriodRent`, `bulk-invoice-generate.service.ts:332`). Unit rents feed only the unit screens and reports: `BuildingUnitController`, `UnitAssignmentController:236-673`, `utility-unit.service.ts:381-428`, `occupancy-vacancy.service.ts:90` | n/a | **None.** The ADR-018 shim for these fields isn't checked by the gate |
| Occupancy `Unit.status`, `Ownership.occupancyType` → pm (9) | No money reader (`owner-ledger.service.ts:161-163` says so on purpose). Shown in the Owner ledger's ownerships | **Heals itself.** `getOwnerLedger` calls `reconcileOwnershipOccupancy` *before* reading (`OwnerFinanceController.ts:196`), and `occupancyType` is recomputed live from leases (`:260`) | The value shown is recomputed, so **a wrong occupancy backfill can't show**. The writer's repoint is exercised; the copied data isn't |
| `personId` beside owner and tenant references (5, 6) | Owner lookups filter `role: PROPERTY_OWNER` (`owner-invoice.service.ts:239-246`); tenant identity on payments and receipts | **Yes**, for the tenants and Owners touched | `payments.json` (tenant, owner email), the Owner ledgers |
| `buildingId` optional, Property (3) | Invoice and payment journal lines carry `buildingId`; every output includes `unit.building.name` | Includes **yes**; journal dimension **no** | outputs (names); TB can't see dimensions |

### 1.2 Would a plausible step 8 or 9 mistake change an output?

| Plausible mistake | Caught? |
|---|---|
| Fee read from the Mandate with the wrong type or value mapping (PERCENTAGE ↔ FIXED, value scaled) | **Yes**: payments, Owner ledgers, TB |
| Mandate fees read with `findFirst` and no `status/endDate` filter, which picks the **closed** backfilled Mandate after a change of Owner. Fees are the same (ADR-025 copies today's fees), but the Representative Owner is the previous one | **No.** The demo has no closed Mandate. Note that `UnitFeeSettings.unitId` is `@unique` today (`prisma/schema.prisma:852`), so "several per Unit" is a brand-new state the code has never seen |
| Rent credited to the Mandate's Representative Owner instead of the active Ownership. On `backfill_assumed` Units (G03/G04, the Company's own) that is the **Company Person**, so rent moves from Rent Income to Owner Funds Payable | **Mostly yes.** G03/G04 are leased and paid in the seed, so the TB moves. No scripted payment touches them, though, and no ledger for the Company Person is dumped |
| Rent sent to the wrong Owner, both on the same account. For example Fadumo (Waberi 201-202) ↔ Khadija (Waberi 203-204) | **No.** Their ledgers aren't dumped, the TB totals don't change, and no scripted payment touches them |
| `additionalFees` lost or re-serialised in the copy | **No** |
| A Mandate created with default fees (for example PERCENTAGE 0, or a schema default) for an owned Unit that has no `UnitFeeSettings` today | **No** |
| A soft-deleted `UnitFeeSettings` copied as live Mandate fees | **No** |
| `serviceChargeOverride` dropped in the copy, so the rate falls back to the Unit Type | **No** |
| A null override copied as `0` (a Float `@default(0)` on the new profile), so `isRate(0)` makes every Unit's rate 0 | **Yes**: TB Owner Service Charge Income and Owner Receivable, through the seed's February Owner Invoices |
| Unit Type rates mapped onto the wrong Units, with each Owner's total the same | **No.** No Owner Invoice line or `rateSource` is output |
| Unit rent fields lost, or the shim rebuilds them wrong | **No.** No output reads them |
| Occupancy backfill wrong | **No**, because it heals itself (see above) |
| Invoice rent side (Owner or Company) re-derived from the Mandate | **Yes**, in TB totals (Uncollected Owner Rent against Rent Income). **No** for the ownerId dimension |

### 1.3 Money paths not covered, ranked by how likely a Phase 0 step is to break them silently

1. **A change of Owner** (ended Ownership, closed plus open Mandate). It feeds rent collection, Owner Invoice "held on the 1st", invoice side and damage deduction. Step 8 creates closed Mandates and changes the Ownership writer, and step 6 makes `createOwnershipRecord`'s "end the previous one" path the only writer. None of this is exercised.
2. **Owner dimension of the books, and four of six Owner ledgers.** A wrong-owner mistake is invisible (§4).
3. **`fixPaymentSplit`** (`financial/payment-split.service.ts`). It reverses and re-posts the Owner rent collection with *today's* Owner and fees, so it reads the moved fields directly.
4. **Deposit settlement and applying a deposit to unpaid rent.** These go through `postOwnerRentCollection` and the damage deduction via `findActiveUnitOwnerId`, and the M2 receipt loop. Not seeded, not scripted.
5. **`serviceChargeOverride` precedence, including override 0 against null, and a Unit with no rate.**
6. **`additionalFees`, missing `UnitFeeSettings`, and deleted `UnitFeeSettings`.**
7. **Owner Invoices as an output.** Draft lines with `rate` and `rateSource`, `generateOwnerInvoices` (the bulk path the seed doesn't use), `cancelOwnerInvoice` and `cancelOwnerInvoicePayment`.
8. **The ADR-018 shim for step 9.** The unit, owner profile and unit assignment endpoints that echo rents, the Management Charge rate and occupancy (`BuildingUnitController`, `OwnerProfileController.ts:137-462`, `UnitAssignmentController`). These aren't money postings, but they are the *money terms* the user sees, and the step 9 deliverable.
9. **Payment cancel and refund** (`cancelPaymentInBooks`, `refundPaymentInBooks`, `reverseOwnerRentCollection`). Lower step 8/9 risk, because reversal is keyed by `referenceId`, but they are relevant to steps 5 and 6.
10. **The owner portal** (`getPropertyOwnerFinancials`): gross rent for ACTIVE leases.
11. **WaafiPay** `finalizeWaafiPayTransaction`. It shares `recordPaymentInBooks`, so the step 8 exposure is the same as a manual payment. The extra risk is in M1, not Phase 0.
12. **Manual `createInvoice`, back rent and arrears on bulk** (`arrearsLeaseCount: 0` in the preview), **utility-only invoices.** Rent comes from the Lease or the request body, not from moved fields. Low step 8/9 risk, medium step 5 risk (tenant → Person).

---

## 2. Masks

I tested `canonicalize()` directly (`scripts/golden-master/canonical.ts`, a pure function) with crafted inputs:

```
fee rows swapped payment refs hidden by R1: true
payment->invoice swap hidden by R1: true
absolute createdAt shift hidden by R2: true
```

**R1 (ids → `<Model>#<n>` by first appearance, `canonical.ts:55-69`).** First-appearance numbering doesn't change under *any* consistent swap of ids inside a file. It keeps only the pattern of which ids are equal, not *which* entity is meant. So a regression that changes which record something points to survives R1, unless a natural key sits next to the id.
- **Natural keys usually do sit next to it today.** Payment responses carry `invoice.invoiceNumber`, `unit.building.name/unitNumber` and `ownerAccount.owner.email`, and Owner ledger rows carry `unit` and a `note` holding the receipt number. In the current files, a payment allocated to another invoice *would* show through `invoiceNumber` and the amounts.
- **Where nothing sits next to the id, R1 hides the change.** These spots are exposed: `referenceId` on SERVICE_FEE rows (the note has no receipt number), `ownerId` and `recordedById` without their includes, `openingEntryId`, and any future journal line dump (`ownerId`, `unitId` on lines).
- **Fix, at no extra register cost.** Number each id by its **creation ordinal within its model**. `engine.ids` is a `Map` in insertion order (`controls.ts:150-156`), so the nth `Invoice` created is `Invoice#n` in every file. Phase 0's extra writes go to *new* models (Person, Property, Address, Mandate, Unit Event, rental profile), so they don't shift existing models' ordinals. Labels then line up across files and change when a reference is redirected. Make the run fail if a step adds rows to an *existing* model. That is itself a signal to review.

**R2 (createdAt/updatedAt → rank within the file, `canonical.ts:46-52`).** A rank keeps order and equality. It hides absolute values and gaps.
- **A changed posting order would show.** The Owner statement orders by `createdAt desc, id desc` (`OwnerFinanceController.ts:205`), and every `runningBalance` is cumulative, so reordering changes the row order *and* the balances. Not hidden.
- **Changed business dates aren't affected.** R2 touches only `createdAt`/`updatedAt`. `invoiceDate`, `dueDate`, `paidAt` and `periodStartDate` are compared raw. Journal dates aren't output at all (§4), so R2 isn't what hides them.
- **The real loss is on the rehearsal snapshot.** There, `createdAt` is the Owner ledger's only date. I recommend R2 apply at the rehearsal **only to stamps the harness wrote**: compare stored snapshot values raw, and rank only those after the frozen instant. That answers mask-register open question 1.

**R3 and R4 (re-sorting the invoice list and the Ownerships, `scenario.ts:30-54`).**
- The sort key *replaces* the whole order, starting with the code's own primary key. If a step changed the handler's `orderBy` (for example, Ownerships replaced by a Mandate list sorted another way), R3 or R4 would **put the old order back and hide it**.
- Today `known-bugs-row-order.test.ts:73,80` pins the `orderBy` objects, and I ran it: it passes. But step 8 or 9 would legitimately rewrite those queries, and the pinning test with them.
- **Fix:** have the canonicaliser first *assert* that the delivered array is already ordered by the code's primary key (`invoiceDate` desc, `startDate` desc), failing the run if it isn't, and then reorder only within ties. That keeps the user-visible order in the gate.
- Also at the rehearsal: `limit=100` with ties at a page boundary can change *which* rows are on the page. Use a limit above the row count.

None of the four entries hides a money *amount*. R1 can hide a money *attribution*, and R3/R4 can hide an *ordering* change. The fixes above close both without adding entries.

---

## 3. Controls

| Control | Could it hide a difference from production? |
|---|---|
| C2 frozen clock (`controls.ts:37-54`) | Time never moves, so elapsed-time logic (reconcile windows, "in the last N minutes") always sees zero. That isn't in the four outputs. Mandate "active today" checks are evaluated at 2025-03-18 only, so add a check one day after a Mandate ends (§5). |
| C3 seeded `randomInt` and `randomUUID` (`controls.ts:70-106`) | Safe, and stricter than masking. Invoice numbers become a fingerprint of invoice *creation order*: if a step changes the order in which bulk or auto load leases (say, through a Mandate join), the numbers come out in a different order and the gate fails. That is a real ordering change in production too. The cost is false failures when a step adds a `randomInt` caller. The register's prescribed remedy, a separate stream, must be a reviewed harness change and never a mask. |
| C4 increasing ids (`controls.ts:150-156`) | Production ObjectIds increase only within one process, because the 5 middle bytes are random per process. Ties broken on `id` (`payment-allocation.service.ts:50,101`: `paidAt asc, id asc`; Owner ledger `createdAt desc, id desc`) follow creation order in the harness but are only per-process in production. Phase 0 doesn't change id generation, so this doesn't weaken the *comparison*. It does mean the harness can't tell you about cross-process tie order. |
| C4 audit clock, 1 ms per write (`controls.ts:157-160`) | No two `createdAt` values are ever equal in the harness. In production they tie within a millisecond, for example RENT_INCOME and SERVICE_FEE written in one transaction. Code that orders by `createdAt` *without* an id tie-break (deposit FIFO, stock FIFO, schedules) can't be told apart from a version with a different tie-break. Accept it and record it as a residual. |
| C4 business `now()` defaults = the frozen instant (`controls.ts:172-177`) | Every bulk and auto invoice shares one `invoiceDate`. In production they differ by milliseconds. **R3 is needed only because of this control.** Production list order is effectively by creation. Low risk, but it means the gate can't see a change to the creation-order tie-break. |
| Seed on candidate code, hook after seed (`run.ts:88, 91-95`) | **The biggest gap.** Production order is: *old data → migration → new code*. The harness order is: *new code seeds → migration → new code exercises*. See §5 item 1. |

**M2 and M3 compared rather than masked: safe for the gate**, and better than masking. Comparing can only add failures, never hide one. Two conditions:
1. Any new `randomInt` consumer gets its own stream in the harness, in a reviewed commit. The stream table in `controls.ts` should list the callers by name.
2. The gate says nothing about the M1–M3 *races*. The harness is sequential, and the pinning tests cover the races.

---

## 4. Trial balance and Owner statement: enough to see a moved line?

**Trial balance** (`04-trial-balance/*.json`).
- **What it shows:** per account, the net `debit`/`credit` plus `totalDebit`/`totalCredit`, `balanced` and `difference`, at 2025-02-28 and 2025-03-31.
- **What it catches:** a wrong amount, or a line moved to another account.
- **What it doesn't catch:**
  - a line moved between **Owners, Units or Buildings** on the same account, because the dimensions aren't output;
  - a posting date moved **inside** December–February or inside March. Only a move across 28 February or 31 March shows;
  - a posting and its reversal both disappearing, because the net stays the same. `totalDebit`/`totalCredit` do catch that, which is good.

**Owner statement** (`03-owner-statement/*.json`).
- **What it shows:** per row, type, `amount`, `unit`, `note`, `referenceId` and stored `runningBalance`, plus the closing `balance` and the Ownerships with their fee settings.
- **What it catches:** for the two Owners dumped, a wrong amount, a missing row or a reordered row (the balances move).
- **What it doesn't catch:**
  - four of six Owners aren't dumped (Fadumo, Khadija, Abdikarim, Nimco), nor the Company Person of the `backfill_assumed` Mandates;
  - there's no business date (known bug 8);
  - because of R1, a fee row pointing at another payment with the same amount is invisible (§2).

**Missing entirely:**
- journal lines;
- the books health check (`getBooksHealthCheck`, which reconciles Owner Funds Payable against the Owner ledger and Cash & Bank against `Account.balance`);
- the Balance Sheet and the P&L (same data, other builders).

**Needed:**
1. A **journal line dump** for the scenario window and for the seed. For each line, output: entry date, `sourceType`, the source's natural key (invoice or receipt number), account code, debit, credit, and the dimensions resolved to natural keys (owner email, Building|Unit, supplier name). Sort by date, then source key, then `position`. This catches wrong owner, wrong unit, wrong date and a missing reversal.
2. **Every Owner's** ledger, plus the Company Person's when one exists.
3. The **books health check** output.

All three are reads, so they need no register entry beyond R1.

---

## 5. Additions required before the gate is trusted for steps 8 and 9 (ranked)

1. **Seed once with baseline code; candidates restore, migrate, then exercise.**
   - Capture the seeded database *with baseline code* once, as a `mongodump` artefact next to the baseline outputs.
   - A candidate run restores that dump, rebuilds the id→model map from the collections (needed for the rehearsal anyway), runs the step's up script through `GM_BEFORE_EXERCISE`, and only then exercises the scenario.
   - This runs the backfill on legacy-shaped data, the way the cutover will. It also stops a step editing `demo-company.ts`.
   - Rule: **a Phase 0 step may not change the seed or the scenario in the same commit as product code.**
2. **A journal line dump, every Owner's ledger, and the health check** (§4).
3. **A change of Owner on at least two Units.**
   - Ownership A ends at 2025-01-31 and B starts 2025-02-01, with different fee types on A and B where `UnitFeeSettings` allows (today it's one per Unit, so give B a different Owner than A and exercise the fee on each).
   - An invoice for a period before the change is paid after it. This pins M6, because today the current Owner gets it.
   - Owner Invoices for January and February check "held on the 1st".
   - The backfill must then create one closed and one open Mandate with `fees_are_assumed: true` on the closed one. That proves the step 8 "done when" counts and catches a "picked the closed Mandate" mistake.
4. **Fee variety on owned Units.**
   - one Unit with non-empty `additionalFees` (two entries, one of them a fraction such as 7.335);
   - one owned, leased Unit with **no** `UnitFeeSettings`;
   - one with a **soft-deleted** `UnitFeeSettings`;
   - one FIXED-fee Unit paid in two parts, which pins M10.

   Each needs a scripted payment in March.
5. **Management Charge rate variety, and Owner Invoices as an output.**
   - Data: one Unit with `serviceChargeOverride` > 0, one with override **0** (explicitly free), and one with no `unitTypeId`.
   - Outputs: `draftOwnerInvoice` for every Owner for April (lines with `rate` and `rateSource`), `generateOwnerInvoices` for April, and `GET` the created Owner Invoices.
   - Also cancel one Owner Invoice payment made from the balance.
6. **Scripted payments on every Owner and on a Company-owned Unit** (G03/G04, Rent Income side), each followed by `GET` payment, which shows `ownerAccount`.
7. **`fixPaymentSplit` on one scripted payment, and a deposit settlement** (terminate one lease and apply the deposit to unpaid rent, with a damage deduction). Both read the Owner and the fees at re-post time.
8. **The step 9 shim responses.** `GET` the unit list and detail, the owner profile rates and the unit assignment endpoints for the Units above. These echo `monthlyRent`/`annualRent`, `serviceChargeOverride` and the rate source, and `status`. Without them the ADR-018 freeze for step 9 is unchecked.
9. **An occupancy check that doesn't heal itself.** Read `Unit.status` and `Ownership.occupancyType` (or their pm home through the shim) from an endpoint that doesn't call `reconcileOwnershipOccupancy`, before the Owner ledger is read. Today's only occupancy output recomputes the value before showing it.
10. **Canonicaliser hardening:** R1 by creation ordinal within the model, and R3/R4 asserting the primary order and reordering only ties (§2).

Items 1 to 4 are needed for step 8. Items 1, 2, 5, 8 and 9 are needed for step 9. Items 2 and 10 also lift steps 3 to 7 from "adequate" to "strong".

## Against the non-negotiables

The harness changes no product code and posts nothing on its own, so it can't break the ledger rules. Nothing proposed here deletes or edits a document. Every addition is a read or a normal business action through the existing services. The Fund, Book, apportionment and instalment rules have nothing to exercise in Phase 0, because no `assoc` or `sales` code exists yet. The gate stays relevant to them only because the journal line dump added in item 2 will later need a Fund column.

---

## Ledger review: addressed / not addressed (harness revision 2, 2026-11-06)

Commits `4f17d3f`, `0a412a5`, `bbce6c1` and `820114b` on `spike/golden-master-harness`. The proof is in `PHASE-0-harness-proof.md`, "Revision 2".

**Updated for harness revision 3** (commits `dde72a4` to `676528b`, proof "Revision 3"). The rows changed by revision 3 say so.

| Review item | State | How |
|---|---|---|
| §5.1 Seed once with baseline code; candidates restore, migrate, exercise | **Addressed** | `--save-seed` / `--from-seed` (Extended JSON dump plus harness state). A restored run on unchanged code is byte-identical to a fresh one. The rule "no seed or scenario change in the same commit as product code" is written in `seed-store.ts` and the proof document. |
| §5.2 Journal line dump, every Owner's ledger, health check | **Addressed** | `04-trial-balance/journal-lines.json` (dimensions as natural keys), six Owner ledgers, `books-health-check.json`. The Company Person's ledger doesn't exist until step 5. |
| §5.3 Change of Owner on two Units, earlier-period invoice paid after the change | **Addressed** | Hodan Towers 201 and Bakara Plaza G02, from 1 Feb, through `POST /units/:unitId/ownerships`. February invoices paid after the change (P09, P19). March Owner Invoices check "held on the 1st". The different fee type on A and B wasn't done: fees belong to the Unit (`unitId @unique`). |
| §5.4 Fee variety | **Addressed** (revision 3) | Done in revision 2: `additionalFees` with 7.335 (P14), an owned Unit with no fee settings (G04, P18), a FIXED fee paid in two parts (P20, P21). Revision 3 adds a soft-deleted `UnitFeeSettings` through a seed edit the user approved: Waberi Heights 305, Khadija's, PERCENTAGE 10 with `isDeleted: true`. It is paid online (W03, fee 0). Fault F4 ("the deleted row is picked up") is caught by 7 files. |
| §5.5 Management Charge rate variety, Owner Invoices as an output | **Addressed** (revision 3) | Done in revision 2: override 55 and override 0; drafts for every Owner, preview, generate and detail for March. Revision 3 adds a Unit with no `unitTypeId` (seed edit, Waberi Heights 306, rate source `NONE`). Generate skips Khadija (`MISSING_RATES`), and her Owner Invoice is created by hand. Revision 3 also cancels a balance-paid Owner Invoice payment (Abdirahman's January one, `owner-invoice-payment-cancel.json`). |
| §5.6 Payments on every Owner and a Company-owned Unit | **Addressed** | P13–P18 (G03 is the Company's own). |
| §5.7 `fixPaymentSplit` and a deposit settlement with damage | **Addressed** | P22 (re-split of P06); P23 lease termination with 400 to unpaid rent, 150 damages and 50 cleaning. |
| §5.8 Step 9 shim responses | **Addressed** | Unit list and detail, fee settings, unit assignment, owner units and summary, the unit-assignment list. |
| §5.9 An occupancy read that doesn't heal itself | **Addressed** | `GET /owners/:ownerId` for every Owner, before any reconcile (stored `Ownership.occupancyType`). Every unit endpoint recomputes `status` from leases, so the stored `Unit.status` has no endpoint that shows it raw. |
| §5.10 / §2 R1 by creation ordinal; R3/R4 assert order | **Addressed** | `canonical.ts`, with tests. A hook that inserts into an existing collection fails the run unless that collection is allowed. |
| §2 R2 only on harness-written stamps | **Addressed** | Stamps before the frozen instant stay raw. |
| §2 "limit above the row count at the rehearsal" | Noted | The invoice list uses `limit=100` against 33 rows (revision 3). To be re-checked for the snapshot scenario. The new Cash & Bank output shows each account's latest 50 movements (the handler's own `take`), ordered by `createdAt` alone. That is unique in the harness, but could tie at the rehearsal. |
| §3 Stream table naming the `randomInt` callers | **Partly** (revision 3) | The proof's Revision 3 names the callers found so far, per stream. Revision 3 adds a fourth stream, `randomBytes`, used only around the WaafiPay settings save (control C3b). The `Math.random` caller added by revision 3's scenario is `initiatePurchase`. A full static list is still to write. |
| §1.3 item 9: payment cancel and refund | **Addressed** (revision 3) | Cancel by Reversal of P16, plus three refused cases (C01 to C04). A partial WaafiPay refund through the admin endpoint (R01), and the refund again (R02). Effects are in payments, invoices-after, Owner ledgers, journal lines, both trial balances, the health check and the new `cash-and-bank.json`. Fault F1 (the refund takes the wrong amount out of Cash & Bank) is caught. |
| §1.3 item 10: the owner portal (`getPropertyOwnerFinancials`) | **Not done** | Not in the brief for revision 3. |
| §1.3 item 11: WaafiPay `finalizeWaafiPayTransaction` | **Addressed** (revision 3) | Simulated provider (control C5: no network). Real handlers: settings save, initiate, the signed authorization webhook (allocates), the same event again, the same approval under a new event id, an immediate-success initiate, and transaction status. Faults F2 (wrong invoice) and F5 (duplicate payment on re-delivery) are caught. |
| §1.3 item 12: manual `createInvoice`, back rent and arrears on bulk, utility-only invoices | **Addressed except utility-only** (revision 3) | A manual invoice with rent and deposit for 305, and the same period again (409). Back rent: the lease on 306 backdated to 1 Jan shows `HAS_ARREARS` in the preview (`arrearsLeaseCount` is no longer 0), bulk generates one invoice for Jan, Feb, Mar and the deposit, and P24 pays it. Fault F3 (back rent attributed by period) is caught. A utility-only invoice is not done. |
| Diff readability: R1 shifts on one extra document | **Addressed** (revision 3) | `manifest.json` records document counts for every collection the outputs reference. `compare` prints `NOTE: document count changed: …` (explanation only; the exit code is unchanged). Shown on faults F4 and F5. |
| Cash & Bank as an output | **Addressed** (revision 3) | `04-trial-balance/cash-and-bank.json` (balances and latest movements). Before it, a wrong refund amount out of Cash & Bank was visible in the health check only. |
| Verdict check | — | The mutation "rent to the wrong Owner" leaves both trial balances identical, and it is now caught by journal lines and four Owner ledgers (the proof, R2.3). The one-cent mutation is still caught. |
