# Brief 15 C: the PM reservations, finished (R10-R1 to R10-R7)

**Branch:** sukaan-api `spike/b14-d`, pushed. **Tip:** `a3d9f5b`. The commits on 20f5b93 are:
- `deef96e`: merge of origin/phase-0/boundaries ee28fae, no conflicts;
- `70634ef`: the rulings;
- `5d7d602`: ledger review F1, F2, F6 and tests 1 to 4.

**Not landed.**

**Shape copied:** the existing PM Reservation module on this branch, itself by pattern of the sales Deal. The conversion mirrors move-out's `fromSecurityDeposit` Payment (`deposit-settlement.service.ts` `applyDepositSettlement`).

**Ledger review:** `res-ledger-review.md` (Opus) gave 70634ef ACCEPTED WITH FINDINGS. F1, F2 and F6, and tests 1 to 4, are closed in 5d7d602. That commit is money code, and the reviewer has not yet seen it.

## Gates
NOT YET RUN. The slot comes after section A. The plan:
- `batch1.sh`: tsc, architecture, the new unit suites.
- `batch2.sh all`: tsc, architecture, the PM route characterisation re-record and merge, full vitest, live mongo on 27243, golden master with `scripts/phase0-through-step9-with-8.ts`. 31/31 is expected.
- `batch3.sh`: fail-then-pass. `mutations.py` puts 23 rules back one at a time, and the test that pins each rule must fail.

## What was built
- **R1 / D2: the move-in date.**
  - `Reservation.holdFrom` (the move-in date) is required. It cannot be before today or after `holdUntil`.
  - A reservation is refused when its held days overlap an ACTIVE Lease. The Lease runs to `moveOutDate ?? endDate`, and an open-ended Lease always overlaps. PENDING Leases stay outside this test.
  - A live hold refuses another person's Lease whose days overlap it. This applies on:
    - create;
    - update: activate, or a move of the start, end or move-out date, so the sitting tenant cannot extend over the hold;
    - a change of parties (F1);
    - change-unit and swap.
- **R2: the one-HELD-per-Unit index.** The HELD-only partial unique index stands. The mongo test proves it is built and that CONVERTED, FORFEITED and REFUNDED records sit outside it.
  - The demo start (docs/DEMO.md) does not run `scripts/indexes-up.ts`, so the demo has only the in-transaction re-check. It needs `UNIQUENESS_CUTOFF` set and `indexes-up` run.
- **R3: the reservation-versus-lease race.**
  - An index cannot express this rule. A unique index works within one collection and compares equal keys. "A reservation's days do not overlap a lease's days" spans two collections and is a range test.
  - It is closed natively instead by `pm_unit_letting_guards`: one document per Unit, whose `_id` is the Unit's id. Every transaction that lets or holds the Unit writes it before re-checking its rule. MongoDB lets only one such transaction commit, and the loser's retry is refused by the rule.
  - The writers that take the guard: reservation create, lease create, lease update, the tenant changes, change-unit, swap, and the conversion (F2).
- **R4 / R5 / D6: Convert to lease.**
  - `POST /admin/reservations/:id/convert {leaseId, refundAccountId?}` moves HELD to CONVERTED. The lease must be the reserving Person's, on the same Unit, and PENDING or ACTIVE.
  - Up to the deposit still due on the Lease's deposit Invoice transfers as **one** non-cash Payment (`fromHoldingDeposit`): Dr Holding Deposits Held 2070 / Cr Tenant Receivable.
  - Any excess is refunded in the same transaction. A shortfall stays due on the Invoice.
  - The new flag is hidden from responses (ADR-018 omit). Every reader treats it as non-cash: the cash rules, the repost, the catch-up and the cash reports.
  - Cancelling or re-splitting the transfer is refused.
- **R6 / D7: forfeit.**
  - `POST /admin/reservations/:id/forfeit` moves HELD to FORFEITED: Dr 2070 / Cr "Forfeited Holding Deposits, owed to owners" (2080).
  - 2080 is a LIABILITY with a Unit dimension, created on first use and kept out of DEFAULT_CHART.
  - The Owners holding the Unit on the forfeit date are recorded in the event's `facts`. The forfeit is never income.
- **R7 / D9: whole months only.**
  - DAYS is gone and `CompanySettings.minimumLeaseUnit` is removed.
  - GET lease-terms carries the description "The shortest lease, in whole months; rent is billed monthly."
  - A DAYS unit sent to PUT is refused.
- **Describers:** `HOLDING_DEPOSIT_FORFEIT` is in `DESCRIBED_SOURCE_TYPES` and the pm describer, and the pin count goes from 18 to 19.

## Named items (for the owner)
- **F3: the deposit invoice is not issued by the conversion.**
  - Conversion refuses until the Lease's deposit invoice exists, with "Issue the lease's deposit invoice first, then convert."
  - R10-R4 (a)'s default read "issued first if missing". The orchestrator is putting this choice to the owner.
- **F4: there is no correction document for a mistaken conversion.**
  - The transfer Payment cannot be cancelled. That is deliberate: cancelling it would put money back in 2070 under a CONVERTED reservation, and its cash reversal would take money out of an Account the Payment never paid into.
  - No reversing document exists, so a conversion onto the wrong lease can only be corrected by hand. This is a named gap before release.
- **F5: the holding deposit's cash is not in the payment-based collected reports.**
  - The holding deposit's cash enters Cash & Bank only (`HOLDING_DEPOSIT`), never as a FinancialPayment.
  - The transfer is excluded from the cash reports, as `fromSecurityDeposit` is.
  - So collected-income's `securityDeposit` column, building performance and monthly income never show a converted deposit as collected, while the Lease reads it as held. Nothing is double-counted. This is reporting completeness, not a ledger error.
- **RR1 (re-review): an inactive reserving Person still counts as a party.**
  - The hold's "own Lease" test reads a Lease's parties as every LeaseTenant row not deleted (`leasePersonIdsOf`); `isActive` is not read.
  - So a reserving Person who is on a Lease only as an inactive party still makes that Lease "theirs". The Lease is then not refused on the held days, and the conversion accepts it.
  - Named here, not fixed, at the orchestrator's instruction.
- **RR2 (re-review), fixed in the tip:** `withLeasePartiesChange` now reads the Lease again inside its transaction, so a retry checks the hold against the dates and the Unit as they stand. A Unit changed meanwhile is a 409.
- **F7 and F8 (information):**
  - The "Holding deposit" PaymentMethod is get-or-create, as move-out's "Security deposit" one is.
  - 2080 has no parties view until item A moves it into 2100.
