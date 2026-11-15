# Brief 17: ledger re-check of `spike/b17-pmscope`, the five fix commits

Friday 13 November 2026. Independent re-check, read only.

- Worktree `C:\dev\sukaan-wt\b16-sa`, `git diff 7d770aa..644b42a`: e3c3353 (F1, F2), 3405f92 (F3), b9c2b1b (F4), edbba3b (F5), 644b42a (tests). 14 files.
- Nothing was run by me. I rely on the orchestrator's run for results: tsc 0, unit 2172 passed and 0 failed, live mongo 194/194, golden master 28 of 31 with the same differences as the landed tip. `copyData.js` was not opened.
- Checked against `b17/pmscope-ledger-review.md`. The builder's report (`b17/pmscope-report.md`) was read last, only to see what it lists as open.
- Paths are relative to the API's `src/`. Line numbers are at 644b42a.

## The original findings

| Finding | Status | Where |
|---|---|---|
| F1 future period window | CLOSED | `areas/pm/pm-unit-scope.ts:103-104` |
| F2 period before the first day | CLOSED in code, owner ruling still to record | `pm-unit-scope.ts:103-104`, reached by `services/owner-invoice/owner-invoice.service.ts:296-298` |
| F3 lease and reservation on their own days | CLOSED for create, move and reservation. The lease edit path is open (N1) | `pm-unit-scope.ts:61-67`, `services/lease.service.ts:207-208, :332, :817-825`, `areas/pm/reservation/reservation.service.ts:220-235` |
| F4 owner charge on the date of the work | CLOSED | `services/owner-charge.service.ts:48-69, :167`, `controller/admin/expense/ExpenseController.ts:554-563, :696, :929`, `services/stock/supply-usage.service.ts:182, :312`, `controller/admin/inventory/InventoryController.ts:1055` |
| F5 tick leaves a let unit out | CLOSED for the tick and the unit edit. `endPmBuilding` with a held reservation is still open (N2) | `areas/pm/building-attachment.service.ts:211-224, :266-275` |
| F10 run and add cases | CLOSED (run by the orchestrator; cases added) | the five `*.b17.test.ts` files |

### 1. F1: do the roles decide on every day, in every caller?

Yes. `unitIdsOutsidePm` now takes every building with any period row (`pm-unit-scope.ts:104`) and asks only whether a role is in force. Every caller goes through it:
- lease create, both checks
- lease move
- reservation
- expense pre-check and service
- supply usage and its preview
- the Owner Service Charge run, draft and hand-made invoice
- the lease picker, the manager's lists, the dashboards and the occupancy reports

The remaining windows:
- **Future-dated period.** No role is in force before `effectiveFrom`, so nothing in the building is in. A letting is refused unless its first day is on or after the role's start. Tested.
- **Ended period.** `endPmBuilding` ends every open role with the period, so nothing is in after the end. A re-tick opens a new row and new roles.
- **A period row deleted.** There is no path that deletes one. The only write after creation is `closePmBuildingAttachment`'s `update` of `effectiveTo` (`building-attachment.service.ts:58`). If someone deleted a row by hand, the building would fall back to the control (billed by ownership). No code path does that.

### 2. F2 consequence

- **Nothing already issued is touched.** The scope is read only by `draftOwnerInvoice` (:365), `createOwnerInvoice` (:466), `previewOwnerInvoiceGeneration` (:585) and `generateOwnerInvoices` (:679). These do not read it:
  - `recomputeOwnerInvoice`
  - `cancelOwnerInvoice`
  - `recordOwnerInvoicePayment`
  - `cancelOwnerInvoicePayment`
  - the overdue job

  `findActiveInvoiceForPeriod` still stops a second invoice for a period already invoiced.
- **A mixed owner.** Each unit is judged alone on the period's first day, so a unit whose role is in force on that day is billed at its unchanged amount. The 644b42a test takes one in and three out through generate and the posting.
- **What a building with no role yet bills.** A building ticked from 1 December bills nobody for November, and that includes named flats that are already let. Likewise a unit whose role begins mid-month is not billed for that month, and one whose role ends mid-month is billed for the whole month. This is the period-start rule the review called defensible, applied as written. It is still an owner ruling (F2) and should be recorded as one.
- Stale comment: `owner-invoice.service.ts:291` still says "a period begun by that day". The comment is wrong; the code is right. Low.

