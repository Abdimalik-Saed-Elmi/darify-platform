# Brief 18 LEASEEDIT: independent ledger review

Friday 13 November 2026. Reviewer: an independent read of commit `b79ea20` (branch `spike/b18-leaseedit`, worktree `C:\dev\sukaan-wt\b16-sa`) against its parent `ef04a06`. I did not see the work being made. Nothing was compiled or run, because the worktree has no `node_modules`. I formed my view of the diff before I read the builder's `leaseedit-report.md`. Paths are relative to the API's `src/`.

The ruling under review: "EDITING A LEASE'S DATES — refuse it when it would put the lease outside the unit's role. A rule with a hole where someone would naturally walk through is not a rule."

## Verdict

**LAND AFTER FIXES: F1 (High) and F2 (Medium).** The others can follow.

The added-days computation is right at its edges. The 409 wiring is right, and nothing is written before the throw. But the rule judges the wrong last day. It uses `moveOutDate ?? endDate`. Every money path that runs rent reads `endDate` only. So one ordinary PUT can make rent and the Service Fee run for ever on a unit with no role, and the new check passes it.

## What I checked and found sound

- **`leaseDaysAdded`** (`services/lease.service.ts:61-75`). I traced every case:
  - start earlier
  - end later
  - end cleared
  - lease moved wholly later or wholly earlier
  - shortened at one end and lengthened at the other
  - open-ended before
  - equality at both ends

  Each produces exactly the new days. `inForceOn` (`areas/pm/pm-unit-scope.ts:61-67`) needs one role row to cover both ends of each stretch, so a gap between rows cannot slip through. A role's `effectiveTo` is exclusive. A new last day equal to `effectiveTo` is refused, and a new start equal to `effectiveFrom` passes. A future-dated removal (a role with an end date) is honoured, because `through` must sit before `effectiveTo`. An inverted span (end before start, which the update schema allows) degrades to checking the stretch's first day. I found no way to use that to add uncovered days.
- **Day convention.** It is `utcDayOf` on both sides, the same as create and move. Today for an ended lease brought back is `businessDateOf(now, companyZone)`, read only after a period is found. This is consistent with Brief 17.
- **Buildings with no Property Management period.** `unitIdsOutsidePm(..., null, ..., [unitId])` returns `[]` after one empty read. A unit in an unticked building, or one with no building (ADR-028), is not returned even when another building of the company is ticked. Edits there behave as before.
- **Legitimate edits.** These are never refused:
  - ending (an early return on an ended `after.status`)
  - shortening
  - the same dates sent back
  - no date at all

  This holds on leases that predate the rule too. The termination route (`LeaseController.ts:1172`) writes `endDate = moveOutDate` with `status: TERMINATED`, so no days are held, and it does not call the check.
- **Partial writes.** In `updateLease`, the writes before the in-transaction check are:
  - `applyLeaseOccupancyUpdate`: Ownership create, LeaseTenant update, tenant profile
  - `ensureUnitLettingGuard` in the pre-check: idempotent, and now after the PM check

  The Ownership, LeaseTenant and tenant profile writes all use `tx`, so a throw rolls them back. No schedule, invoice, Cash and Bank or books posting happens before the check. This is the same in the swap.
- **Other writers of lease dates, unit or status.** I grepped every `lease.update|updateMany|upsert|create|createMany` in `src/`:
  - delete, archive and unarchive write no dates
  - reservation conversion writes only `updatedAt` (`reservation.service.ts:505`)
  - `expireLease` only ends a lease
  - `autoRenew` is read by no job
  - there is no import or renewal route
  - the manager routes mount the same router (`routes/manager/Manager.Routes.ts:44`)

  The builder's path table is complete for lease rows. See F3 for a money path that is not a lease row.
- **Compile risks.** The `DbClient` passed to `assertUnitMayBeLet` (typed `Prisma.TransactionClient`) already has a precedent at `:262`. The `UnitNotInPropertyManagementError` import already exists (`LeaseController.ts:60`). Every FakePrisma member the test uses exists (`direct`, `all`, `seed`, `state`, `nextId`, `asGlobalClient`). I see no compile risk.

## Findings

