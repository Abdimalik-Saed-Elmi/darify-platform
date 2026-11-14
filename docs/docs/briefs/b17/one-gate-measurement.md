# One gate, measured

**Recommendation: both, in this order. First a pinned architecture test (about 12 hours, 8 to 18). Then one run-time gate function, but only as a consolidation of the six existing call sites plus the two missing ones (about 35 hours in all, 27 to 53). Do not build a gate at the ledger, journal or Prisma layer: it cannot know the date or the intent.**

Source read: API tip `5340557` (`phase-0/boundaries`) from the worktree `C:\dev\sukaan-wt\b15-int`. `C:\dev\sukaan-api` does not exist on this machine, and the worktree is at that exact commit. The web repo was not read. Nothing was run and nothing was changed.

## The two facts that decided it

1. **The fault is not "a money write on a unit". It is "an obligation placed on an owner or tenant because a service was agreed".** A write to the same table is legal on one day and illegal on another, or legal for the company and illegal for the owner. Example: an Expense on a non-PM unit may be recorded; only the owner-charge part is refused (`ExpenseController.ts:556`, `owner-charge.service.ts:49`). So the gate cannot sit under the tables. The caller has to say which intent it has and which day.
2. **There is no shared layer low enough to gate and high enough to know the day.**
   - There are 108 write call sites in 40 files on 26 unit-bearing money models (single-line grep, so a floor).
   - Controllers write Prisma directly: `ExpenseController.ts:713`, `InvoiceController.ts:491`, `PaymentController.ts:532` and `:855`, `LeaseController.ts:638`, `:938`, `:990`, `:1045`, `:1172`.
   - There is no repository layer, no Prisma extends or middleware (grep: none), and 85 separate transaction call sites.
   - Only two writers are single: `postOwnerLedgerEntry` (`owner-ledger.service.ts:72`; the only `ownerLedgerTransaction.create`, line 92) and `postJournalEntry` (`books.service.ts:498`, 32 callers in 17 files).
   - `postOwnerLedgerEntry` takes no date and runs with the clock. Its callers include top-up, payout, owner-invoice payment and damage deduction, which must never be gated.
   - `postJournalEntry` carries `unitId` only optionally per line (`books.service.ts:~530`). Payroll, supplier, association and opening-balance postings have none.

## 1. The money paths (how I searched)

I grepped for `.<model>.<create|createMany|update|updateMany|upsert|delete|deleteMany>(` over `src` for the 26 Prisma models that carry a `unitId` or are money. I excluded tests, `src/prisma/` (seed and purge), and `src/architecture/`. I also grepped for raw writes: `runCommandRaw` appears only in index and person-link code (`mandate-index.ts:23`, `person-links.ts:42`). Misses: a multi-line call split after the model name, a delegate held in a variable, a nested write via another model data. The existing architecture walker, `code-check.ts:92 analyseSource`, shares the first two blind spots.

