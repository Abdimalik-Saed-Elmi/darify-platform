# Brief 14 D: independent ledger review

**Reviewed:** sukaan-api `spike/b14-d` @ `0174474` against `eab3ecb` (4 commits, 25 files, +1879). Read-only, in `C:\dev\sukaan-wt\b14-d` with `git -C`. Nothing was run. The gate results are the builder's (`d-report.md` section 3). The golden master has **not** been shown 31/31 on this branch.
**Read against:** CONTEXT.md, ADR-009, -010, -041, -045 (with its amendment) and -046, and round 10 `CDE.md` part D and its defaults.
**Reviewer:** Opus, independent of the builder.

## What holds

- **Double entry.**
  - Receipt is `Dr Cash & Bank / Cr Holding Deposits Held`. Refund is the exact reverse. Both use the shared held-deposit plans (`deposit-posting-plans.ts`), so there is no new plan code in books.
  - Amounts are integer minor units, converted once, at the posting (`reservation-rules.ts` `minorToMajor`).
  - `postJournalEntry` is strict (`reservation.service.ts:120-124`), so a deposit cannot move without its entry.
  - The cash row, the entry, the record and the event are written in one transaction (`reservation.service.ts:166-234`, `:257-282`).
  - Nothing credits a REVENUE account. The unit and mongo tests both assert this.
- **The refund moves money exactly once.**
  - The compare-and-set on `state`+`version` is the first write inside the same transaction as `postCashAndBank` and the journal (`reservation.service.ts:259-264`).
  - A write-conflict retry re-runs the closure with the stale `version`, so it gets count 0 and throws `ReservationStateChanged`, which is not retryable. The result is a 409, and nothing is posted twice.
  - This is proven on real MongoDB (`reservation.service.mongo.test.ts:130`).
- **Refund from a different account.**
  - `refundAccountId` goes through `postCashAndBank`, which checks Company, `isDeleted` and `bookRef` (association accounts are refused, per the ADR-045 amendment). With `requireFunds` it refuses a debit that would leave the balance below zero (`cash-and-bank-posting.service.ts:86-111`).
  - The cash line and the journal's cash line use the same `accountId` (`reservation.service.ts:292-307`).
- **Books start date.** `assertBooksOpenFor` runs on receipt (`:201`) and on refund (`:290`). The strict post also refuses when no Books Start Date is set. A refused receipt leaves no record behind (tested, `reservation.service.test.ts:185`).
- **Account 2070.**
  - It is a LIABILITY, asserted at every use (`holding-deposit-accounts.ts:42-44`).
  - Its uniqueKey is `companyId:custom:pm-holding-deposits-held`. Company custom accounts use `custom:<randomUUID>` (`accounting.service.ts:302`), so the keys cannot collide.
  - Custom liability codes are `max(used)+10`, which is at least 2310 because the default chart has 2300 (`chart-of-accounts.ts:263-270`). Codes cannot be edited. So no code assigned in-app can be 2070, and the sales accounts are 2050 and 2060.
  - It is not in `DEFAULT_CHART`, so the golden master's charts are unchanged.
- **First use under concurrency.** The `uniqueKey @unique` index means two concurrent first uses can never make two 2070 accounts. The worst case is that the loser errors and nothing posts (see F6).
- **ADR-041.**
  - The only architecture file changed is `area-register.ts` (+8: Reservation and ReservationEvent, both pm).
  - The allowlists, `known-*.ts`, `opaque-references.ts`, `mirror-snapshot.json`, `areas.ts` and `code-area-map.ts` are unchanged. The shrink-only allowlist count is therefore unchanged.
  - No new books crossing: pm imports books (already permitted) and `platform/access/access-refusal` (the same as sales). PM imports nothing from sales.
- **What's left out is really left out.**
  - `PmReservationState` is `{HELD, REFUNDED}`.
  - `RESERVATION_TRANSITIONS` has one move.
  - The routes are list, get, create and refund only (`Reservation.Routes.ts`, `ReservationUnderUnit.Routes.ts`).
  - There is no plan, source type or endpoint for conversion (D6), forfeit (D7) or daily letting (D9 (b)).
- **The hold on the Company-local day.** `companyToday` uses `Company.timezone` and falls back to Africa/Mogadishu. The hold covers the hold-until day itself and lapses the day after (`reservation-rules.ts:163-165`). Both are tested, including 22:00Z on the hold-until day in Mogadishu.
- **The reserving person's own lease** is allowed, including as a co-tenant. A Tenant with no Person counts as someone else.
- **Change-unit and swap** run the hold check inside their transactions, against the destination Unit (`lease.service.ts:694`, `:779-780`).
- **Company scope.** Every top-level read and write in the service carries `companyId`. Layer 4 is applied on create, get, list and refund.

## Findings