### F1. High. The rule judges `moveOutDate ?? endDate`, but rent runs on `endDate`, so a move-out date opens the hole

**Where:**
- `services/lease.service.ts:787-792` (`leaseLastDay`, from `areas/pm/reservation/reservation-rules.ts:181`)
- also `leaseDaysFromToday` at `:83-90`, used by the move (`:919`) and the new swap checks (`:994-995`, `:1032-1033`)

**How the money paths read the end:**
- The auto-invoice selects ACTIVE leases with `endDate: null` or `endDate >= today` (`services/financial/auto-invoice.service.ts:72`).
- Schedule generation ends at `lease.endDate`, or 24 months when it is null (`services/rent-schedule.service.ts:110`).
- Auto-expire fires on `endDate < today` (`services/jobs/lease-auto-expire.job.ts:41`).

None of them reads `moveOutDate`.

**Scenario (N1's own world):**
1. Flat 10 is taken out from 1 January 2027 while it is vacant.
2. A lease from 1 to 31 December 2026 is accepted.
3. One `PUT /leases/:id` with `{ "moveOutDate": "2026-12-31", "endDate": null }` is sent. The before last day is 31 December and the after last day (the move-out date) is 31 December, so nothing is added and the edit is allowed.
4. The lease is now ACTIVE and open-ended. It is never auto-expired and it is invoiced every month from January, for ever, on a unit with no role. Meanwhile the Owner Service Charge, the lists and the reports drop the unit.

`{ "moveOutDate": "2026-12-31", "endDate": "2027-12-31" }` does the same for a year.

The scenario is natural: a tenant gives notice, then stays, and staff extend the end date without clearing the move-out date. The test at `pm-lease-edit.b18.test.ts:285` builds exactly such a lease (end date 31 August 2027, move-out date 15 December, role ending 1 January) and calls it "inside the role". It is billed to August.

A lease with a move-out date and no end date can also be moved or swapped onto a unit whose role ends at the move-out date, and then billed for ever there.

**Smallest fix:** in `assertLeaseEditStaysInPm` and `leaseDaysFromToday`, judge the days that billing runs on, not `leaseLastDay`. The last day is null when `endDate` is null. Otherwise it is `utcDayOf` of the later of `endDate` and `moveOutDate`. Taking the later is conservative while billing ignores `moveOutDate`. Apply the same last day to `before` and `after`. Add tests for:
- the single PUT above
- an `endDate` extension under an unchanged earlier `moveOutDate`
- a move of a lease with a move-out date and no end date

### F2. Medium. A lease that never ran, brought back to ACTIVE, is judged only from today but billed from its start

**Where:** `services/lease.service.ts:787-788` (`leaseDaysFromToday` for an ended `lease.status`), with `applyLeaseStatusSideEffects` (`:615-626`).

**Scenario:**
1. A PENDING lease from 1 January to 31 December 2026 is cancelled. It never went ACTIVE, so it has no rent schedules.
2. The flat's role is then ended on 1 June, which is allowed because the flat is no longer let. A new role is attached from 1 September.
3. On 13 November the lease is set to ACTIVE. It is judged on 13 November to 31 December, which the second role covers, so the edit is allowed.
4. `schedCount === 0`, so `insertGeneratedSchedules` writes the whole year, including June to August when the unit had no role.

The reason for exempting "the days already lived" (F3) is false for a lease nobody lived in.

**Smallest fix:** in `assertLeaseEditStaysInPm`, when the lease being brought back has no live rent schedule, or was CANCELLED, judge from `utcDayOf(after.startDate)` instead of from today. That is one count on `rentSchedule` inside the same client.

### F3. Medium (adjacent; outside this commit, not a landing condition). Rent can be put on days outside the role without touching the lease's dates

**Where:** `controller/admin/rent/RentScheduleController.ts:150` (`POST` a schedule with any `periodStartDate`/`periodEndDate` on any lease), and `regenerate` (`:64`, through `regenerateSchedulesForLease`).

**Scenario:** on the December lease of F1, a manual schedule for March 2027 is created. Rent is then owed for a month when flat 10 had no role, and the new rule is never consulted.

**Fix:** a follow-up. Apply `assertUnitMayBeLet` over the schedule's period on manual create. Regenerate inherits the F1 fix through the lease's dates.

### F4. Low. Write skew between a role removal and a lease brought back or moved

**Where:**
- `areas/pm/building-attachment.service.ts:262-280` (`changePmBuildingUnits`) and `:309-316` (`endPmBuilding`)
- against `services/lease.service.ts:831`/`:839` (update) and `:919-923` (move)

The removal reads the leases and writes `RentalUnit`. The edit reads `RentalUnit` and writes the Lease and the unit's letting guard. No document is written by both, so MongoDB snapshot isolation lets both commit.

**Scenario:** at the same moment, one staff member takes flat 7 out (it sees no ACTIVE or PENDING lease) and another sets its TERMINATED lease back to ACTIVE (it sees an open role). The result is an ACTIVE lease with no role. The in-transaction re-check does not close this. `changeLeaseUnit` also has no in-transaction re-check (it predates this commit).

**Smallest fix:** `claimUnitLetting(tx, companyId, unitId)` for each unit before `openLettingsOfUnits`/`lettingsOnUnits` in both removal paths, and `ensureUnitLettingGuard` before the transaction. The builder lists this as F6.

### F5. Low. The in-transaction check judges the lease as read before the transaction, including on retry

**Where:**
- `controller/admin/lease/LeaseController.ts:636`: `lease: existing` from `:451`
- `withCashAndBankTransaction` retries the closure up to 5 times (`services/financial/cash-and-bank-posting.service.ts:238-244`)

**Scenario:** two PUTs on one lease conflict on the guard. The loser retries after the winner (a termination) committed. On the retry, a full-form body with `status: ACTIVE` and the same dates is judged against the stale ACTIVE `existing`. Nothing is added, so it is written, and the terminated lease is reactivated unjudged. `prevStatus` is stale too, so the other-active-lease count is skipped.

**Smallest fix:** re-read the lease on `tx` at the top of the closure and pass that to `assertLeaseUpdateAllowed`, as `withLeasePartiesChange` already does (RR2). The swap's in-transaction re-check has the same staleness (`:1032-1033` use the pre-transaction `leaseA`/`leaseB` dates).

### F6. Low. Too strict in two corners

1. A stretch that crosses from one role row onto another that abuts it is refused, because one row must cover both ends. Rows that abut while a lease is live are unlikely, because removal is refused then.
2. A `moveOutDate` set later than `endDate` is judged although billing stops at `endDate`. After F1 this stays strict, which is safe.

**Fix:** none needed now. Note both in the rule's comment.

### F7. Low. Test honesty

- The file fails on the parent, but at import: `leaseDaysAdded` does not exist there. So "fails without the fix" is coarse for the individual cases. The behavioural assertions would also fail on the parent, which accepted every edit.
- The handler 409 tests (`:468-481`) are refused by the pre-check (`LeaseController.ts:464`). The in-transaction check at `:636` is never exercised. There is no test where the role changes between the pre-check and the transaction.
- There is no test of F1 or F2.
- `:285-288` asserts the F1-unsafe world as allowed and will need to change with the F1 fix.

**Smallest fix:** add the F1 and F2 cases. Add one handler test that drives the in-transaction branch, for example by making the pre-check's read see the role and the transaction's read see it ended.

### F8. Low. Refusal order changed

On an update in a ticked building, a body that breaks both the role and the minimum term now answers 409 `UNIT_NOT_IN_PROPERTY_MANAGEMENT` where it used to answer 400 minimum-term. This matches create, and no wording changed. The web lease form and the swap screen must show the 409 `error` (the builder notes that the web was not read).

## Answers to the builder's doubts

1. **PENDING to ACTIVE not judged.** Acceptable for a lease created after Brief 17, because its days were judged at create and a PENDING lease blocks removal. The gap is a pre-rule PENDING lease named in a later tick. That is Low. F2 is the case that matters.
2. **An ended lease brought back is judged.** Correct, and necessary. F2 is the one hole in it.
3. **Only the added days are judged.** Correct reading of the ruling. Every added stretch still needs one covering row.
4. **A swap between two flats both outside the role is refused.** Correct. Each lease lands on a unit with no role, so the rent would run there.
5. **Order of refusals.** Fine (F8).
