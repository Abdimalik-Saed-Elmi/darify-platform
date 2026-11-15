# Brief 17: ledger review of `spike/b17-pmscope`

Friday 13 November 2026. Independent review, read only.

- Read in worktree `C:\dev\sukaan-wt\b16-sa`, `git diff 65a58c3..7d770aa`: 8 commits, 24 files.
- Nothing was run: no test, no type check, no architecture test, no golden master. `copyData.js` was not opened.
- Read first: CONTEXT.md; ADR-002, 007, 008, 009, 010, 015, 023, 027, 045, 046 and 048 in full, and the index of the others; `b16/p3m-report.md`; `b17/ledger-read-report.md`.
- I formed the findings below from the code and the tests, then read the builder's report (`b17/pmscope-report.md`). Where the builder raised the same point as an open question, I say so.
- Paths are relative to the API's `src/`. Line numbers are at 7d770aa.

## Summary

The predicate is sound for the case the tests are built around: a building whose Property Management period has already begun. For that case the charge run, the hand-made invoice, the lease, the lease move, the reservation and both owner charges all refuse the six Dayax flats before any write. The control holds: a Company with no `pm_building_attachments` row gets one extra empty read per call and nothing else. That covers every query, amount, posting and refusal order.

What is wrong is **the day each caller asks about**:

1. The building only counts once its period has begun. Before that, the six flats can be let, reserved, charged and billed by ownership alone (F1, F2).
2. A lease is judged on the day it is typed in, not on the days it runs (F3).
3. An owner charge is judged on the day it is recorded, not on the day of the work (F4).

There is also a state that the tick can create today, a let unit left out of Property Management, and this change makes it cost money (F5). Nothing has been executed (F10).

---

## Findings

### F1. High. A period dated in the future opens a window in which the six flats are let, reserved and charged by ownership alone

**Where:**
- `areas/pm/pm-unit-scope.ts:84`: a building counts only when `effectiveFrom <= day`. If no period has begun, `:85` returns `[]`.
- The callers that ask about today:
  - `services/lease.service.ts:24-31` (via `:199`, `:323`, `:805`)
  - `areas/pm/reservation/reservation.service.ts:226-233`
  - `services/owner-charge.service.ts:42-51` (via `:151`, `ExpenseController.ts:560`, `supply-usage.service.ts:181`)
  - the lease picker `utils/manager-scope.ts` `leaseUnitIdsOutsidePm`
- `building-attachment.validation.ts:15-30` accepts any date for the tick, so a future start is a normal user action ("from the 1st of next month").

**Scenario:**
1. On 13 November staff tick Dayax into Property Management from 1 December 2026, naming flats 7 to 10.
2. Until 1 December the predicate returns `[]` for Dayax.
3. The lease form offers all ten flats as vacant, and a lease on Hodan's flat 1 from 1 December at $550 a month is accepted.
4. A $500 holding deposit can be taken on flat 3.
5. A $120 repair on flat 4 can be charged to Cali's Owner Ledger.
6. From 1 December the predicate does see flat 1 as outside, but the lease already exists. The rent run (lease-driven) bills $550 a month and the Service Fee is taken from Hodan's ledger. Nothing in this change finds or refuses it.

This is exactly the letting the ruling forbids. The tick has already recorded that only four flats are agreed, yet the system ignores that record until the period's first day.

**Why the test does not catch it:** `pm-unit-scope.b17.test.ts:215-220` asserts this behaviour as intended ("a period dated in the future changes nothing until its first day"). No lease, reservation or charge test uses a future period.

**Fix:**
- Once a building has **any** period row, begun or not, the role decides on every day. Drop the `effectiveFrom <= day` filter at `:84`.
- Before its first day, no unit of the building is in Property Management. So in a building ticked for the future, a letting is accepted only if it starts on or after a role's start (see F3 for the lease clock).
- The control is untouched: a building with no row still adds nothing.

### F2. Medium (owner ruling needed). A run for a period before the building's first day in Property Management bills the six by ownership alone

**Where:** the same filter, `pm-unit-scope.ts:84`, reached through `owner-invoice.service.ts:296-299` with `period.start`. Asserted as intended at `pm-unit-scope.b17.test.ts:365-370`. This is the builder's question 1.

