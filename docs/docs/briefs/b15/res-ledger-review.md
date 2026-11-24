# Brief 15 C (reservation rulings R10-R1 to R10-R7): independent ledger review

**Reviewed:** sukaan-api `spike/b14-d`, `20f5b93..70634ef`. deef96e is a clean merge of `phase-0/boundaries` ee28fae and was not re-reviewed. The content reviewed is 70634ef: 32 files, +1634/-341.
**How:** read-only, with `git -C C:\dev\sukaan-wt\b14-d show/diff/grep`. Nothing was checked out, run or started. Test results and the golden master are the builder's. This review has not seen the golden master at 31/31 on this branch.
**Read against:** CONTEXT.md, ADR-009, -010, -041 and -046, the round 10 rulings with `r10/RULINGS-GRILL.md` R10-R1 to R10-R7 (every default adopted), and `b14/d-ledger-review.md`.
**Reviewer:** Opus, independent of the builder.

## What holds

- **Every posting balances, and none of them is income.**
  - Receipt: Dr Cash & Bank / Cr 2070.
  - Refund, and a conversion's excess: Dr 2070 / Cr Cash & Bank (`reservation.service.ts:374-399`).
  - Forfeit: Dr 2070 / Cr 2080, the shared release plan, with the Unit and Building on both lines (`reservation-posting-plans.ts:161-173`).
  - Conversion: one PAYMENT, Dr 2070 / Cr Rent Receivable (`rent-posting-plans.ts:129-138`). The Payment carries only a SECURITY_DEPOSIT allocation, so it has no rent share, no owner lines and no fee.
  - 2070 and 2080 are both asserted to be LIABILITY at every use (`holding-deposit-accounts.ts:246-267`).
  - `postReservationJournal` now throws on an empty plan (`reservation.service.ts:149`), which closes earlier F5.
  - Worked example, 500 held against a 400 deposit: 2070 goes +500, -400, -100 = 0; 2000 is credited 400 by the deposit invoice; the receivable nets to 0; the bank nets to +400.
- **Money moves once, under concurrency.**
  - Every exit is a compare-and-set on `state`+`version` and is the first write in its transaction (`reservation.service.ts:344-348`). A retry runs on a stale version and gets `ReservationStateChanged`, which is not retried.
  - A conversion that loses to a cash Payment on the same deposit invoice does not fail that way. Its version is unchanged, so it retries on a fresh snapshot. Both writers rewrite the Invoice (`recomputeInvoiceTotals`), and `assertNotOverpaid` runs inside the transaction (`rent-postings.service.ts:307-311`), so the deposit cannot be paid twice.
  - Two concurrent conversions are proven on real MongoDB: one Payment, and 2070 ends at 0 (`reservation.service.mongo.test.ts:338`).
- **The deposit invoice after conversion.**
  - The Payment goes through `recordPaymentInBooks`, so the Invoice is recomputed: PAID, or PARTIALLY_PAID on a shortfall. Both cases are tested.
  - `securityDepositHeld` counts the Payment, because it is not `fromSecurityDeposit` and its split is SECURITY_DEPOSIT (`deposit-settlement.service.ts:73-78`). Move-out therefore refunds or applies it from 2000. This is asserted at 400.
  - Conversion refuses unless a deposit Invoice exists (`reservation.service.ts:489-491`). "Covered" means that Invoice exists, so the rent run cannot bill the deposit a second time.
  - Cancelling or re-splitting the transfer is refused (`rent-postings.service.ts:283-287`, called at `:438` and `payment-split.service.ts:153`). Deleting the Lease is refused because it has Payments. The WaafiPay refund path takes gateway Payments only.
  - All three `planPaymentJournal` callers resolve the flag by a filtered query, not from the row: record (`rent-postings.service.ts:346`), catch-up (`pm-books-adapter.ts:351,368`) and supplier repost (`supplier-utility-repost.service.ts:133,154`). The global omit on `fromHoldingDeposit` therefore cannot turn a repost into a cash debit.
- **The excess and the shortfall.**
  - `planConversion` (`reservation-rules.ts:235-239`) transfers min(held, due), where due = billed deposit less what is already paid, worked out in integer minor units (`reservation.service.ts:492-501`). It refunds the rest and leaves any shortfall on the Invoice.
  - A hold smaller than the deposit is tested (`reservation.service.test.ts:552`): the Invoice is PARTIALLY_PAID with 100 due, nothing is refunded, and 2070 ends at 0.
  - A Lease with no deposit is a full refund, and the record ends CONVERTED / REFUNDED.
