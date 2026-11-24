# Ledger review: Brief 8 section I, the unit handover

**Reviewed:** `sukaan-api` `spike/b8-i-unit-handover` @ `83201f1`, against `spike/three-lines-base` (`9043585`).
**Reviewer:** ledger agent. I am read-only on every repo, and this review does not reproduce I's own work.
**Read first:** CONTEXT.md, every ADR (ADR-004, ADR-009, ADR-010, ADR-025, ADR-045 and ADR-046 in detail), `docs/known-bugs-phase0.md` rows 7, 9 and 10, `docs/findings/M6-M10-owner-money-defects.md`, BRIEF-8 section I, and `docs/briefs/b8/I-report.md`.

**Probe environment.**
- I used my own worktree `C:\dev\sukaan-wt\ledger-i`, detached at `83201f1`, with `npm ci` and `prisma generate`.
- I used my own mongod, a single-node replica set on 127.0.0.1:27150 with dbpath `C:\dev\sukaan-wt\.mongo-b8-ledger`. It is now stopped.
- The probes were one untracked test file, `src/areas/core/zz-ledger-review-i.mongo.test.ts`. They used synthetic data only, in database `ledger_review_i`, which was dropped afterwards.
- The file has been deleted from the worktree, and `git status` is clean. A copy for re-running is at `C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\74a5b042-9b49-4c29-9f53-0886f3191cb9\scratchpad\zz-ledger-review-i.mongo.test.ts`.
- No golden-master run was made, so no slot was taken.

**I's own tests on my mongod:** `src/areas/core/unit-handover.mongo.test.ts`, **8/8 pass**.
**NOT VERIFIED by me:** I did not re-run these, and I take them from I's report:
- the golden master (31/31);
- the architecture test (55/55);
- full vitest;
- tsc.

## Verdicts

| Q | Subject | Verdict |
|---|---|---|
| 1 | Attribution across the transfer date | **REJECT** (defects D1, D2, D4 and D5; the deposit part is acceptable) |
| 2 | Is the guard complete? | **REJECT** (D1, D2, D3, D6 and D7) |
| 3 | Postings, and the balances of both Owners | **ACCEPT** |
| 4 | Byte-identical rows, and caches pointing at the wrong Owner | **ACCEPT WITH CONDITIONS** (D4) |
| 5 | Joint buyers into an association, shares summing to 10000 | **ACCEPT WITH CONDITIONS** (D5 and D8) |

Most of the defects are not in I's code. They are pm's live-owner lookups (known-bugs row 9), which the handover makes reachable. I chose a guard over fixing pm, which is the right call for Phase 0. But the guard is a one-time check at the moment of the handover. Every path below runs **after** it and re-resolves the Owner live. So "every payment after the handover is for a period the buyer owns" (I-report, "What the handover does about it") is not true.

---

## Q1. Attribution across the transfer date: REJECT

**I's March/April test (test 2) passes, but it proves less than it claims.**
- It calls `postOwnerRentCollection` directly (`unit-handover.mongo.test.ts:204` and `:211`). It does not go through `recordPaymentInBooks` (`rent-postings.service.ts:186-255`).
- Its Invoices are raw `db.invoice.create` rows with no Journal Entry. So it never exercises the Invoice side of 2110, or the Payment's 2110, 2100 and 4100 lines.
- The function is the real one, and the outcome is right for the case tested: March paid before the handover goes to the seller, and April after it goes to the buyer.
- "Through pm's REAL collection code" is true only of the Owner Ledger half.

**The cases I tried:**

| Case | Result | Evidence |
|---|---|---|
| Part payment of a pre-transfer Invoice | **Correct.** Refused with `RENT_OPEN_BEFORE_TRANSFER`. | I's test 3, which passes; guard `pm/unit-handover.ts:53` |
| A payment collected after the transfer for a pre-transfer period | **Misattributed to the buyer** on three paths. | D1, D2 and D3 below (probes P-B and P-D, and code) |
| Management Charge | **Correct.** | The generator and manual creation bill the Owner who held the Unit on the 1st, by date, not by `isActive` (`owner-invoice.service.ts:225-260`, `:383-391`). A mid-March transfer leaves March with the seller and April with the buyer. The guard refuses when charges already exist for later periods (`pm/unit-handover.ts:55-58`). |
| Mid-month transfer | **Correct under WHOLE_PERIOD**, except for D6. | A period starting before the transfer date is the seller's, if it was paid before the handover. If it is open, the handover is refused. This matches ADR-046 M6-Q3 and `ownersForPeriod` (test 2's straddle case). |
| Security deposit | **Acceptable, with one policy gap.** | See below. |

