# Brief 9 — B1 report: handover money (D7, D8, R6-LR-I-1)

**Branch:** `spike/b9-b1-handover-money`, from `spike/three-lines-integration` @ `9fad621`, worktree `C:\dev\sukaan-wt\b9-b1`.
**Commit:** see "Gates" below (one commit, pushed).
**mongod:** 127.0.0.1:27170, dbpath `C:\dev\sukaan-wt\.mongo-b9-b1`, synthetic data only, stopped at the end.
**Subagents:** none.

**Interrupted.** The session that ran this section stopped at about 11:30, with the work written and tsc clean but nothing committed. It resumed at 12:57 on the orchestrator's message. The worktree was intact. The check worktree `b9-b1-check` had a zeroed index and leftover merge state; I reset it to `9fad621` (`merge --abort`, `reset --hard`, `clean`: it is my throwaway, so no shared state is involved) and re-installed its `node_modules` with `npm ci` (no junction).

---

## 0. A finding on the base before any change: the handover mongo suite was 14/14 red at `9fad621`

`src/areas/core/unit-handover.mongo.test.ts` failed **all 14 tests** on the integration base, on a live mongod. G's `Deal` model now requires `listingId`, `offerPriceMinor`, `currency` and `stateChangedAt`, and I's fixture `closedDeal` still wrote the Brief 8 shape (`PrismaClientValidationError: Argument listingId is missing`). The gate did not catch it because the mongo-gated files are skipped without `TIER2_INDEX_TEST_URL` (A2's E-7 and A3's 20/23 are the same pattern). This is a test fixture repair only (a `dealData` helper), with no code change: 14/14 pass after it. **So every "D1–D6 fixed" claim since the integration had no running test behind it until this repair.** They all pass again now.

---

## 1. Defects closed, each with its fail-then-pass test

Every test is mongo-backed, in `src/areas/core/unit-handover.mongo.test.ts`, run on my live mongod (`TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27170/?replicaSet=rs0&directConnection=true`). "Parent" means the tree at `9fad621` plus only the fixture repair and the new tests, before any code change.

| # | Defect | Test (`it(...)` name) | On the parent | After |
|---|---|---|---|---|
| D7a | An unposted pre-transfer Invoice passes the handover guard | `B9 D7 (guard): refuses while a pre-transfer Invoice has no active Journal Entry after the Books Start Date` | **FAIL**: `AssertionError: promise resolved "{ …(8) }" instead of rejecting` (the handover went through: `ownership.began` = buyer, 10000) | pass: `RENT_NOT_POSTED_BEFORE_TRANSFER`, three Invoices listed, nothing written |
| D7b | The books catch-up heals a pre-transfer Invoice onto the buyer's 2110 | `B9 D7 (catch-up): an Invoice paid under the seller but never posted is healed onto the SELLER's 2110 …` | **FAIL**: `expected [ '6aeedee2…4472' ] to deeply equal [ '6aeedee2…4470' ]` (the entry's Owner was the buyer, `…72`; the seller is `…70`) | pass: the entry's only Owner is the seller |
| D7c | A pre-transfer Payment with **no** Owner Ledger row is re-split onto the buyer (the "Payments with no Owner Ledger rows" half of D7: D2's guard returned early when it found no row) | `B9 D7 (re-split): a pre-transfer Payment with NO Owner Ledger row cannot be re-split onto the buyer …` | **FAIL**: `promise resolved "{ …(3) }" instead of rejecting` (`split.RENT: 500`, posted to the live Owner) | pass: refused, the buyer's balance is 0 |
| D1-standing | An Invoice raised later for a pre-handover period posts to the buyer, and its Payment credits the buyer | `B9 D1 standing check: an Invoice raised AFTER the handover for a pre-handover period posts to the seller, and a Payment on it is refused` | **FAIL**: `expected [ '6aeedefd…44b7' ] to deeply equal [ '6aeedefd…44b5' ]` (posted to the buyer) | pass: posted to the seller; the Payment is refused; the buyer's balance is 0 |
| Owner Charge | A pre-handover repair recorded after the handover is charged to the buyer | `B9 Owner Charge: a repair dated before the handover, recorded after it, is not charged to the buyer` | **FAIL**: `promise resolved "{ reversed: +0, posted: 1 }" instead of rejecting` | pass: refused; a repair dated after the transfer still charges the buyer (−40) |
| D8a | Joint ownership switched on with no `residualShareHolder` | `B9 D8: joint ownership without a recorded residualShareHolder is refused, and nothing is written` | **FAIL**: resolved (6667/3333 written with no holder) | pass: `RESIDUAL_HOLDER_REQUIRED`, nothing written |
| D8b | A share set not computed by largest remainder is accepted | `B9 D8: a share set not computed by largest remainder (ties to the designated holder) is refused` | **FAIL**: resolved (3334/3333/3333 accepted with Deka designated, Cabdi holding the extra point) | pass: `SHARES_NOT_LARGEST_REMAINDER` for both the wrong split and bare basis points; nothing written |
| D8c | The holder carries the leftover point and it is recorded on every Ownership of the set | `B9 D8: three siblings by parts 1:1:1 with a designated holder …` | **FAIL**: `OwnershipTransferRefused: Each Owner's Share is a whole number of basis points` (parts not understood) | pass: [3333, 3334, 3333], `residualShareHolder` = Deka and `ownerShareParts` = 1 on all three rows, all four fields hidden from a whole-record read |
| D8d | The designated-holder rule shares no code path with the levy rotation | `src/areas/core/ownership-shares.test.ts` (6 tests, pure) | **FAIL**: `Cannot find module '@/areas/core/ownership-shares'` | pass, 6/6 (including a static check that neither file imports the other, and that the Ownership writer imports only the standing rule) |
| R6-LR-I-1 | The handover does not disclose an active lease with a held deposit | `B9 R6-LR-I-1: an active lease with a held deposit is disclosed at the handover and recorded on its Unit Events, with no tenant identity` | **FAIL**: `expected undefined to deeply equal { tenancy: …, disclosedTo: … }` | pass: on the response and in `context.disclosure` of all three handover Unit Events; no tenant id or name in it |