- **The forfeit (R10-R6 (a)).**
  - It goes to the pooled 2080, created on first use, outside DEFAULT_CHART, with the Unit dimension. The Owners holding the Unit on the date are written to the event's `facts` (`reservation.service.ts:584-618`).
  - A Unit with no Owner still forfeits (tested).
  - The new source type is registered and described (`source-port.ts:35`, `pm-books-adapter.ts:477-497`; the ports count goes to 19).
- **R10-R1, R10-R2 and R10-R7.**
  - `holdFrom` is required, is not before today, and is not after `holdUntil`.
  - A reservation is refused when its days overlap an ACTIVE Lease, whose end is read as `moveOutDate ?? endDate` (open-ended always overlaps). PENDING Leases are outside the test.
  - Extending a Lease into a hold, or moving its move-out date into one, is refused (`lease.service.ts:697-711`).
  - The HELD-only partial index is unchanged, and the test proves CONVERTED, FORFEITED and REFUNDED records sit outside it.
  - DAYS is gone from the schema and the rules. A DAYS unit sent to the API is refused.
- **The guard (R10-R3) works on the writers that let a Unit.**
  - Each of these writes `pm_unit_letting_guards` before its in-transaction re-check:
    - reservation create (`reservation.service.ts:231`);
    - lease create (`lease.service.ts:234`);
    - lease update on activation or any date move (`:701-703`);
    - change-unit (`:751`);
    - swap (both Units, `:824-825`).
  - The guard document is created outside the transaction, so the claim inside it is always an update, and that is what conflicts.
  - The race is shown on real MongoDB both ways, and five times in a row (`reservation.service.mongo.test.ts:253-296`).
  - The guard also closes the old race between two ACTIVE Leases on one Unit.
- **No books crossing.**
  - In 70634ef the only architecture file changed is `area-register.ts`, +1 pm entry for `UnitLettingGuard`.
  - `known-code-violations.ts` (113 keys), `known-violations.ts` (19 keys) and the rest are byte-identical to deef96e. The ADR-041 allowlist count is therefore unchanged. I did not find where the figure 12 is counted, but no list moved.
  - books imports only books. pm imports books, core and the pm legacy services. Neither reads sales.
- **Company scoping.** Every reservation read and write carries `companyId`. That includes the three tightened in earlier F4 (`reservation.service.ts:350,364,382`). Layer 4 is applied on convert and forfeit through `attribution().scope`.

## Findings

| # | Severity | Where | Finding |
|---|---|---|---|
| F1 | **Medium** | `LeaseTenantController.ts:123,223,288`; `lease.service.ts:700-701` (updateLease when only `tenants` changes) | **Changes to a Lease's parties skip the guard and the hold.** The reserving Person may hold their own Lease over their own held days, because their own Lease is allowed (`reservation-rules.ts:224`). If that Person is then removed or replaced on it (a co-tenant removed, or a tenants-only `updateLease`), another person's Lease ends up on the held days. Neither path calls `assertUnitNotHeldForOthers` or `claimUnitLetting`. No money is at risk, since conversion then refuses with "not the reserving person's". But it is the D2 double-let that R10-R3 set out to close. **Fix:** treat a change of parties on a live, non-ended Lease like a date move. Claim the guard and re-check the hold with the new Person ids, in `LeaseTenantController` and when `body.tenants` is present. |
| F2 | Low | `reservation.service.ts:440-455`, `LeaseController.ts:1107`, `:1146` | **A conversion can race a termination.** Conversion reads the Lease's status inside its transaction but writes neither the Lease nor its guard. Termination plans the deposit settlement outside its transaction. If a conversion commits between that plan and the termination's commit, 400 lands in 2000 on a now-TERMINATED Lease with nothing settling it. The books still balance; the money is stranded until a manual refund. **Fix:** have the conversion write the Lease document (or its guard) and have termination re-read the deposit held inside its transaction. Cash payments made during a termination have the same gap, and it predates this change. |
| F3 | Low | `reservation.service.ts:30-31`, `:489-491` | **This departs from an adopted default.** R10-R4 (a) reads "the deposit Invoice is issued first if missing", and the owner adopted every default. The build refuses with "issue it first" instead. The result is safe and nothing is double-billed, but it is a different behaviour from the ruling. **Owner:** record this as the ruling, or build the issue step. |
| F4 | Low | `rent-postings.service.ts:277-287` | **A wrong conversion cannot be corrected.** Cancelling the transfer Payment is refused, which is right, but no reversing document exists. A conversion onto the wrong Lease can only be undone by hand. The non-negotiable is that corrections are reversals and new documents, so a correction path is owed. Record it as a named gap before release. |
| F5 | Low | `collected-income.service.ts:32`, `platform-report.service.ts:43,67,148` | **Leaving transfers out of the cash reports is correct, but the deposit cash is then never counted.** The flag is excluded at exactly the sites that already exclude `fromSecurityDeposit`, and every other reader treats the two flags alike, so the treatment is consistent and nothing is double-counted. However, a holding deposit's cash enters only Cash & Bank (`HOLDING_DEPOSIT`), never as a FinancialPayment. Collected-income's `securityDeposit` column, building-performance and monthly-income therefore never show a converted deposit as collected, while the Lease reads it as held. This is a reporting completeness note, not a ledger error. |
| F6 | Low | `unit-letting-guard.ts:53`; `pm-books-adapter.ts:484` | Two reads filter by `id` only: `ensureUnitLettingGuard`'s `findFirst`, and the describer's `reservation.findMany`. The ids reach them from Company-scoped callers, so neither is exploitable. Add `companyId` to meet the "every read" rule; the claim at `:67` already has it. |
| F7 | Info | `reservation.service.ts:423-434` | The "Holding deposit" PaymentMethod is get-or-create inside the transaction with no unique index, so two first conversions at once can create two of them. This is cosmetic and identical to `deposit-settlement.service.ts:139-152`. |
| F8 | Info | `holding-deposit-accounts.ts:274-279` | 2080 has no `systemKey`, so its parties view is null. Who it is owed to lives only in the ReservationEvent `facts` until item A moves it to 2100. That is as R10-R6 (a) ruled. Concurrent first use is the inherited earlier F6: no duplicate account, and the loser may get a 500. |