**The security deposit.**
- The deposit liability is the **Company's**, held for the Tenant. It is posted to `SECURITY_DEPOSITS_HELD` with **no Owner dimension** (`rent-posting-plans.ts:72`, `:116`, `:218`, `:237`).
- So a sale does not move it, and nothing needs to be posted. The Lease, and the deposit on it, run on unchanged. The liability does not pass to the buyer, and it shouldn't: it never belonged to the seller.
- The policy gap is the **damage deduction at move-out**. It is credited to whoever is the active Owner at move-out (`rent-postings.service.ts:441`, `findActiveUnitOwnerId`). Damage done during the seller's tenure therefore pays the buyer.
- ADR-046 does not decide this. It is a Round 6 policy question, not an I defect.

## Q2. The guard: REJECT

The guard (`pm/unit-handover.ts:39-64`) reads only Invoices and OwnerInvoiceLines that exist at the moment of the handover. These paths still misattribute money:

- **D1: rent never invoiced before the transfer (probe P-B, confirmed).**
  - March had no Invoice, so the guard saw nothing open, and the handover went through.
  - A March Invoice issued afterwards posted its 2110 credit to the **buyer**. `syncInvoiceBooks` uses `findActiveUnitOwnerId` when the Invoice has no posted entry yet (`rent-postings.service.ts:107-110`).
  - Its payment credited the **buyer** with 500.
  - Bulk generation produces exactly this case. It offers unbilled past periods as back rent on the current Invoice: `bulk-invoice-generate.service.ts:350-417` (unpaid RentSchedule rows with no covering Invoice, and lease periods with no Invoice), and `:761-790` (one Invoice with BACK_RENT lines).
  - Manual Invoice creation also accepts any `periodStartDate` (`InvoiceController.ts:453`, `:468`).
  - Probe output: `{"handover":"HANDED_OVER","invoiceOwnerLines":[{"owner":"buyer","credit":500}],"rent":[{"ownerId":"buyer","amount":500}]}`.
- **D2: re-splitting a pre-transfer Payment after the handover moves the seller's rent to the buyer (probe P-D, confirmed).**
  - `fixPaymentSplit` soft-deletes the seller's RENT_INCOME row and re-posts it to the live Owner (`payment-split.service.ts:157-167`).
  - Result: seller balance 500 → **0**, buyer 0 → **500**, for March rent paid on 10 March.
  - Probe output: `{"rent":[{"ownerId":"seller","isDeleted":true},{"ownerId":"buyer","isDeleted":false}],"sellerBal":0,"buyerBal":500}`.
  - The same live lookup is in the books catch-up (`books-catch-up.service.ts:187`). Through it, an Invoice that was paid before the handover but whose entry failed to post (an M4 PostingFailure) is healed onto the buyer's 2110. The seller's Payment released the seller's 2110, so the per-Owner 2110 split goes wrong. I found this by reading the code and did not probe it.
- **D3: a payment with no Invoice (code only, not probed).**
  - `POST /payments` takes `invoiceId` as optional and stores the caller's `paymentMonth` (`PaymentController.ts:530`, `:542-544`).
  - With a unit and a rent allocation, `recordPaymentInBooks` credits the active Owner (`rent-postings.service.ts:208-219`).
  - A tenant paying "March arrears" after an April handover, with no Invoice, credits the buyer. No guard can see this, because no document exists at the time of the handover.
- **Owner Ledger transactions: partly a gap (code only).**
  - Owner Charges for Expenses resolve the active Owner when the expense is **created**, with no date input (`owner-charge.service.ts:68-71`). Edits keep the original Owner (`owner-ledger-rules.ts:63-66`).
  - So a pre-transfer repair recorded after the handover is charged to the buyer.
  - Top-ups and payouts are keyed on `ownerId` only (`owner-postings.service.ts:38-108`) and are unaffected.