**Whole file after the change:** 23/23 on the live mongod, plus `ownership-shares.test.ts` 6/6.

### How each was fixed

**One core read for all of D7, D1-standing and the Owner Charge.** New `src/areas/core/ownership-handover.ts`:
- `handoverAfterDay(db, {companyId, unitId, day})`: the first Ownership of the Unit that began by handover strictly after `day` (a business day, ledger review D6), read from its `OWNERSHIP_BEGAN` event's `context.handover` (I's `ownershipHandover`);
- `dayOwnerAcrossHandover(...)`: null when there is no such handover; otherwise the handover, and the `ownerId` of the one whole Ownership covering `day`, by `ownership-period.ts`'s own `ownershipsHeldOn` (the WHOLE_PERIOD rule when `day` is a period's first day, ADR-046 M6-Q3). Null `ownerId` when it is not exactly one whole Ownership; callers then refuse.

Core, read-only, imports no Module. **Every check is scoped to "a handover lies between the day and now",** so a Unit whose Owner changed the old way behaves exactly as today. The golden master has no handover, so it cannot move, and it did not (Gates).

| Fix | Where | What |
|---|---|---|
| D7a | `src/areas/pm/unit-handover.ts` `ownerChangeBlockers` + listener | New `notPostedBeforeTransfer`: a live Invoice for a period before the transfer day, dated on or after the Books Start Date, with something to post, and no active INVOICE entry. Refused with `RENT_NOT_POSTED_BEFORE_TRANSFER`. "Has an open PostingFailure" folds into this: PostingFailure rows are never closed, so the honest test is "no active entry". With no Books Start Date nothing posts, nothing is checked, and the catch-up fix below covers the later switch-on. |
| D7b | `src/services/books/books-catch-up.service.ts:187` | `ownerId: await invoiceOwnerForPosting(tx, companyId, invoice)` instead of `findActiveUnitOwnerId`. Reads core through books. **No pm import** (the `findActiveUnitOwnerId` import is gone from the catch-up). |
| D7b, D1-standing | `src/services/books/rent-postings.service.ts` | New `invoiceOwnerForPosting`: the live Owner as today, unless a handover lies after the Invoice period's first business day; then the Owner who held that day, or a refusal if that is not one whole Ownership. Used by `syncInvoiceBooks` (first posting and heal) and by the catch-up, so **one rule** decides an unposted Invoice's Owner. An Invoice already posted keeps its side and Owner, as before. |
| D1-standing (payment) | same file, `recordPaymentInBooks` | New `assertInvoiceRentGoesToLiveOwner`: rent on an Invoice of a pre-handover period is refused when the period's Owner is not the live Owner (whom `postOwnerRentCollection` would credit). This sits beside I's D3 check (no-Invoice payments). |
| D7c | `src/areas/pm/unit-handover.ts` `assertResplitKeepsOwner` | When the Payment has no RENT_INCOME row, use its Invoice period's Owner across the handover; refuse unless that is the live Owner. |
| Owner Charge | `src/services/owner-charge.service.ts` `syncExpenseOwnerCharge` | A **new** charge to the live Owner (not one kept on its first Owner by `decideOwnerChargeSync`) is refused when a handover lies after the Expense's date (`expenseDate ?? createdAt`, the date books uses). The date is read from the Expense row, so no caller changed. |
| D8 | `src/areas/core/ownership-shares.ts` (new), `ownership.service.ts` `transferOwnership` | See section 2. |
| R6-LR-I-1 | `src/areas/pm/tenancy-encumbrance.ts`, `src/areas/core/unit-handover.ts`, `UnitHandover.Routes.ts` | See section 3. |
| R6-I-2 | `ownership.service.ts` | `BUYER_HAS_NO_OWNER_LOGIN` is labelled as a temporary gate in the code, the message ("Temporary gate (R6-I-2): …") and `details.temporaryGate`. |