### 3. F3: a letting is judged on its own days

- `inForceOn` (`pm-unit-scope.ts:61-67`) passes only when **one** role row is in force on the first day **and** on the last day. `through: null` (open-ended) needs an open role. A gap between two rows cannot slip through, because the same row must cover both ends.
- **Edge days.** Role ends are half-open (`effectiveTo` exclusive) and lease last days are inclusive:
  - A role whose last in-force day is the lease's last day passes (`effectiveTo > last`).
  - A role whose `effectiveTo` equals the lease's last day is refused. That is right, because that day is not covered.
  - A lease starting on the role's first day passes (`effectiveFrom <= on`).
- **Lease move** (`lease.service.ts:817-825`) is judged from the later of the Company's today and the lease start, through `moveOutDate ?? endDate`.
- **Reservation** is judged on `holdFrom` through `holdUntil`. `parseHoldDates` now runs before the check. It is pure, so the queries and the refusal order for a building with no row are unchanged.
- **Day convention.** Lease days use `utcDayOf`, the same convention as R10-R1's `leaseLastDay`. They are as right as that convention is.
- **Renewal or extension: not refused, and it is listed.** See N1.

### 4. F4: the day of the work

- Both the controller pre-check and `syncExpenseOwnerCharge` use `businessDateOf(expenseDate ?? createdAt, zone)`. `syncExpenseMoney` always passes `date: expenseDateOf(after)` (`financial/expense-money.service.ts:96`). This is the same day that books and the handover refusal use.
- Supply usage uses `usedAt` in both record and preview.
- **An edit that changes the unit** is re-decided on the new date if one is given, otherwise the old date (`ExpenseController.ts:929`).
- **An edit that changes only the date** is not re-decided. This is the same rule as the handover refusal: a charge kept on its first owner is not re-judged. See N3.
- **Removal is never refused.** The condition at `owner-charge.service.ts:162` is unchanged. Editing the amount after the flat has left Property Management still works (tested).

### 5. F5: the tick

`attachPmBuilding` refuses, before the first write, when a unit that is not named and holds no open role of its own has an ACTIVE or PENDING lease or a HELD reservation.

Cases that must not be refused:
- **Dayax, four of ten, no leases:** accepted (tested).
- **Every unit ticked:** `notNamed` is empty, and `lettingsOnUnits` returns `[]` with no read.
- **Re-tick after an ended period:** `endPmBuilding` refused while leases were open, and F1 plus F3 refuse new ones afterwards. So the only thing that can block a re-tick is a let unit, which is the intended refusal.

`changePmBuildingUnits` taking out a let unit was already refused by `UNIT_HAS_OPEN_LETTINGS` (:262-265). It now also refuses a held reservation (:266-275).

Ending the whole period while a reservation is held is still allowed. See N2.

## New findings

### N1. Medium (owner ruling, listed by the builder as question 3). A lease edit can still extend or back-date a lease past its unit's role

**Where:** `services/lease.service.ts:713-745` (`assertLeaseUpdateAllowed`), called from `controller/admin/lease/LeaseController.ts:464, :636`. When the dates move, it checks the hold and the minimum term, but not the Property Management role. `swapLeaseUnits` (:862) does not check it either.

**Scenario:**
1. Flat 7 is taken out from 1 January 2027 while it is vacant.
2. A lease from 1 December to 31 December 2026 is accepted, which is correct under F3.
3. Staff then edit its end date to 31 March 2027, or clear it.
4. From January, rent and the Service Fee run on a unit with no role. Meanwhile the Owner Service Charge, the manager's lists and the occupancy reports drop it.

That is the F3 harm, reached through an edit. Moving the start earlier than the role's start in a building ticked for the future does the same.

**Fix:** in `assertLeaseUpdateAllowed`, when `datesMove || activating` on a building with a period, apply `assertUnitsInPm` with `on: utcDayOf(startDate)` and `through: leaseLastDay({ endDate, moveOutDate })`. A shortened end is always inside the old span, so ending or shortening a lease is never refused. Whether an extension should be refused is the owner's question. The defensible default is yes.