| Path | Entry point | Role check today | Date used |
|---|---|---|---|
| 1 Owner Service Charge run | `owner-invoice.service.ts:314` (generate), via `unitsOutsidePmOnFirstDay` `:298` | yes | period first day |
| 2 Hand-made owner invoice | `owner-invoice.service.ts:468`; again in tx `:516`, guard `:504-515`, create `:525` | yes, outside and inside tx | period first day |
| 3 Lease create, edit, change-unit, swap | `lease.service.ts:284`, `:408` (in tx), `:829`, `:955`, `:1030`, `:1068` | yes | first and last day of the lease itself |
| 4 Reservation create | `reservation.service.ts:227`, guard `:241-250` | yes, outside tx only (guard claimed in tx) | hold from-day to until-day |
| 5 Expense charged to owner | `ExpenseController.ts:563` (prisma, pre-check); `owner-charge.service.ts:193-194` (tx) | yes | expense date |
| 6 Supply usage charged to owner | `supply-usage.service.ts:185-186` (tx) | yes | `usedAt` |
| 7 Service Fee on rent | `owner-ledger.service.ts:185`, from `payment-split.service.ts:190` and `rent-postings.service.ts:329` | **no** | none passed in (payment date exists on the caller) |
| 8 Fee settings screen | `UnitFeeSettingsController.ts:110` (update), `mandate.service.ts:155`, `:238` | **no** | none |
| Rent credit to owner | same `postOwnerRentCollection` | no | none |
| Tenant rent invoices | `auto-invoice.service.ts:124`, `bulk-invoice-generate.service.ts:658`, `InvoiceController.ts:491` | no (follow the lease) | n/a |
| Rent schedules | `rent-schedule.service.ts:214`, `RentScheduleController.ts:150` | no (follow the lease) | n/a |
| Utility charges | `utility-charge.service.ts:242`, `:445` | no (no owner side in the file) | n/a |
| Tenant payments, deposit settlement | `PaymentController.ts:532`, `:855`; `deposit-settlement.service.ts:216`; `rent-postings.service.ts:575` (damage deduction, credit to owner) | no | n/a |
| Owner top-up, payout, owner-invoice payment | `owner-money.service.ts:31`, `:67`; `owner-invoice.service.ts:1010` | no | none (no unit) |
| Reverse, cancel, refund, forfeit, convert | `reverseOwnerRentCollection` (`owner-ledger.service.ts:~233`); reservation refund and convert (`reservation.service.ts:363-549`) | no, by design | n/a |
| Supplier bills, POS sales, assoc levies, payroll | `supplier-bill.service.ts:78`, `shop-sale.service.ts:166`, `levy-run.service.ts:500`, `payroll-money.service.ts` | no | not a PM charge (assoc and sales are other areas) |
| Journal postings | `books.service.ts:498`, 32 callers | no | entry date; unit optional |

Of the unit-bearing paths, 6 charge an owner or tenant because of PM (rows 1 to 6) and 2 are the missing ones (rows 7 and 8). The rest are legitimately ungated or follow a gated lease.

## 2. Is one gate possible?

- **One chokepoint under all of them: no.** The nearest shared layers are `postOwnerLedgerEntry` and `postJournalEntry` (above). Neither gets the day. Neither covers the lease, reservation, invoice or expense writes, which never touch the owner ledger.
- **One predicate and one call shape: yes, and that is what exists.** The predicate is `unitIdsOutsidePm`. I propose one function over it, `requireUnitInPm(tx, {companyId, unitIds, day|span, intent})`. It folds together what each service re-implements: `ensureUnitLettingGuard` before the tx, `claimUnitLetting` inside it, `assertUnitsInPm`, and the plain-words sentence of the intent. Today `claimOwnerChargeUnit` (`owner-charge.service.ts:74`) is that fold for owner charges only.
- **The gate has two verdicts, not one.** Rows 1 to 6 refuse (409). Row 7 should not refuse: a rent receipt cannot be refused because a fee is not owed. It should waive the fee, and that waiver is a product ruling for the owner. The gate needs `mode: refuse | waive`. Row 7 also must not claim the letting guard. That would make every rent payment on a unit write the same guard document and conflict with its neighbours.
- **Date by path.**
  - Known: lease days, hold days, expense date, `usedAt`, period first day.
  - Not known at the writer: owner-ledger entries and journal lines.
  - Fee: needs the payment `paidAt` threaded through `postOwnerRentCollection` (2 callers). Re-split (`payment-split.service.ts:190`) must use the original `paidAt`, not today. Using today would silently drop the fee on a correction.
- **Must not be gated:** reverse, cancel, refund, forfeit and convert of an existing reservation (`reservation.service.ts:363-549`); payment of an existing owner invoice (`owner-invoice.service.ts:1010`); top-up and payout; the books catch-up re-posting (`books-catch-up.service.ts`; a refusal there would raise an alarm instead of posting); tenant invoices and rent on a lease that began while the unit was in PM. Any gate keyed on "today" would break these. Any gate keyed on the day of the entry is safe.

## 3. Architecture test