**Why heal to the seller rather than refuse (D7b, D1-standing).** The catch-up heals history. Under the D7a guard, every pre-transfer Invoice was paid before the handover, and its Payment's Owner Ledger rows name the seller; the Payment's catch-up entry is built from those rows (`collectionOf`). Healing the Invoice to the seller makes the per-Owner 2110 balance. Healing it to the buyer is exactly the mismatch the ledger review described. A refusal would leave the Invoice unposted forever, raising an M4 alarm on every run. The *payment* on a late Invoice is refused instead of credited to the seller, because crediting the seller would change pm's `postOwnerRentCollection`, which is the Phase 1 row-9 fix.

---

## 2. D8 (R6-C-1): joint ownership needs a recorded holder and a largest-remainder share set

- **New fields on Ownership**, at the end of the model in a `// ----- brief 9 B1 -----` block:
  - `residualShareHolder String? @db.ObjectId`: the designated Person, the same on every Ownership of the set;
  - `ownerShareParts Int?`: the parts the share was computed from.
  - **Choice, stated:** they go on Ownership (as the contract offered), and I recorded the parts as well, because a holder without the parts does not let anyone reproduce the set ("the difference between a share set that can be reproduced and one that depends on the arithmetic of whoever created it").
- **Hidden in place:** `FROZEN_RESPONSE_OMIT.ownership` is now `{ personId, ownerShare, residualShareHolder, ownerShareParts }`. There is one key, with no second one. The test proves all four are absent from a whole-record read.
- **Written:** only by `transferOwnership`, explicitly `null` for a sole buyer (the contract's Prisma-on-MongoDB rule). `openOwnership` (PM's path) is not touched, so PM's documents gain no field and the golden master stays identical. **A reader must therefore query `OR: [{ residualShareHolder: null }, { residualShareHolder: { isSet: false } }]`.**
- **Rules** (`transferOwnership` → `buyerShares`; before anything is written):
  - one buyer: 10000, both fields null;
  - two or more buyers:
    - no `residualShareHolder` → `RESIDUAL_HOLDER_REQUIRED`;
    - a holder who is not a buyer → `RESIDUAL_HOLDER_NOT_A_BUYER`;
    - any buyer without whole `parts` ≥ 1 → `SHARES_NOT_LARGEST_REMAINDER`. A set given only in basis points cannot be checked, because any basis-point set is trivially its own exact split;
    - a given `ownerShare` that differs from the computed one → `SHARES_NOT_LARGEST_REMAINDER`, with the expected set in `details`.