Earlier findings F1 (update path), F2 (one HELD, native index), F3 (describers), F4 and F5 are closed in this range.

## The tests: edits they would miss

1. **The guard removed from the update, change-unit or swap path.** Deleting `claimUnitLetting` at `lease.service.ts:702`, `:751` or `:824-825` would go unnoticed. Every concurrency test uses lease create or reservation create only.
2. **The flag dropped from a repost.** Removing `holdingDepositAccountFor` from `pm-books-adapter.ts:368` or `supplier-utility-repost.service.ts:154` would go unnoticed. A repost or catch-up of the transfer would then debit Cash & Bank instead of 2070. No test reposts or catches up a `fromHoldingDeposit` Payment.
3. **The report filter removed.** Deleting `notTrue("fromHoldingDeposit")` from `collected-income.service.ts:32` or `platform-report.service.ts` would go unnoticed. No report test seeds a transfer.
4. **The excess refunded from the wrong account.** Ignoring `input.refundAccountId` in the conversion's `refundHeld` call (`reservation.service.ts:552-558`) would go unnoticed. No conversion test passes a different account.
5. **The both-flags guard removed.** Deleting `rent-posting-plans.ts:129-131` would go unnoticed.
6. **A conversion racing a cash deposit payment.** No test covers it. The protection (the Invoice rewrite plus the in-transaction overpay check) is shared code, and the proof is by reading, not by test.
7. **Missed by design:** F1 and F2. No test exists for either behaviour.

## Verdict

**ACCEPTED WITH FINDINGS.**

Every posting balances and nothing is posted as income. Conversion and forfeit each move the money exactly once, including under concurrency. After conversion the deposit Invoice reads as paid by the amount transferred, and move-out sees the deposit as held. The excess and the shortfall are both right. The no-crossing rules and the allowlists are unchanged.

Before landing:
- fix F1, or name it as an accepted gap;
- get the owner's word on F3;
- record F4 as a named gap;
- add tests 1 and 2 above;
- show the golden master at 31/31.

F2, F5 and F6 can follow.

## Re-review: `70634ef..5d7d602`

**Reviewed:** one commit, 5d7d602 (12 files, +395/-40). Read-only, by `git -C C:\dev\sukaan-wt\b14-d diff/show/grep`. Nothing was run. The golden master result is the builder's, and this review has not seen it.

### The findings

- **F1: closed.**
  - `withLeasePartiesChange` (`lease.service.ts:725-744`) covers add, update and remove in `LeaseTenantController`. On a Lease that has not ended, it ensures the guard exists, then opens one `lettingTransaction` that claims the guard, makes the change and re-checks the hold against the parties as they now stand.
  - A refusal throws inside that transaction, so the change rolls back. The tests check that the row is still `isDeleted: false`.
  - `updateLease` now treats `tenants` or `occupantType` in the body as a parties change (`:704`). The check runs with the new `body.tenants`, outside the transaction and again inside it (`LeaseController.ts:459`, `:631`).