Yes, and it is the cheaper half. The pattern exists: `code-check.ts:92 analyseSource` already records `<x>.<delegate>.<method>(` per file and line with the TypeScript parser. `KNOWN_CODE_VIOLATIONS` and `known-detached-promises.ts` are the shrink-only precedent.

- **What it keys on.** An explicit pinned list, `<file> -> pm-money-write:<Model>`, with a required `basis`: `GATED(requireUnitInPm)`, `FOLLOWS_LEASE`, `NOT_A_PM_CHARGE(reason)` or `REVERSAL`. It is built from the 26 models and the write methods, on the walker that exists.
- **Reliability.** A pinned list of call sites is reliable for what the walker sees: a new file or a higher count fails the build. It cannot prove the guard is called before the write, and it misses the same shapes as `detached-promises.ts` lists.
- **Stronger variant.** For `GATED` entries, also require an import of the gate in the same file. This is cheap and catches "new writer, no guard" in a file that has none.
- **A naming rule** (any `*Service` that writes an owner-chargeable model) is unreliable here. The 40 files have no naming convention, and controllers write directly.
- **A call-graph read** needs types (the detached-promise test says so in its own header). Not worth it.

## 4. Cost (engineer-hours; counted by site, estimated by me, not timed. The only measured number is the 9 hours for R9-24)

| Part | Sites counted | Hours (range) |
|---|---|---|
| Gate function (fold of assert, ensure, claim, sentence; `mode`; per-tx memo) | 1 new file, from `pm-unit-scope.ts` and `owner-charge.service.ts:74` | 4 (3 to 6) |
| Move the six existing call sites onto it | about 28 call lines in 7 files (`lease.service` 9 asserts plus 5 claim blocks; `reservation.service` 5; `owner-invoice.service` about 5; `owner-charge.service` 2; `supply-usage.service` 2; `ExpenseController` 1) | 8 (6 to 12) |
| Two new users: fee on rent (thread `paidAt` through 2 callers; waive semantics) and fee-settings screen | 4 files, plus a web check not measured | 5 (4 to 7) |
| Architecture test (pinned list, 108 sites in 40 files classified, negative tests) | 40 entries | 5 (4 to 8) |
| Tests for the gate and the moved sites | 8 test files already reference the PM scope; 2 files call the owner-ledger writers (`rent-postings.service.test.ts`, `unit-handover.mongo.test.ts`) | 8 (6 to 12) |
| Ledger review | prior reviews on this surface took 1 to 2 passes | 5 (4 to 8) |
| **Total, both** | | **about 35 (27 to 53)** |

- **Test alone** (architecture test plus classification plus negative tests plus a short review): about 12 (8 to 18). The two missing users are a separate fix of about 5 (4 to 7), and they are needed either way.
- The live MongoDB suites and the golden master were not run, so their cost is not measured.

## 5. What it would break

- **Transactions.** Only the lease writers and reservation create are outside-then-inside today. Moving them keeps that shape. The fee path must not add a claim (see section 2), or rent payments on one unit will start conflicting and retrying (`withCashAndBankTransaction`, 5 attempts).
- **New refusals.** None for rows 1 to 6 (same predicate, same days). Row 7 changes money: fees stop on units outside PM, and on re-split of old payments if the day is wrong. That is a product ruling, not a refactor. Row 8 starts refusing fee edits on non-PM units.
- **Performance.** A building with no period costs 1 read (the control, `pm-unit-scope.ts` step 2). With a period it is 4 reads (attachments, zone, units, roles). The Brief 19 rule forces a re-read with `tx`, so it cannot be cached across the transaction boundary. It can be cached once per transaction, unit and day for bulk runs; the run already batches (`owner-invoice.service.ts:314`).
- **Tests.** Hand-made `tx` stubs that lack `pmBuildingAttachment` would fail where the fee path now reads it. I did not run them; a grep finds 2 test files that call the owner-ledger writers directly.
- **Bypass.** A run-time gate is called by the writer, so a new writer one layer lower (a controller calling Prisma, which is the norm here) skips it. That is why the architecture test is the half that stops an eighth, and the gate only keeps the seven consistent.