- **The tie-break is a separate function.** `standingSharesWithDesignatedHolder` (`src/areas/core/ownership-shares.ts`) is pure BigInt, and core. It takes floors, then gives the leftover basis points to the largest remainders, ties to the holder first, then by Person id. It does not import `apportion.ts`, and `apportion.ts` does not import it. A test enforces both, and also that the Ownership writer imports only the standing rule. `apportion.ts` itself is unchanged except its header comment, which said "the thirds note in ADR-004 names this same method". ADR-004's amendment withdrew that, so the comment now points at the separate rule.
- **The API:** `POST /units/:unitId/handover` accepts `buyers[].parts`, an optional `buyers[].ownerShare`, and `residualShareHolder`. I's existing test 8 now sends `parts 2:1` with a holder, and still stores 6667/3333.

## 3. R6-LR-I-1: the disclosure at handover

- **pm reader:** `readTenancyDisclosure(db, {companyId, unitId})` in `src/areas/pm/tenancy-encumbrance.ts` returns `{ subjectToTenancy, depositHeld, leaseEndsOn }`.
  - It uses the same active-lease rule as `readTenancyEncumbrance`.
  - "Held" is pm's own `securityDepositHeld` (> 0), with no second implementation. To read inside the handover's transaction, `securityDepositHeld` and `chargeSplitsForPayments` gained an optional trailing `db` argument, defaulting to the app client. Existing callers are unchanged.
  - The reader returns no tenant, no amount, no rent and no arrears.
- **Composition root:** `UnitHandover.Routes.ts` passes it as `tenancyDisclosure`, a new optional port. Core imports no Module.
- **Recorded:** core builds `disclosure = { tenancy, disclosedTo: { sellers: [Person ids of the Ownerships being ended], buyers: [...] } }`. It puts it in `context.disclosure` of every Unit Event of the handover and in the response. If the port is absent, it records "nothing known" (false/false/null) rather than skipping the record.
- I's test 1 now expects `context` to include the disclosure (`depositHeld: false`: no deposit was paid on its Lease).

---

## 4. Every money path this touches (for the ledger re-review)

| Path | File:function | Change | Behaviour without a handover |
|---|---|---|---|
| Invoice first posting / heal | `rent-postings.service.ts` `syncInvoiceBooks` → `invoiceOwnerForPosting` | the Owner of an **unposted** Invoice across a handover = the period's Owner | unchanged (`findActiveUnitOwnerId`) |
| Books catch-up, Invoices | `books-catch-up.service.ts` `findPending` (`:187`) → `invoiceOwnerForPosting` | same | unchanged |
| Rent Payment with an Invoice | `rent-postings.service.ts` `recordPaymentInBooks` → `assertInvoiceRentGoesToLiveOwner` | refuses rent on a pre-handover period's Invoice when that Owner is not the live one | unchanged (no read beyond one Ownership query) |
| Payment re-split | `pm/unit-handover.ts` `assertResplitKeepsOwner` (called by `payment-split.service.ts` `fixPaymentSplit`) | refuses when no Owner Ledger row exists and the period's Owner across a handover is not the live one | unchanged |
| Expense Owner Charge | `owner-charge.service.ts` `syncExpenseOwnerCharge` → `assertChargeAfterHandover` | refuses a new charge dated before a handover | unchanged |
| Handover guard | `pm/unit-handover.ts` `ownerChangeBlockers` / `beforeOwnershipChange` | `RENT_NOT_POSTED_BEFORE_TRANSFER` | n/a (handover only) |
| Owner's Share set | `core/ownership.service.ts` `transferOwnership` / `buyerShares`, `core/ownership-shares.ts` | D8 refusals and computation | n/a (handover only) |
| Deposit held (read-only) | `deposit-settlement.service.ts` `securityDepositHeld`, `payment-allocation.service.ts` `chargeSplitsForPayments` | optional `db` argument | identical (default client) |

**Not touched:** `postOwnerRentCollection`, `reverseOwnerRentCollection`, every posting plan, every Owner Ledger writer, `apportion.ts`'s code, and `ownersForPeriod`.

## 5. What I did not close, precisely

