# Brief 17, builder PMSCOPE: what "in Property Management" means

Friday 13 November 2026. API worktree `C:\dev\sukaan-wt\b16-sa`, branch `spike/b17-pmscope`, cut from `phase-0/boundaries` @ 65a58c3. Tip **7d770aa**, pushed to `origin/spike/b17-pmscope`. Eight commits, all authored `abdimalik`, none with a co-author or AI line. Paths below are relative to `src/` of the API.

**Nothing was run.** The worktree has no `node_modules`: no `tsc`, no test, no architecture test, no golden master. Everything is from reading. The tests are written to the neighbours' style and I traced each one by hand through the fake, but none has been executed.

Read first: CONTEXT.md, ADR-001 to ADR-048 in full, the head of ADR-049, `BRIEF-16-contracts.md`, `b16/p3m-report.md`, and section A of `b17/ledger-read-report.md`. `ALL-QUESTIONS-CLOSED.md` and `RUN-DECISIONS.md` were searched (F-13, I-4), not read end to end.

Module whose shape was copied: `utils/manager-scope.ts` (pm) for the request helpers, and `areas/pm/building-attachment.service.ts` for the period reading (dates compared in code, refusal class with `statusCode`, `code`, `details`).

## 1. The predicate

`areas/pm/pm-unit-scope.ts` (new, 145 lines).

- `unitIdsOutsidePm(db, companyId, buildingIds | null, on?, onlyUnitIds?)` returns the live Units that are NOT in Property Management.
  1. Reads the `PmBuildingAttachment` rows of the buildings asked about (`null` means every building of the Company).
  2. **The control:** none found, it returns `[]` and reads nothing else. No clause is added by any caller.
  3. A building counts once a period has begun on the day asked about, open or ended. A future period changes nothing until its first day. An ended period leaves the building "attached", and since its roles were ended with it, none of its units is in.
  4. In those buildings a unit is in when it has a `RentalUnit` row in force that day (`effectiveFrom <= day`, `effectiveTo` null, unset or after the day; half-open; compared in code).
- **The clock.** When no day is given it is today in the Company's zone: Brief 15's `businessDateOf(now, companyTimeZone(db, companyId))`, a UTC-midnight label that compares directly with the role dates. The zone is read only after step 2 finds a period. The charge run passes the period's first day. The reservation passes its own "today" (the same helper, honouring its injected clock).
- `assertUnitsInPm` raises `UnitNotInPropertyManagementError` (409, code `UNIT_NOT_IN_PROPERTY_MANAGEMENT`, `details.units` with unit numbers). Each caller writes its own plain-words sentence.
- **The Mandate is not read anywhere.** The six Dayax flats do carry open Management Mandates (ADR-023: every Ownership write opens one, `areas/pm/mandate/mandate.service.ts:283-286`). The owner ruled that the per-unit role decides, so the predicate reads only the attachment and `RentalUnit`. ADR-023, ADR-007 and the mandate writer are untouched. The disagreement stands and is listed in section 7.

Request helpers in `utils/manager-scope.ts`: `managerUnitIdsOutsidePm(req)` (`:91-104`; `[]` for an administrator, read once per request and kept on `req.managerScope`) and `leaseUnitIdsOutsidePm(req, companyId)` (`:107-115`; the manager's list, or the Company's for an administrator).

## 2. What was built, by commit

| Commit | What |
|---|---|
| 68fb037 | The predicate, the request helpers, and the manager's lists |
| 3799610 | MONEY: the Owner Service Charge run, preview, generate, draft, and the hand-made invoice refusal |
| 9e20766 | MONEY: lease, lease moved onto a unit, reservation; controller answers with the code |
| 61ff593 | The administrator's occupancy report, vacancy report and dashboard occupancy |
| a97a379 | Tests for the predicate, the run, the lease and the reservation; the reservation's check moved to read the reservation's own day |
| 1ccc47d | Tests for the lists, the picker and the reports |
| f8cef00 | MONEY, ledger read A1: Expense "Charge to owner" |
| 7d770aa | MONEY, ledger read A2: Supply usage "Charge to Owner" |

Ledger read A3 (the reservation) was already in 9e20766 and a97a379 when the instruction arrived, so it has no commit of its own. Its tests are the last two in `areas/pm/pm-unit-scope.b17.test.ts`.

### 2.1 Manager's lists (a clause only when the answer is not empty)