- **Owner Invoices: no gap.** See Q1.
- **`owner-postings.service.ts`: no gap.** Every posting takes the `ownerId` explicitly from the Owner Invoice or the payout. None resolves it from the Unit.
- **D6: a business-calendar mismatch in the guard itself (probe P-A, confirmed).**
  - The guard compares raw instants (`pm/unit-handover.ts:53-54`). Invoice periods are stored at process-local midnight, and the stored data is mixed, with Mogadishu midnight at 21:00Z (`utils/business-timezone.ts:4-6`, known-bugs row 7).
  - An **April** Invoice stored at `2025-03-31T21:00Z`, already PAID under the seller, does not count as "issued for a later period". So a transfer dated 1 April is **not** refused as back-dated, and the seller keeps April's 500.
  - Core's `ownersForPeriod` agrees with the guard on the instant, because it gives the period to the seller too. The business answer under WHOLE_PERIOD is the buyer.
  - Probe output: `{"refused":null,"aprilOwnerByCore":"seller","sellerBal":500,"buyerBal":0}`.
  - An open Invoice of this shape is refused with the wrong code (`RENT_OPEN_BEFORE_TRANSFER`), which is safe.
- **D7: the guard ignores Payments that have no Owner Ledger rows (code only).** This is a minor point.
  - A pre-transfer Invoice that was paid but never posted (Books Start, or a PostingFailure) passes the guard.
  - It is then healed onto the buyer by the catch-up described under D2.

## Q3. Postings: ACCEPT

- **The handover writes and changes no money row.** Probe P-I snapshotted every collection before and after. Only `Ownership`, `core_unit_events`, `pm_rental_units` and `sales_inventory_items` changed. These were unchanged: OwnerLedgerTransaction, JournalEntry, JournalLine, Invoice, FinancialPayment, OwnerInvoice and the Cash & Bank accounts.
- **Both Books still balance trivially,** because nothing was posted.
- **The seller's closing balance is untouched** (500 → 500).
- **The buyer's Owner Ledger starts at 0.** Balances are per `ownerId` (`owner-ledger.service.ts:43-55`), and the buyer's User has no rows.
- **The seller stays payable.** The payout list and the payout itself need only a live `PROPERTY_OWNER` User, not an active Ownership (`OwnerFinanceController.ts:40-60`, `:80-84`, `:406-411`).
- **One condition carried into Phase 1, not on I.** The per-Owner 2110 stays as correct as row 9 allows only while D1, D2 and D3 do not occur.
- **ADR-045 and fund rules:** the handover moves no association money and posts nothing to an Association's Book.

## Q4. Byte-identical rows: ACCEPT WITH CONDITIONS

**The byte-identical claim holds.**
- I's test 1 passes on my mongod. Lease, LeaseTenant, Tenant, Invoice, RentSchedule and FinancialPayment are identical in canonical EJSON, and so is the Unit row.
- None of these models carries an Owner id (I checked `schema.prisma`, models Invoice, Lease, FinancialPayment, RentSchedule and Unit). So no Owner id on an Invoice can go stale.
- The Owner of an Invoice lives only on its Journal Entry lines, which are correctly left as issued.

**Defect D4: the owner-occupied sale (probe P-E, confirmed).** One cache now points at the wrong Owner.
- When the seller lives in the Unit, the active Lease is `occupantType: OWNER` with rent 0.
- After the handover, the **buyer's** Ownership is cached `OWNER_OCCUPIED` (`utils/occupancy.ts:45`, through `syncUnitOccupancy`), although the occupant is the seller.
- The Lease runs on with rent 0, so the buyer's Unit is occupied by the previous Owner at no rent, and no Invoice will ever be raised.
- Probe output: `{"handover":"HANDED_OVER","owns":[{"isActive":true,"occupancyType":"OWNER_OCCUPIED"}],"lease":[{"occupantType":"OWNER","rentAmount":0}]}`.

## Q5. Joint buyers into an association: ACCEPT WITH CONDITIONS

**The shares are exact.**
- `transferOwnership` refuses shares that are not integers, or not in the range 1 to 10000, and refuses a total other than exactly 10000 (`SHARES_DO_NOT_SUM`).
- Probe P-H: three buyers at 3333 each are refused, and 3334 + 3333 + 3333 is accepted and stored as `[3334,3333,3333]`, which sums to 10000.
- Test 7 stores 6667 + 3333.
- Caution: the Prisma global `omit` hides `ownerShare` on Ownership unless it is selected (`lib/prisma-client-options.ts:24`). Any reader that sums shares must select the field explicitly.

**Conditions.**
- **D8.** ADR-004 (amendment Q4-11) says whoever switches joint ownership on implements largest-remainder allocation with a recorded designated residual holder (`residualShareHolder`). Section I switches joint ownership on for associations. It records **no** designated holder (P-H: no residual field), and it leaves the leftover basis point to the caller's arithmetic.
  - Before thirds are accepted, either record the designated Owner on the Ownership, or refuse shares that are not computed by largest remainder.