| # | Severity | Where | Finding |
|---|---|---|---|
| F1 | **Medium** | `LeaseController.ts:449-468`, `:525` | **The hold is not checked when an existing Lease is updated.** `updateLease` re-checks only the minimum term. Two things therefore get past a live hold: another person's PENDING Lease set to `status: ACTIVE`, and one whose `startDate` is moved into the held dates. Either way, someone else's lease ends up on the held dates, which D2 refuses. Such a PENDING Lease can exist because creating a reservation never looks at Leases (D1 (a)), or because it began after the hold. **Fix:** call `assertUnitNotHeldForOthers` in the update path whenever `status` becomes ACTIVE or `startDate` changes. |
| F2 | **Medium** | `reservation.service.ts:163-170` | **"One live hold per Unit" is not race-safe** (the builder flags this in report section 5). Two concurrent creates insert different documents, so MongoDB raises no write conflict and the in-transaction re-check passes in both. Each deposit balances, but the Unit ends up with two live holds and two deposits. Reservation creation and lease creation race the same way. **Fix:** write a per-Unit lock document in the transaction to force a write conflict, or add a native partial unique index (ADR-001 raw index script). |
| F3 | **Medium** | `source-port.ts:22-43`; `accounting.service.ts:447-458`, `:612-618`; report section 1 | **The new source types are not registered with the books' ports.** `HOLDING_DEPOSIT_RECEIVED` and `HOLDING_DEPOSIT_REFUND` are absent from `DESCRIBED_SOURCE_TYPES`, and no pm describer covers them. The Ledger Account history and Journal Entry detail show a bare `{type, id}` link. 2070 has no `systemKey`, so the parties view of the Holding Deposits Held account is `null`: the books cannot say who its balance is owed to. The only reconciliation of 2070 is the PM list (sum of `depositMinor` where state is HELD), and nothing in books checks it. This matches the sales deposit precedent and creates no crossing. However, the report's "no describer needed" is a choice, not a fact. `SourceDescription` also has no Person field, so naming the prospect would need a port extension. **Owner decision:** accept the bare link, or extend the port before release. |
| F4 | Low | `reservation.service.ts:294`, `:265`, `:279` | Three reads/writes inside the transaction filter by `id` only: the refund's Unit lookup (`tx.unit.findFirst({ where: { id: reservation.unitId } })`), the follow-up `updateMany` and `findFirstOrThrow`. The ids come from a Company-scoped load, so this is not exploitable today. Add `companyId` to all three to meet the "every read and write" rule. |
| F5 | Low | `reservation.service.ts:119` | `postReservationJournal` returns `null` without posting when the plan returns `null` (amount <= 0). Cash would already have moved. This cannot be reached today (`positiveMinor` and `heldMinor > 0` guard it). Throw instead, so cash can never move without its entry even if a guard is later removed. |
| F6 | Low (inherited) | `holding-deposit-accounts.ts:31-41`, `books.service.ts:179-183` | Concurrent first use. A duplicate-key error (P2002) inside a Mongo transaction aborts that transaction. `createLedgerAccount`'s catch then re-reads inside the aborted transaction, and P2002 is not in `isRetryableWriteConflict`. The loser may answer 500 instead of succeeding. This is safe (no duplicate account, no money moved) and identical to `sales-deposit-accounts.ts`. Untested. |
| F7 | Low | `holding-deposit-accounts.ts:34-41` | A Company that already has a custom account named "Holding Deposits Held" will end up with two accounts of that name. `createLedgerAccount` does not check names, unlike `accounting.service.ts:286`. The two are only ambiguous on screen. |
| F8 | Info | `reservation.service.ts:295-302` | The refund does not pass `requireActive`, so an inactive Cash & Bank Account can pay a refund. This matches the Deal. Confirm it is intended. |
| F9 | Info | report 4.6 | A reservation is accepted on a Unit with an ACTIVE or PENDING Lease for someone else. This is the builder's open question for the owner; the reviewer agrees it is a business choice. |

## The tests: edits they would miss

1. **Journal line on the wrong account.** Change `accountId` to `reservation.depositAccountId` in the `planHoldingDepositRefund` call (`reservation.service.ts:307`). Cash then leaves account B while the journal credits account A. No test refunds successfully from a different account: `reservation.service.test.ts:144` only proves the refusal.
2. **Hold check removed from change-unit or swap.** Delete `lease.service.ts:694` or `:779-780`. No test calls `changeLeaseUnit` or `swapLeaseUnits` with a hold.
3. **In-transaction hold re-check removed.** Delete `lease.service.ts:289` or the `racing` check at `reservation.service.ts:169-170`. No concurrency test covers either.
4. **`companyId` dropped from scoping.** Remove it from `loadReservation` (`:86`) or `assertUnitNotHeldForOthers` (`:373`). There is no cross-Company test.
5. **Minimum term dropped from update.** Delete the `updateLease` minimum check (`LeaseController.ts:453-467`). Only create is tested.
6. **Kind guard on 2070 removed.** Delete `holding-deposit-accounts.ts:42-44`. No test seeds a non-LIABILITY account at that key.
7. **Missed by design:** F1 and F2 (no test exists for the behaviour) and F6 (concurrent first use).

## Verdict

**ACCEPTED WITH FINDINGS.**

The money paths are sound: every posting balances, the deposit is a liability and never income, and the refund moves money exactly once. The books start date rule holds, 2070 cannot collide, the ADR-041 lists are unchanged, and the left-out transitions are absent.

Before landing:
- fix F1;
- either fix F2 or record it as an accepted, named gap;
- get the owner's ruling on F3;
- show the golden master 31/31.

F4 and F5 are one-line hardenings. Add test 1 above before landing.