- Units: `controller/admin/unit/UnitCompanyController.ts:181-186`.
- The building's own unit list: `controller/admin/building/BuildingUnitController.ts:334-339`.
- Owners: `controller/admin/owner/OwnerController.ts:89-124`. An owner is kept when they have no live Ownership, or at least one on a unit not outside. So Hodan and Cali go; an owner with one flat in and one out stays; an owner with no flat yet stays.
- Dashboard counts: `controller/manager/ManagerController.ts:136-140`, used in the unit count and the occupancy counts.
- Buildings list, building page, building report: `controller/admin/building/BuildingController.ts:227-230` (list: units and owner count), `:317-319` (page), `:922-925` (report: total units and occupancy).
- Unit assignments and their totals: `controller/admin/owner/UnitAssignmentController.ts:79-103, :168-172` and the unit-centric query below.

### 2.2 Lease form

- Service: `services/lease.service.ts:17-33` (`assertUnitMayBeLet`), called at `:199` before the transaction and `:323` inside it in `runCreateLeaseTransaction`, and at `:804-805` in `changeLeaseUnit`.
- Pickers: the two unit lists above, with `forLeaseAssignment=true`, leave the units out for the manager and the administrator alike. `includeUnitId` (the lease's own flat on the edit form) is kept selectable.
- Controller: `controller/admin/lease/LeaseController.ts:407-410, :781-784` answer 409 `{ success: false, error, code }`.

### 2.3 Administrator's Property Management reports

- Occupancy report (snapshot and trend): `services/report/occupancy.service.ts:10-22, :53, :205`. Company and building scopes only; a scope that names its own units is read as given.
- Vacancy report: `services/report/occupancy-vacancy.service.ts:42-51`.
- Dashboard: `controller/admin/dashboard/DashboardController.ts:98-104` and the three occupancy queries. `counts.units` stays the whole register (ten); `unitsByOccupancy`, `unitsByStatus` and `buildingsOverview` are of the four.
- Because the two report services are shared, the manager's reports through them are scoped the same way.
- Untouched: the administrator's Units register, Owners register, buildings list, building page and building report.

## 3. Every place that touches money (for the ledger reviewer)

1. **`services/owner-invoice/owner-invoice.service.ts`**
   - `unitsOwnedOnFirstDay` (`:229-284`) is the old `unitsHeldOnFirstDay`, renamed, body unchanged: the title test.
   - `unitsOutsidePmOnFirstDay` (`:286-300`): the predicate on `period.start`.
   - `unitsHeldOnFirstDay` (`:302-321`): owned minus outside. An owner left with no unit has no entry. Used by `draftOwnerInvoice`, `previewOwnerInvoiceGeneration` and `generateOwnerInvoices`.
   - `createOwnerInvoice` (`:453-476`): the ownership refusal first, unchanged, then the Property Management refusal, by name, `OwnerInvoiceError(…, 409, "UNIT_NOT_IN_PROPERTY_MANAGEMENT")`, before the transaction. Nothing is written or posted.
   - **Confirmed: the manual New Owner Invoice path is refused.** `createOwnerInvoice` is the only code that creates an `OwnerInvoice` (searched for `ownerInvoice.create`), and the draft prefills no such line. So the overdue job cannot text an invoice raised that way after this change. It does not touch invoices that already exist (see question 6).
2. **`services/lease.service.ts`**: `runCreateLeaseTransaction` and `changeLeaseUnit` (2.2). No posting changed; this closes the way rent reaches a non-PM unit.
3. **`areas/pm/reservation/reservation.service.ts:220-234`**: `createReservation` refuses before the holding deposit is taken. Refund, forfeit and convert are not refused: they settle money already held. `controller/admin/lease/ReservationController.ts:43-44` answers with the code.
4. **`services/owner-charge.service.ts`** (A1): `assertOwnerChargeUnitInPm` (`:33-52`), `ownerChargeAllowedForUnit` (`:54-57`), and the call in `syncExpenseOwnerCharge` (`:148-151`) on the same condition as the existing handover refusal: only a NEW charge to the unit's live owner. An edit that keeps the charge on its first owner is not re-decided, and removing a charge is never refused. `controller/admin/expense/ExpenseController.ts:558-560` refuses before anything is written; `:575-577` adds the code to the answer for this error only.
5. **`services/stock/supply-usage.service.ts`** (A2): `recordSupplyUsage` (`:175-182`) refuses before stock is drawn; `previewSupplyUsage` (`:304-309`) stops offering the box. `controller/admin/inventory/InventoryController.ts:934-939` answers 409 with the code.
6. **`controller/admin/dashboard/DashboardController.ts`, `services/report/occupancy*.ts`**: counts only, no money.

Rent runs, utility charges, the Service Fee, payouts and every posting plan are untouched.

## 4. Tests (written, not run)

`areas/pm/pm-unit-scope.b17.test.ts` (FakePrisma with the schema, real services, the clock pinned to 13 November 2026; the books posting of an issued owner invoice is recorded instead of posted, so the test proves who is billed without depending on the chart):
- Predicate: Dayax returns the six; the control makes exactly one read (`pmBuildingAttachment.findMany`) and none for an empty building list; an ended role is out from its end day; a future role is not in force and an unset `effectiveTo` is open; an ended period puts all ten out; a future period changes nothing; another Company's rows never count; the Company-zone clock; the refusal's words, code and 409.
- Money: the preview has rows for Zahra, Faarax and Maryan only though every flat has a rate; a Dayax manager's run has two rows; generate creates three invoices and posts for six units, none of flats 1 to 6; the draft for Hodan has no line; a hand-made invoice for flat 1 (and for 1 and 3) is refused by name with nothing written or posted; the older ownership refusal still comes first; a hand-made invoice for flats 7 and 8 is created as before; the period's first day decides (a role ended 1 October is billed for September, not October); a role begun mid-month is not billed for that month; an ended period; **the control** with no period anywhere bills all five owners by ownership; Waberi beside Dayax; a period before the building's first day in Property Management.
- Letting: a lease on flat 1 refused with nothing written; a lease on flat 10 made; the control (Waberi, and Dayax never ticked); ended role and ended period refused; a lease moved onto flat 2 refused, onto flat 8 moved; a reservation on flat 3 refused with no deposit taken; the control reservation taken.

`controller/manager/manager-pm-scope.b17.test.ts` (real handlers): manager's units 4 (and 7 across both buildings); administrator's register 10; ended role and ended period; the control; the lease picker for both roles, `includeUnitId`, and the control; owners list without Hodan and Cali, the two keep cases, the administrator's five, the control; manager dashboard 4 units, 3 let, 1 vacant, and the control; buildings list, page and report for the manager and unchanged for the administrator; unit assignments; vacancy report, occupancy report and their control; administrator dashboard.

`services/owner-charge.b17.test.ts` (A1) and `services/stock/supply-usage.b17.test.ts` (A2), in the worlds of their neighbours: refused by name on flat 1 with nothing written; recorded without the charge; flat 7 charged as before; the control; an ended role; the preview's box.

## 5. What I could not verify

- **Anything by running.** In particular type-checking. Likeliest places for a compile complaint: the `any` in the handler test's `Body` type if lint forbids it; `where.id = { notIn }` assignments; the union type of `occupancyUnitBaseWhere` in the dashboard.
- **Test risk, most to least likely to need a touch:** the administrator dashboard test (it runs `getDashboardCommunicationSnapshot`, which I did not read); the unit assignments test (it runs `reconcileOwnershipOccupancy`, which writes); `getBuildingReport` (runs `getDashboardFinancials`); the successful `changeLeaseUnit` onto flat 8; the lease made on an owned flat. A failure there may be the world's seeding, not the change.
- **Golden master.** Expected unmoved: the golden-master Company has no `pm_building_attachments` row (the seed does not write one on this line; searched), so every changed query is the one sent before, plus one empty read per call. Not run.
- **Architecture test.** No allowlist entry was added and I believe none is needed: core controllers import only `utils/manager-scope.ts` (already allowlisted for all three); `supply-usage.service.ts` imports only `owner-charge.service.ts` (already allowlisted); the inventory controller reads the refusal by its code and imports nothing from pm; the dashboard controller and `services/report/**` are unmapped. Not run.
- **Existing tests.** Lease, reservation, expense and supply-usage tests now make one extra read of `pmBuildingAttachment`; all use FakePrisma, which answers `[]`. A test with a hand-built client lacking that delegate would break; I found none.
- **Web.** Not read. Whether the reservation form's unit picker uses `forLeaseAssignment` (and is therefore filtered) is unknown. The web must show the new 409 sentences; they arrive in `error` like every other refusal.

## 6. Questions for the owner

1. **A period billed that begins before the building's first day in Property Management.** Such a period is judged on its own first day, when the building had no period, so it bills by ownership as before. Is that right, or should back-billing before the tick be refused?
2. **Owner-occupier leases.** An owner living in their own flat is recorded as a Lease with rent 0. That is now refused on a non-PM unit like any lease, so Hodan cannot be shown as owner-occupier of flat 1 in Property Management. Intended?
3. **Leases and reservations that already sit on a non-PM unit** (a unit left unticked while let). Renewing or changing dates, activating, swapping two let units, and converting, refunding or forfeiting a reservation are NOT refused: I treated them as settling existing business. There is no separate renewal action; a renewal is a date change on the lease. Should a date extension be refused too?
4. **"Today" for the owner charge (A1, A2).** I used the Company's today, not the expense's or usage's date. A back-dated expense on a unit that has since left Property Management is refused; one on a unit that has since joined is allowed. Should the document's own date decide, as the period's first day does for the run?
5. **The administrator's building report and buildings list** were left whole (the ruling names only the occupancy report, vacancy report and dashboard). The administrator's building report still reads Dayax as 3 of 10 occupied. Change it?
6. **Owner invoices that already exist** for non-PM units (raised before this change) are not cancelled, and the overdue job will still chase them. Cancel them by hand, or leave?
7. **The Mandate disagreement (ledger read B1).** The six flats carry open Management Mandates because ADR-023 opens one on every Ownership write. ADR-007 says "in PM" means an active Mandate; the ruling says the per-unit role. The code now follows the role for everything in this report, and nothing here reads the Mandate. ADR-007 and ADR-023 need an amendment by the owner, or the mandate writer a change; I made neither.
8. **By address** (p3m question 6) is still open: a manager can open flat 1 or Hodan's page by typing its address. Not changed.
9. **`listManagerUnits` and `listManagerBuildings`** in `ManagerController.ts` are mounted on no route and were left alone.

## After the ledger review

Friday 13 November 2026. The review is `pmscope-ledger-review.md` (verdict: land after fixes). Fixed on the same branch, on top of 7d770aa, nothing merged in. New tip **644b42a**, pushed. Five commits, all authored `abdimalik`, none with a co-author or AI line. **Again nothing was run** (no `node_modules`): every test below was traced by hand through the fake, not executed. The orchestrator's run of 7d770aa (tsc 0, 2149 passed, golden master 28/31) does not cover these five commits.

| Commit | Finding | What changed |
|---|---|---|
| e3c3353 | F1 (and F2) | `areas/pm/pm-unit-scope.ts`: the `effectiveFrom <= day` filter on the period is gone. A building with ANY period row (begun, future or ended) is governed by its roles on every day. Before a period's first day no role is in force, so no unit of the building is in. |
| 3405f92 | F3 | A lease is judged on its own days: the role must be in force on the lease's first day and still in force on its last (an open-ended lease needs an open role). `services/lease.service.ts` `assertUnitMayBeLet` now takes the days; `runCreateLeaseTransaction` passes start to `leaseLastDay`, before and inside the transaction; `changeLeaseUnit` is judged from the later of today and the lease's start, through its last day. `createReservation` is judged on `holdFrom` to `holdUntil`. The predicate gained a `through` argument and accepts the day as a function of the Company's zone, so the zone is still read only after a period is found. |
| b9c2b1b | F4 | `services/owner-charge.service.ts`: `assertOwnerChargeUnitInPm` and `ownerChargeAllowedForUnit` take the date of the work and read it as the Company's business day. The expense passes `expenseDate ?? createdAt` (the service through `expense-money.service.ts`, the controller its parsed date); supply usage passes `usedAt`; the usage preview takes an optional `usedAt` (today when the form sends none). |
| edbba3b | F5 | `areas/pm/building-attachment.service.ts`: `attachPmBuilding` refuses, before the first write, when a unit of the building that is not named and holds no role of its own has an ACTIVE or PENDING lease or a HELD reservation. Code `UNIT_LET_OUTSIDE_PROPERTY_MANAGEMENT` (409), naming each unit and its reason. `changePmBuildingUnits` also refuses to take out a unit whose reservation is still HELD (a lease was already refused there by `UNIT_HAS_OPEN_LETTINGS`). |
| 644b42a | F10 | The mixed-owner test through generate and the posting. The other F10 tests went in with the finding they belong to. |

### F2, the named consequence for the owner

With F1, in a building that has a Property Management period, a charge run for a period whose first day is before the unit's role began bills that unit to nobody. **What a Company loses:** it can no longer back-bill the Owner Service Charge, in a ticked building, for any month that began before the tick's first day (or before a unit's own role began), even for an owner who really was being served then. Example: Dayax ticked from 10 August with flats 7 to 10. July and August (first day 1 August) can no longer be run or hand-invoiced for Zahra and Faarax; September is the first month billed. The same applies to a hand-made invoice (refused by name) and to owner charges for work dated before the role. A Company that needs those months must date the tick, or the unit's role, from the first day it wants to bill. Buildings with no period are not affected and bill by ownership as before. Nothing already issued is touched.

### Existing tests I changed, and why

All in my own Brief 17 files; no test that existed before this branch was edited.

- `areas/pm/pm-unit-scope.b17.test.ts`
  - "a period dated in the future changes nothing until its first day" asserted the F1 defect. Rewritten: with a future period all ten Dayax flats are outside until the first day, then the six.
  - "a period that begins before the building's own first day ... is billed by ownership, as before" asserted the F2 behaviour. Rewritten: July and August bill only Waberi; September bills the four; a hand-made July invoice for flat 7 is refused.
  - The exact refusal sentences for the lease and the reservation, because the words now say "for the days of this lease" and "for the days of this hold".
  - The `lease` and `reserve` helpers gained date arguments (defaults unchanged).
- `services/owner-charge.b17.test.ts`: the refusal sentence ("on the date of this work"); the ended-role test now passes the work date to the two helpers, since both gained that argument.
- `services/stock/supply-usage.b17.test.ts`: the refusal sentence; the preview helper passes `usedAt`.

### Tests added

- F1: a future-ticked building bills nobody before its first day and only the roles from it; a lease and a reservation on one of the six are refused in it.
- F3: a lease beginning after the role ends, running past it, ending on the role's end day, or open-ended over an ending role is refused, and one ending the day before is made; a back-dated start before the role is refused; an open-ended lease on an open role is made; in a future-ticked building a lease from the role's first day is made and one before it refused; a lease is not moved onto a flat whose role ends first, and days before today are not asked about; a reservation running past the role is refused and one inside it is taken.
- F4: work dated before the unit joined is refused although the unit is in today, and work dated under the agreement is charged although the unit has since left (expense and supply usage, both directions); the preview offers the box for the day of use.
- F5 (`areas/pm/building-attachment.b17.test.ts`, new): the Waberi scenario refused by name with nothing written; a pending lease and a held reservation; accepted once the unit is named, or the letting is over; a let unit with a role of its own is not "left out"; the Dayax tick (four of ten, before any lease) unchanged; the later edit and a held reservation.
- F10: the inside-transaction lease re-check (the role is ended between the outside check and the transaction, by wrapping `ensureUnitLettingGuard` in the test); the expense handler's 409 body with the code, the date deciding in the handler, and the two older 400 answers unchanged (`controller/admin/expense/expense-owner-charge.b17.test.ts`, new); the mixed owner through generate and the posting; refund and forfeit of a reservation on a unit that has since left; editing an existing charge.
- **Not added:** converting a reservation on a unit that has since left. It needs a lease with a deposit invoice and the rent books; not cheap in this world. Convert is unchanged by this branch.

### Things to know

- **The lease picker is still today-based.** In a building ticked for the future it offers none of that building's flats until the first day, although the service would accept a lease that starts on or after a role's first day. The form cannot know the lease dates when it lists units. Staff can type nothing wrong; they may find the list emptier than the service is strict.
- **The manager's lists and the administrator's reports in a future-ticked building** now show none of its units until the first day (F1 applies to every reader of the predicate).
- **F5 and existing tests.** I read `building-attachment.bulk.test.ts` and searched `.guard.test.ts` and `.service.test.ts`: none ticks a building while an un-named unit has a lease or reservation, so none should move. Not run.
- **F5 does not cover `endPmBuilding`** for held reservations (it already refuses leases, unpaid invoices and owner balances). Ending a building's period with a reservation still HELD on a unit is still possible; say if you want that refused too.
- **Possible compile points:** the cast `(data.expenseDate as Date | undefined)` in `ExpenseController.ts` (update path); the wrapped `ensureUnitLettingGuard` mock's parameter type in the test.

### Not fixed, as instructed

- **F6** The inside-transaction re-check does not close the race with a concurrent detach (the detach claims no letting guard), and `changeLeaseUnit` and `createReservation` have no inside re-check.
- **F7** Owner invoices that already exist on non-PM units are still chased by the overdue job; no listing was built.
- **F8** The occupancy trend applies today's roles to past months, and the administrator's dashboard shows the register total beside Property Management occupancy.
- **F9** A manager can still open one of the six, or its owner, by address (read only).
- The reviewer's aside: `owner-charge.service.ts` reverses an Owner Charge by setting `isDeleted` on the ledger row. Pre-existing, untouched.

Questions 1 and 4 of section 6 are now answered by F2 and F4. Questions 2, 3 and 5 to 9 stand.