**Scenario:**
- Dayax is attached from 1 September, and Hodan has owned flats 1 to 3 since 1 July (in the demo her Ownership begins 10 August, so the demo is not hit today).
- Today, after the tick, staff run the August 2026 Owner Service Charge. Hodan's row is READY for 3 x $25 = $75, and Cali's likewise.
- The same applies to New Owner Invoice for August.
- The tick has recorded that Hodan never agreed a service, and the invoice is raised after that record exists. That is "billed because she owns", in a building that has a Property Management period.

**Fix:** the F1 fix gives the defensible answer: in a building with any period row, a period before its first day bills no one there.
- If the owner wants the legacy rule kept for a building that had real business before it was ticked, it needs an explicit ruling. It should then be limited to units that the first period named. The six were never named, so they would never be billed.
- Either way, the test at `:365-370` must be rewritten to the ruling.

### F3. Medium. A lease is judged on today, not on its own days, so a lease can run after its unit's role has ended

**Where:**
- `services/lease.service.ts:24-31`: `assertUnitMayBeLet` passes no day, so the check is today in the Company's zone. The lease's `startDate` and end are ignored.
- The same at `:805` for `changeLeaseUnit`, and at `reservation.service.ts:226-233` for the hold days.
- `changePmBuildingUnits` and `endPmBuilding` (`building-attachment.service.ts:198-234, :245-`) accept a future end date. They refuse only while a lease is ACTIVE or PENDING **at the moment of the detach**.

**Scenario:**
1. On 13 November staff take flat 7 out of Property Management from 1 January 2027. No lease is on it yet, so nothing refuses.
2. On 20 November a lease on flat 7 from 1 February 2027 at $550 a month is accepted, because the role is in force today.
3. From February, rent is billed on a unit with no role, and the Service Fee comes off Zahra's ledger.
4. Meanwhile the Owner Service Charge run drops flat 7, the manager's lists hide it, and the occupancy reports omit it.

There is a smaller mirror case. A lease with a back-dated start before the unit's role began passes, because the role is in force today.

**Fix:**
- Judge a lease on its own term. The role must be in force on the lease's first day, and either open or ending after the lease's last day.
- A reservation is judged on `holdFrom` to `holdUntil` in the same way.
- `changeLeaseUnit` is judged on the later of today and the lease start, through to the lease's last day.
- Keep `openLettingsOfUnits` as it is: it already refuses a detach over a PENDING lease, which covers the other order of events.

### F4. Medium. Owner charges (A1, A2) are judged on the day they are recorded, not the day of the work

**Where:**
- `services/owner-charge.service.ts:42-51`: no `on`, so the check is today.
- Called from `ExpenseController.ts:560`, `owner-charge.service.ts:151` and `supply-usage.service.ts:181, :309`.
- By contrast, the handover refusal beside it (`owner-charge.service.ts:59-71`) dates the charge by `expenseDate`. The two rules in one function use different clocks. This is the builder's question 4.

**Scenario:**
- Hodan's flat 1 is added to Property Management on 1 December. On 2 December staff record a $120 pump repair dated 20 November with "Charge to owner". It is accepted, and $120 is debited to Hodan's Owner Ledger for work done when no service was agreed.
- The reverse case: flat 7 leaves Property Management on 1 December. A $120 repair done on 25 November, under Zahra's agreement, is recorded on 2 December. It is refused, and the Company absorbs a cost Zahra agreed to bear.

**Fix:**
- Pass `on: businessDay(expenseDate ?? createdAt, companyTimeZone)` in both the controller pre-check and `syncExpenseOwnerCharge`. That is the same day books and the handover refusal use.
- For supply usage, pass `usedAt` as a business day, in `recordSupplyUsage` and in `previewSupplyUsage`.

### F5. Medium. The tick can leave a let unit outside Property Management, and with this change that unit's money and visibility split