- **Supply usage charged to the Owner** (`src/services/stock/supply-usage.service.ts:113-115`, stock area) resolves the live Owner at `usedAt`, which is the same class as the Owner Charge gap. I found it while tracing the Owner Charge. It is not fixed: no stock-area test fixture exists for it in the time, and the brief named only the Expense path. The fix is one call to `dayOwnerAcrossHandover(…, businessDay(input.usedAt))` and a refusal before `postOwnerLedgerEntry`. **Round 7 candidate R7-B1-3** (money).
- **D1's standing check refuses the money, not the Invoice.** An Invoice for a pre-handover period can still be *created* after the handover (manual creation, bulk back rent, a back-dated Lease: pm has several creation paths and they are not mine). Its rent posts to the seller, and any Payment on it is refused. No money reaches the buyer; staff see the refusal at payment time and record a correction. Refusing at creation would mean editing every pm creation path.
- **The move-out damage deduction** stays with the Owner at move-out (R6-LR-I-1 (a), approved). Unchanged; now disclosed.
- **Pre-Books-Start Invoices** never post (they are in the Opening Balances) and are not checked.

## RUN-DECISIONS

1. **Joint buyers must give `parts`; bare basis points are refused** (`SHARES_NOT_LARGEST_REMAINDER`). The other option, taking the basis points as their own parts, would accept 3334/3333/3333 with the holder recorded as a 3333 sibling, which is a record that contradicts itself. This is the stricter and smaller of the two (no inference).
2. **Ties beyond the holder go by Person id, ascending.** This only arises with two or more leftover points among four or more tied Owners (six equal siblings: 4 leftovers). ADR-004 names one holder per set, so the rest needs a reproducible order.
3. **`ownerShareParts` is recorded beside `residualShareHolder`**, so the set is reproducible from the record.
4. **Unposted pre-handover Invoices heal to the period's Owner; late pre-handover rent Payments and Owner Charges are refused** (the round 6 policy (7) for late pre-transfer paths). Section 1 gives the reasoning.
5. **The period's Owner is taken WHOLE_PERIOD** (the Owner on the period's first business day), because pm has no Mandate and ADR-046 M6-Q3's default applies.
6. **The disclosure reader also returns `subjectToTenancy`**, beyond the contract's `{ depositHeld, leaseEndsOn }`. Without it, `leaseEndsOn: null` cannot tell "open-ended" from "no tenancy". It is a boolean, with no identity.
7. **The disclosure is recorded even when there is nothing to disclose** (false/false/null), so the record proves the check ran.
8. **One commit for the whole section**, not one per defect: each defect has its own named test with parent output above, and a golden-master run per commit took ~10 minutes under load.

## Round 7 candidates