**Reach:** it needs a future-dated detach or end, then a lease made inside the window, then an edit. Nothing in the demo or the golden master does this.

### N2. Low (listed by the builder). `endPmBuilding` does not refuse a held reservation

**Where:** `building-attachment.service.ts:300-322`. `openLettingsOfUnits` checks leases, unpaid invoices and owner balances, not reservations. `changePmBuildingUnits` now refuses this case, so the two paths disagree.

**What happens:** the reserved unit ends up outside Property Management with the deposit still held. Converting it into a new lease is then refused by name, because the lease create check refuses. Refund and forfeit stay open (tested at 644b42a). **No money is stranded.**

**Fix:** add the same `lettingsOnUnits(...HELD_RESERVATION)` refusal to `endPmBuilding` before the first write.

### N3. Low. An expense whose date alone is edited keeps its owner charge, even when the new date falls outside the role

**Where:** `owner-charge.service.ts:162`, on the same condition as the handover refusal. The amount stays on the Owner Ledger, so it can be explained, but it can be dated to a day when no service was agreed. The general fix is a reversal and a new charge, which is part of the Phase 1 reversal work (see the earlier review's aside on `isDeleted`).

### N4. Low. Display in a building ticked for the future

From the tick until its first day, every unit of the building is outside Property Management today, including named units that are already let. So the following leave out the whole building for those days:
- the manager's lists
- the lease picker
- the dashboards
- the occupancy reports

The service will still accept a lease from the first day, but the picker does not offer the unit. This is the F8 family. No money moves.

### N5. Low. An ACTIVE lease whose end has passed but that is not yet expired by the job blocks the tick

**Where:** `lettingsOnUnits` reads status only. Staff are told to include the unit or end the letting, so the refusal can be cleared. No money moves.

## 6. The control, these commits only

For a building with no period row:
- `unitIdsOutsidePm` still returns `[]` after the one period read (:98-100).
- The new zone function for `on` is called only after a period is found (:102), so the expense, usage and lease-move paths add no zone read.
- `expenseWorkDate` (`owner-charge.service.ts:67-69`) is read only when `date` is not passed. Its one caller always passes it.
- Lease create computes `leaseDays` from `data.startDate`, which the schema requires (`LeaseValidation.ts:51`). It does no read.
- The reservation reorder only moves a pure parse.
- The F5 reads run only in `attachPmBuilding` and `changePmBuildingUnits`, which by definition concern a building that has or is getting a row.

Inside transactions:
- The lease create re-check sends the same reads as before.
- The owner-charge checks read the zone inside the transaction only when a period exists, as at 7d770aa.
- The F5 reads (units, roles, leases, reservations) run in the caller's transaction and can only refuse by name.

I found no new read or write that could fail a previously good write. The orchestrator's golden master result (the same 28 of 31 as the landed tip) agrees.

## 7. Stranding money or blocking money

I found none.
- **Refunds and forfeits** of a held reservation still work on a flat outside Property Management (tested).
- **Conversion** is refused only through the new lease create, by name.
- **Payments, cancellations and recomputes** of Owner Invoices do not read the scope.
- **Owner payouts:** the owner-balance test for a detach is unchanged.
- **Removing an owner charge** is never refused.
- **Recording a cost** is never refused. When the work falls outside a role, the cost is recorded without the owner charge.
- **The tick and the unit edit** refuse only before any write.

The worst operational case: a tenant who already lives in a flat cannot have a lease entered back-dated before the building's tick. Staff can date the tick earlier, which validation accepts, or start the lease on the tick's first day.

## Verdict

**LAND.**

F1, F3 (create, move, reservation), F4 and F5 (tick and edit) are closed. F10 was run by the orchestrator.

To follow, not blocking:
- N1 (Medium): the owner rules on extensions, and the role check is added to `assertLeaseUpdateAllowed`.
- N2: a one-line refusal in `endPmBuilding`.
- The F2 ruling recorded.
- N3 to N5 and the earlier F6 to F9.