**Where:**
- `areas/pm/building-attachment.service.ts:174-188`: `attachPmBuilding` validates only the units it is given. It does not refuse when a unit it leaves out has an ACTIVE or PENDING lease or a held reservation.
- The detach path refuses that state (`UNIT_HAS_OPEN_LETTINGS`, `:217-220`), but the tick does not.
- The code is outside this diff, but before this change being left out had no effect.

**Scenario:**
- Waberi has an active lease on W1 at $400 a month. Maryan is the owner, and W1's Management Charge rate is $25.
- Staff tick Waberi naming W2 and W3 only.
- From the next period:
  - The Owner Service Charge run silently drops W1. Sukaan stops billing Maryan $25 a month for a unit it is letting and collecting rent on.
  - Rent and the Service Fee continue, because they are lease-driven.
  - The lease cannot be moved onto another unit and back.
  - The manager no longer sees W1 in his lists.
  - The occupancy reports leave out an occupied unit.
- The figures are no longer explainable from one rule: the unit is managed for rent and unmanaged for the charge.

**Fix:**
- `attachPmBuilding` should refuse, naming the units (the same words as `UNIT_HAS_OPEN_LETTINGS`), when any unit of the building that is not named has an ACTIVE or PENDING lease or a HELD reservation.
- This should land with this branch or before it.
- No existing data is affected: ruling D2 says no building has a row, and in the test world Dayax's let flat 7 is a named flat.

### F6. Low. The inside-transaction re-check does not close the race with a concurrent detach

**Where:**
- `services/lease.service.ts:323` re-reads the role inside the transaction. But `detachRentalUnit` and `endPmBuilding` write only the `RentalUnit` row and claim no unit letting guard. A lease transaction and a detach transaction therefore never write the same document, and both can commit.
- `changeLeaseUnit` (`:805`) and `createReservation` (`reservation.service.ts:226`) have no inside-transaction re-check at all.

**Scenario:** staff take flat 8 out of Property Management while another user saves a lease on flat 8 at the same moment. Both commit, and the result is a lease on a unit with no role (then the consequences in F3).

**Fix:**
- The detach and end paths should `claimUnitLetting` each unit they detach, so they conflict with an in-flight lease, lease move or reservation.
- Add the same re-check inside the `changeLeaseUnit` and `createReservation` transactions.

### F7. Low. Owner Service Charge invoices that already exist on non-PM units are left to be chased

**Where:**
- `services/jobs/owner-invoice-overdue.job.ts` is unchanged.
- `cancelOwnerInvoice` (`owner-invoice.service.ts:790-`) still works: it reverses the issued entry and refuses while payments exist. Payments on such invoices still work.
- This is the builder's question 6.

**Scenario:** any invoice raised before this change for flats 1 to 6 of Dayax is still marked overdue and texted. In the demo the flats had no rate (MISSING_RATES, `p3m-report.md` 3.1), so there are probably none. That is not verified.

**Fix:** a read-only listing for staff of Owner Invoice lines whose unit was outside Property Management on the line's period start. Staff then cancel each one through `cancelOwnerInvoice`, which reverses it and deletes nothing. Do not change the job.

### F8. Low. Display: the occupancy trend and the administrator's dashboard mix clocks and totals

**Where:** `services/report/occupancy.service.ts:202-205`, `controller/admin/dashboard/DashboardController.ts:98-104`.

**What:**
- The trend applies today's roles to every past month. A unit that joined Property Management last week is counted back into last year.
- The administrator's `counts.units` stays at the whole register (10), while the occupancy figures are of the four, so vacant plus occupied no longer adds up to the total on the same screen.

**Money:** none.

**Fix:** label the register total separately from the Property Management total, or count the trend per month with that month's day.

### F9. Low. The manager can still reach the six by id, read-only

**Where:** `utils/manager-scope.ts` `denyIfManagerUnitDenied` checks the building only (p3m question 6, still open).

**What I checked, route by route:**
- **Billing:** the owner-invoice run under the manager router uses the same service, so it is covered. New Owner Invoice for Hodan prefills nothing and refuses by name.
- **Letting:** a lease on flat 1, a lease moved onto flat 1 and a reservation on flat 1 are all refused in the service, whatever the route.
- **Charging:** an owner charge on flat 1 is refused in the service, whatever the route.
- **Unit assignments:** the manager can still create an Ownership on one of the six through the unit-assignment routes, which opens a Mandate under ADR-023. That moves no money.
- **Rates:** the manager can still set a per-unit rate on one of the six. That bills nothing now.
- **Reading:** the manager can still open flat 1 or Hodan's page by its address.