- **F2: closed.**
  - The conversion ensures the guard exists, then claims it in its transaction (`reservation.service.ts:474-484`). It also writes the Lease with a conditional `updateMany` on status PENDING or ACTIVE, and refuses unless exactly one row matched.
  - If a termination is in flight, the two transactions write the same Lease document, so they conflict. The conversion is retried, sees TERMINATED and refuses.
  - If the conversion commits first, the termination's re-read of `securityDepositHeld(..., tx)` (`LeaseController.ts:1148-1154`) differs from the plan. It throws before any write, and the user gets a 400.
- **F6: closed.**
  - `ensureUnitLettingGuard` now reads by `id` and `companyId`.
  - The pm describer reads reservations by `companyId in` the companies on the entries' refs. A ref without a company describes nothing, so it fails closed.
  - Both `sourceLinks` callers (`accounting.service.ts:506`, `:683`) pass whole JournalEntry rows, so `companyId` is always present. The two callers that build bare refs (`:401`, `:598`) ask only for Invoice, Payment, deposit-settlement and refund types. None of them is a holding-deposit type, so no reservation description is lost.

### The termination path

- A normal termination's postings and amounts are unchanged.
- The only addition is a read and a comparison, placed ahead of the existing writes.
- `settlement.held` comes from the same `securityDepositHeld` function, called with the same arguments (`deposit-settlement.service.ts:132`). With no concurrent write, the two values are therefore identical, and the check passes.
- No posting, amount, account or dimension changed in `applyDepositSettlement`, `postCashAndBank` or the Lease update.

### The books-port change

- The change is additive. `SourceRef.companyId` is optional, and the other describers (hr, shop, stock, utility) ignore it.
- `sourceLinks` only builds the source link. No JournalEntry or JournalLine is read differently, written or re-amounted, and no history line changes.

### Do the new tests fail on 70634ef?

- **Would fail on 70634ef:**
  - the tenant add, update and remove guard test;
  - both F1 tests;
  - the real-MongoDB F2 race. On 70634ef the conversion does not write the Lease, so it reads ACTIVE on its snapshot and commits.
  - The whole `reservation-lease-hold.test.ts` file would also fail to import, since `withLeasePartiesChange` does not exist on 70634ef.
- **Would pass on 70634ef, by design:** the date-move, change-unit and swap guard checks, and tests 2 to 4 in `reservation-conversion-books.test.ts` (re-post, catch-up, reports, refund account). That code was already correct; these tests now catch its removal.

### Residuals

| # | Severity | Where | Finding |
|---|---|---|---|
| RR1 | Low | `lease.service.ts:660-662` | `leasePersonIdsOf` counts every LeaseTenant that is not deleted, including those with `isActive: false` or a past `endDate`. If `updateLeaseTenant` deactivates the reserving Person, they still count as a party, so the change passes. Removing them is refused. Decide whether an inactive party still counts. If it does not, filter `isActive: true` here. |
| RR2 | Low | `lease.service.ts:729-732` | `withLeasePartiesChange` reads the Lease (its dates, status and occupant type) outside the transaction. On a write-conflict retry, the hold is re-checked on the stale dates. This leaves a narrow race: a concurrent date move into the hold, and removal of the reserving Person, can both commit. **Fix:** re-read the Lease inside the closure. |
| RR3 | Info | `LeaseController.ts:1148` | The termination-side re-read is untested. The F2 test covers only an open termination blocking a conversion, not a conversion committing first. A cash Payment made during an open termination still has no write in common with it. That gap predates this change. |
| RR4 | Info | `LeaseController.ts:1150` | The held comparison is in major-unit floats with a 0.005 tolerance. This is inherited from `securityDepositHeld`, and is not the integer minor units of ADR-010. It is harmless here because both sides come from the same function. |

F3 (the owner's word on issue-first) and F4 (a named correction gap) remain as they were. Only the F3 refusal message changed.

### Verdict

**F1, F2 and F6 are CLOSED. The branch stays ACCEPTED WITH FINDINGS.** The termination's postings, the books port and all history are unchanged. Before landing: the owner's word on F3, F4 recorded as a named gap, RR2 fixed or named, a ruling on RR1, and the golden master shown at 31/31.