- **R7-B1-1 (user-visible).** A handed-over Unit now refuses three more late pre-transfer paths: rent on a pre-handover Invoice, a re-split of a pre-handover Payment with no Owner Ledger row, and an Owner Charge for an Expense dated before the handover. Staff will meet these and need a "correction to the previous Owner" path, which is not built (ADR-046 M6-Q2's correction). This is the same posture round 6 approved for D2/D3, now wider.
- **R7-B1-2 (money, ADR-004).** Owner's Share ties among four or more Owners after the holder (RUN-DECISION 2): confirm that Person-id order is acceptable, or record a second designated holder.
- **R7-B1-3 (money).** The supply-usage Owner Charge gap (section 5).
- **R7-B1-4 (user-visible, R6-LR-I-1's "at closing").** The disclosure is recorded at the **handover**, which is when the Ownership changes. The round 6 text says "at closing", which is SA's Deal transition, and the Deal close records nothing. If the owner wants it on the Deal's record too, SA's close would call the same pm reader through `Sales.Routes.ts`, as R6-F-1 does.

## Where the brief or contract is wrong

1. **"Six of eight are fixed"** (Brief 9 B). At the integration base, the tests behind those six did not run. The handover mongo suite was 14/14 red on a fixture drift (section 0). The fixes were present, but nothing proved them between integration and now.
2. **"Has an open PostingFailure"** (the ledger review's D7 fix, carried into the brief). PostingFailure has no open/closed state (`schema.prisma` model PostingFailure: no status field), so "open" is not checkable. "No active INVOICE entry" is the equivalent test, and it is what I built.
3. **D7 as written covers Invoices only.** Its other half, "the guard ignores Payments that have no Owner Ledger rows", is not reachable through the handover guard at all. It was reachable through D2's re-split guard, which returned early when no row existed. I closed it there (D7c), not in the guard.
4. **The contract's reader shape `{ depositHeld, leaseEndsOn }`** is ambiguous without a tenancy flag (RUN-DECISION 6).
5. **"The catch-up fix … read core (`ownersForPeriod` …)".** `ownersForPeriod` answers by Person (`personId`), but the books post by login (`ownerId`). The lookup that serves the books is core's `ownershipsHeldOn`, from the same file and with the same day test, mapped to `ownerId`. `ownersForPeriod` is unchanged.

## Requests from AS

`docs/briefs/b9/AS-report.md` did not exist when I checked (twice, the second time before committing). **No `ownersForPeriod` signature change was requested, and none was made.** `ownership-period.ts` is untouched.

## Gates

**Commit `e006b52`**, pushed (`git push -u origin spike/b9-b1-handover-money`, a new branch with upstream set, per the orchestrator's note on the rebuilt config).

| Gate | Result |
|---|---|
| Golden master (`GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts`, `--from-seed t2-seed` copied from three-base, my mongod 27170, db `gm_b9b1c`, slot 1, released) vs `three-base/golden-master-out/base-steps` | **31/31 identical**, compare exit 0. The run was on the exact tree committed, and its log confirms the seed and the hook. **Output 04 (trial balance, journal lines, cash and bank) is byte-identical.** The first attempt (`b1-c1`) died in `prisma db push` with `DatabaseDropPending` (load) and produced no output; it was re-run. |
| Architecture test, own tree | 82/82 (+ `ownership-single-writer` 4/4; it timed out once at 6.2 s under load in the combined run and passes alone, as I's report also saw) |
| Architecture test vs GU's tip `efc3d41` (`spike/b9-gu-guards`), check-without-merge in my throwaway `b9-b1-check`: `merge --no-commit --no-ff`, apply my diff, test, `merge --abort` | **97/97** (4 files). The merge was clean. The check worktree is back at `9fad621` and clean. |
| tsc --noEmit | clean |
| vitest (full) | 1,266 passed, 76 skipped (mongo-gated), 0 failed |
| Mongo, live mongod 27170 | `unit-handover.mongo.test.ts` **23/23** (14 existing + 9 new); `ownership-shares.test.ts` 6/6 |

My mongod is stopped. No slot is held. Nothing was stashed, force-pushed, deleted or merged into another branch. No new file needs a `code-area-map.ts` line: all three are under `src/areas/core/**`.

## Summary

1. The handover mongo suite was 14/14 red at the base (`9fad621`) because of a Deal fixture drift. The gate skips mongo tests, so I's D1–D6 had no running proof. It is repaired, and all 14 pass.
2. **D7 is closed on all three paths:** the handover guard (`RENT_NOT_POSTED_BEFORE_TRANSFER`), the catch-up at `:187`, and the no-Owner-Ledger re-split. Each failed on the parent and passes now.
3. The catch-up and `syncInvoiceBooks` now share one rule, `invoiceOwnerForPosting`. It reads core's new `ownership-handover.ts` and does not import pm.
4. **D1's standing check is closed at the money:** a late pre-handover Invoice posts to the seller, and a Payment on it is refused. The Invoice itself can still be created.
5. **The Expense Owner Charge gap is closed.** The sibling supply-usage gap is found but not fixed (R7-B1-3).
6. **D8:** joint ownership is refused without a recorded `residualShareHolder`, or with shares that are not the largest-remainder split of `parts`. Both new fields are at the end of Ownership and hidden in the one `ownership` omit key.
7. The designated-holder rule is `core/ownership-shares.ts`, a separate function from `apportion.ts`. A test enforces that the two never import each other.
8. **R6-LR-I-1:** pm's `readTenancyDisclosure` (with no identity) passes through `UnitHandover.Routes.ts` and is recorded in `context.disclosure` on the handover's Unit Events and the response. R6-I-2 is labelled as a temporary gate.
9. **Golden master 31/31 identical, with output 04 unmoved.** The architecture test is 82/82 on my tree and 97/97 against GU's tip. vitest has 1,266 passing, and tsc is clean.
10. AS sent no `ownersForPeriod` request, and `ownership-period.ts` is untouched. There are four round 7 candidates and five brief errors listed above.