I found no route by which a manager can bill or let one of the six. What remains is read access.

**Fix:** none needed for money. Close it with S3 if the owner wants.

### F10. Medium. Nothing has been executed, and several claims are not asserted

**Not executed:**
- No test has run, and there is no fail-before/pass-after evidence.
- The golden master (28 of 31 files match) is expected not to move, because the golden-master Company writes no `pm_building_attachments` row. I agree from reading, but it is not shown.
- The architecture test has not run.
- The handler tests depend on FakePrisma supporting relation `none`/`some` with `notIn` (`OwnerController.ts:110-120`). If it does not, those tests could fail for the wrong reason.

**Claims made but not asserted:**
- The inside-transaction lease re-check (`lease.service.ts:323`). Deleting it fails no test.
- The expense controller's pre-check and its 409 body with `code` (`ExpenseController.ts:560, :575-577`). The A1 tests call the service only.
- A mixed owner through **generate** and the **posting**. Only the preview is tested (`pm-unit-scope.b17.test.ts:328-333`), and none of the base owners has a mix.
- That refund, forfeit and convert of an existing reservation on a non-PM unit still work.
- That editing the amount of an existing charge on a unit that has since left Property Management still works.
- Any F1, F3 or F4 scenario.

**Fix:**
1. Run the four new test files, the existing lease, reservation, expense, supply-usage and owner-invoice tests, the architecture test and the golden master. Record the results.
2. Prove fail-before by running the new money tests against 65a58c3.
3. Add the missing cases above. The F1, F3 and F4 cases go in after their fixes.

---

## The control (question 2), call by call

For a Company or building with no period row, the code sends the same queries with the same `where`, the same amounts, the same postings and the same refusal order. The extra reads are:

| Path | Extra read | Inside a transaction? |
|---|---|---|
| Lease create | 1 before, 1 inside | 1 inside |
| Lease move | 1 | no |
| Reservation | 1 | no |
| New expense owner charge | 1 in the controller, 1 inside | 1 inside |
| Supply usage with "Charge to Owner" | 1 | yes |
| Usage preview | 1 | no |
| Owner Service Charge preview, draft, create | 1 each | no |
| Generate | 1, plus 2 per owner | no |
| Administrator's lease picker | 1 | no |
| Administrator's dashboard | 1 | no |
| Occupancy and vacancy reports | 1 each | no |
| Manager's lists | 1 per request (memoised) | no |
| Manager's dashboard | 1 | no |

- A read inside a MongoDB transaction of a collection that may not exist is allowed, and a read adds no write conflict.
- The Company's zone is read only after a row is found.
- The administrator's lists make no extra read at all. `managerUnitIdsOutsidePm` returns `[]` without reading.
- I found no path where a building with no period behaves differently.

## The Mandate

Nothing in the diff reads the Management Mandate. This follows the ruling: the role decides. ADR-007 and ADR-023 still say "in Property Management" means an active Mandate, and every Ownership write still opens one. The builder lists this as question 7, and it needs an ADR amendment by the owner. It is not a defect in this branch.

## Aside (pre-existing, not introduced here)

`owner-charge.service.ts:132-135` reverses an existing Owner Charge by setting `isDeleted: true` on the ledger row instead of posting a reversal. That breaks "nothing is deleted or edited". It predates this branch, and this branch neither widens nor narrows it. It belongs on the Phase 1 reversal list.

---

## Verdict

**LAND AFTER FIXES.**

Before landing:
- **F1:** a building with any period row is governed by its roles on every day.
- **F3:** a lease and a reservation are judged on their own days.
- **F4:** an owner charge is judged on the document's date.
- **F5:** the tick refuses to leave a let or held unit out.
- **F10:** run everything, including the golden master unmoved, and add the missing cases.

**F2** needs the owner's ruling. The F1 fix answers it the defensible way.

**F6 to F9** may follow.