- **D5: joint buyers reach PM through the assoc target (probe P-F, confirmed).**
  - `JOINT_OWNERSHIP_NOT_IN_PM` is checked only against the **target** (`core/unit-handover.ts:278`).
  - A tenanted Unit sold into an association keeps its pm Lease and RentalUnit (test 7 builds exactly this state).
  - With two active Ownerships on the same `startDate`, `postOwnerRentCollection`'s `findFirst … orderBy startDate desc` (`owner-ledger.service.ts:150-159`) picks one of them, which is undefined on a tie. That Owner gets **100%** of the rent: P-F credited `joint1` with all 500, and `joint2` got 0.
  - No Representative Owner is designated anywhere, so ADR-004's Representative Owner rule is silently replaced by an accident of the query.

---

## Defects and minimal fixes

Each fix is scoped so that it does not touch the golden master: the harness has no handovers, and each check runs inside the handover's guard or only on Units whose current Ownership began by handover.

| # | Severity | Defect | Minimal fix |
|---|---|---|---|
| D1 | **High** | Unbilled pre-transfer rent is invoiced after the handover and credited to the buyer, through back rent or a manual Invoice. | In `ownerChangeBlockers`, also refuse (`RENT_UNBILLED_BEFORE_TRANSFER`) while the Unit's Lease has unpaid rent periods starting before the transfer date with no covering Invoice. Reuse the arrears detection in `bulk-invoice-generate.service.ts:350-417`, which is pm's own code. Add a standing check: refuse an Invoice whose rent period starts before the Unit's active Ownership `startDate` when that Ownership began by handover (`summary.context.handover`). |
| D2 | **High** | `fixPaymentSplit` (and the catch-up) move pre-transfer rent to the buyer. | In `fixPaymentSplit`, re-post to the `ownerId` of the reversed RENT_INCOME row (it is in `reverseOwnerRentCollection`'s result, `ownerIds`), not to the live Owner. Until that lands, refuse a re-split on a Payment whose existing Owner Ledger owner is not the active Owner. Give the catch-up the same refusal. |
| D3 | Medium | A Payment with no Invoice and a pre-transfer `paymentMonth` is credited to the buyer. | When the Unit's active Ownership began by handover, refuse a rent allocation on a Payment with no Invoice whose `paymentMonth` is before that Ownership's start. |
| D4 | Medium | Owner-occupied Unit sold: the buyer's Ownership is cached OWNER_OCCUPIED, and the seller occupies rent-free. | pm listener: refuse (`OWNER_OCCUPIED_LEASE_OPEN`) while the Unit has an active Lease with `occupantType: OWNER`. That Lease must be ended, or replaced by a tenant Lease, first. |
| D5 | **High** | Joint buyers bypass the PM joint-ownership refusal through `to: "assoc"`, and one co-owner gets 100% of the rent. | Move the joint check into the pm **listener's** `beforeOwnershipChange`: refuse more than one buyer while the Unit has an open RentalUnit or an active Lease. A later Representative Owner on the Mandate can lift it. |
| D6 | Medium | The guard compares raw instants. A business-April Invoice at 21:00Z, already paid to the seller, is not treated as back-dated. | Compare business days. Convert `periodStartDate` with `businessDay()` (`books.service.ts:104`) and the transfer date to the same calendar before comparing, and pass the same normalisation to `ownersForPeriod`. |
| D7 | Low | A pre-transfer Invoice with no active Journal Entry (failed or unposted) passes the guard and is healed onto the buyer. | Refuse while any pre-transfer Invoice of the Unit lacks an active INVOICE entry after Books Start, or has an open PostingFailure. |
| D8 | Medium (before thirds) | No designated residual holder (ADR-004 Q4-11). | Record `residualShareHolder` on the buyers' Ownerships, defaulting to the sale's buyer, or refuse shares that are not computed by largest remainder. |
| P1 | Policy (Round 6) | A damage deduction at move-out goes to the Owner at move-out, even for damage done during the seller's tenure. | Decide alongside M6-Q1, and record the decision. |

**Nothing in section I breaks a non-negotiable directly.**
- It deletes nothing (the Ownership is ended by date).
- It edits no money row.
- It posts nothing.

But D1, D2, D3 and D5 put rent on the wrong Owner's ledger. D2 does it by soft-deleting the seller's existing credit. **I would not accept the handover for live use until D1, D2 and D5 are fixed.** D3, D4, D6 and D7 should follow before the cutover.
