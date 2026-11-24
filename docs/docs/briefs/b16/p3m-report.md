# Brief 16 Phase 3, builder P3-M: the manager sees the whole building (defect 2 of dayax-report-2)

Friday 13 November 2026. API worktree `C:\dev\sukaan-wt\b16-sa`, branch `spike/b16-p3m`, cut from `phase-0/boundaries` @ 65a58c3. Web read at `C:\dev\sukaan-wt\b13-land-web` @ 4e10b07 (read only).

**Result in one line: STOPPED after diagnosis. Nothing was built, nothing committed, nothing pushed.** The brief said: if a rent, service charge or owner-service-charge run can bill a unit that has no Property Management role in an attached building, stop and report it. One can (section 3). The branch tip is still 65a58c3 and the working tree is clean.

Nothing was run (no node_modules). Everything below is from reading. Paths are relative to `src/` of the API unless prefixed WEB.

Read before starting: CONTEXT.md; ADR-001 to ADR-049 in full; `BRIEF-16-contracts.md`; `ROLE-TABLES-MAP.md`; `dayax-report-2.md`. `ALL-QUESTIONS-CLOSED.md` and `RUN-DECISIONS.md` were searched for manager, RentalUnit and building attachment, not read end to end (F-13, I-4, GU-2, SW-4 are the entries that bear on this).

Module whose shape the fix would copy: `utils/manager-scope.ts` (pm), the existing manager scoping helpers that the list handlers already call.

## 1. Diagnosis: what the manager's screens call

The web rewrites every `/api/v1/admin/...` call to `/api/v1/manager/...` on a building-manager page (WEB `lib/api-client.ts:100-101`). The manager's Units and Owners pages are the administrator's pages re-exported (WEB `app/dashboard/building_manager/units/page.tsx`, `owners/page.tsx`). So the manager and the administrator share the same handlers; the only difference is `req.managerScope`, set by `requireManagerScope` (`routes/manager/Manager.Routes.ts:62`, `utils/manager-scope.ts:78-87`) from the manager's staff assignments.

| Screen | Call | Handler | How it is scoped today |
|---|---|---|---|
| Units (floors) and the floor view | `GET /manager/units` (WEB `admin/units/_components/floor-utils.ts:118`, `FloorUnitsView.tsx:46`) | `listCompanyUnits`, `controller/admin/unit/UnitCompanyController.ts:114` (core) | `applyManagerBuildingId` at `:178` sets `where.buildingId` to the manager's buildings. Every live unit of the building is listed; "vacant" is "no active lease" (`utils/occupancy.ts`). No role is read. |
| Owners | `GET /manager/owners` (WEB `admin/owners/_components/List.tsx:56`) | `listOwners`, `controller/admin/owner/OwnerController.ts:62` (pm) | **Not scoped to the manager at all.** The `where` at `:88-110` is the Company's owner logins, narrowed by building only when the screen sends `buildingId`. A manager sees every owner of the Company. This is defect S3 (ADR-034 Tier 3: "about 14 controllers don't limit a building manager to their own buildings", deliberately left for Phase 1). |
| Dashboard tiles | `GET /manager/dashboard` (WEB `building_manager/page.tsx:219`) | `getManagerDashboard`, `controller/manager/ManagerController.ts:115` (pm) | `counts.units` at `:171-178` and the occupancy counts at `:226-231` count every live unit of the manager's buildings. The six flats are in "total units" and in "vacant". |
| Buildings list and building detail | `GET /manager/buildings`, `GET /manager/buildings/:id`, `GET /manager/buildings/:id/report` | `getAllBuildings` `:192`, `getBuildingById` `:302`, `getBuildingReport` `:904` in `controller/admin/building/BuildingController.ts` (core) | `units` at `:246-249` and `:338`, `metrics.totalUnits` at `:281`, `propertyOwners` at `:262-275`, the report's `totalUnits` and occupancy at `:959`, `:996`: all by building, no role. |
| Unit assignments (units with their owners) | `GET /manager/unit-assignments` | `listUnitAssignments`, `controller/admin/owner/UnitAssignmentController.ts:121`, and its totals `assignmentMeta` `:79-118` (pm) | By building (`managerBuildingIdFilter` `:145`). It would list units 1 to 6 with Hodan and Cali beside them. Not named in the defect, but it is a unit list and an owner list. |

Not used: `listManagerUnits` and `listManagerBuildings` in `ManagerController.ts:327, :373` are mounted on no route.

Nothing reads `RentalUnit` or `PmBuildingAttachment` outside `areas/pm/building-attachment.service.ts`, `rental-unit.service.ts` and the sale handover. That is the cause: the tick writes the per-unit role (`attachPmBuilding`, `building-attachment.service.ts:174-188`) and no Property Management reader looks at it (ruling D2 left the PM screens as they were).

## 2. Where the predicate would sit (designed, NOT built)

One helper in pm, and one request-level wrapper beside the existing manager helpers. No route added or re-ordered; no web change; no response gains or loses a field (ADR-018).

- New `areas/pm/pm-unit-scope.ts`: `unitIdsOutsidePm(db, companyId, buildingIds, on = new Date()): Promise<string[]>`.
  1. Read `pmBuildingAttachment` rows for those buildings. Keep the buildings with a row that has begun (`effectiveFrom <= on`), open or ended.
  2. **If there are none, return `[]` and read nothing else.** This is the control: a building with no attachment adds no clause to any query, so its lists are what they are today.
  3. Otherwise read the live units of those buildings and their `RentalUnit` rows; a role is in force when `effectiveFrom <= on` and `effectiveTo` is null, unset or after `on` (compared in code, as `building-attachment.service.ts:84, :113-114` does, because of MongoDB's null-or-unset). Return the units with none in force.
- In `utils/manager-scope.ts` (pm): `managerUnitIdsOutsidePm(req)`, which returns `[]` when there is no `req.managerScope` (an administrator), else calls the helper over the manager's buildings and keeps the answer on `req.managerScope` for the request. `UnitCompanyController.ts` and `BuildingController.ts` are core, and their import of `utils/manager-scope.ts` is already on the allowlist (`architecture/known-code-violations.ts:33, :51`), so no new crossing and no allowlist entry.
- Call sites, each adding a clause only when the list is not empty:
  - `UnitCompanyController.ts:178`: `where.id = { notIn }`.
  - `OwnerController.ts:88-110`: an `AND` that keeps an owner who has no live ownership, or at least one live ownership on a unit outside the list; and `unitId: { notIn }` inside the `buildingId` clause at `:94-99`.
  - `ManagerController.ts:171-178, :226-231`: the same `id: { notIn }` on both unit counts.
  - `BuildingController.ts:246-249, :262-275, :338, :959` and the `units` include of the report at `:940`.
  - `UnitAssignmentController.ts:83-95` and the list queries below `:161`.
- Tests planned (FakePrisma with `{ schema: true }`, the real handlers, `toMatchObject` only, in the style of `controller/admin/owner/owner-delete.b16.test.ts`): Dayax with ten units, an attachment and four roles: the manager's units list returns four, the owners list leaves out the two owners of the six, the dashboard counts four units and none vacant; the control: a second building with no attachment and no `RentalUnit` row lists every unit and owner, for the manager and for the administrator, and the helper makes no `rentalUnit` read for it; an ended attachment lists none; a role ended yesterday is out; the administrator's lists are unchanged for Dayax.
- Golden-master expectation if built this way: **nothing moves** (28/31 as now). The golden-master company has no `pm_building_attachments` row, so the helper returns `[]` after one empty read and every query is the one sent today. Not verified by a run.

## 3. Money: why I stopped

The brief's premise holds for rent and fails for the owner service charge.

**3.1 The Owner Service Charge (Management Charge, ADR-002) run bills by Ownership alone.** `services/owner-invoice/owner-invoice.service.ts`:
- `unitsHeldOnFirstDay` `:234-280` takes every Ownership of the Company that began before the period's second day, on a live unit, held by an owner login. No mandate, role or attachment is read (only the pro-rata refusal at `:270`).
- `previewOwnerInvoiceGeneration` `:526-594` makes one row per owner from that; `generateOwnerInvoices` `:597-652` creates an invoice for each READY row; `createOwnerInvoice` `:387-509` checks only that the owner held the unit on the first day (`:413-422`) and posts Owner Receivable against Owner Service Charge Income (`:487-493`). Routes: `routes/admin/financial/Financial.Routes.ts:160-164`, mounted for the administrator and for the manager (`Manager.Routes.ts:108`).
- For Dayax: Hodan Cumar (units 1 to 3) and Cali Nuur (4 to 6) hold Ownerships from 10 August, so from the September period they are rows in the run. As clicked in the demo the ten flats were auto-generated with no Unit Type (`BuildingController.ts:104-111`: `unitType: "Other"`, no `unitTypeId`), so they resolve no rate (`services/service-charge-rate.service.ts`) and each owner's row reads MISSING_RATES: "N unit(s) have no service charge rate — create this invoice manually" (`:616-620`). **They are billed as soon as** the flats are given a Unit Type that carries a rate (`POST /units/bulk-assign-type`), or a per-unit rate is set (`PUT /owners/:ownerId/units/:unitId/service-charge`), or someone uses New Owner Invoice for Hodan and types the rates (`draftOwnerInvoice` `:317` prefills her three flats). The result is the Company's own revenue charged to two owners who gave it no mandate.
- A manager may run it too. His scope is his buildings (`assertInScope` `:96`), and all of Hodan's units are in Dayax, so her row is in scope for Hassan.

**3.2 Rent is lease-driven, but nothing stops a lease on one of the six.** The runs read leases only: `services/financial/auto-invoice.service.ts:65-74`, `bulk-invoice-generate.service.ts:234-262` (preview) and `:753` (generate). Utility charges are billed on a lease's invoice (`services/utility/utility-charge.service.ts:162-179, :206-250`). So with no lease the six are not billed, as the brief expected. But `runCreateLeaseTransaction` (`services/lease.service.ts:170-232`) checks that the unit is the Company's, is vacant, the minimum term and the reservation hold. It reads neither `RentalUnit` nor the Mandate (ADR-007 says a lease may start only under an active Mandate; that check is not in the code). The administrator's lease form offers the six as vacant units (`UnitCompanyController.ts:155-169`, `forLeaseAssignment`). A lease on flat 1 would then be billed by the rent run and its service fee taken from Hodan's ledger.

**3.3 The two Property Management roles disagree on the six flats.** Each of the six has an open Management Mandate: the Mandate follows every Ownership write (`areas/pm/mandate/mandate.service.ts:284-286`, ADR-023/025), and the handover "into no business yet" still writes the Ownership. By ADR-007 ("in PM" means an active Mandate) the six are in Property Management; by the contract's law ("which units are in the business is always the per-unit role table") they are not. The money code follows neither: it follows Ownership and Lease.

**Why this stops the list fix as well, and is not only a separate note.**
1. The brief says stop. A filter is not a money change, but it would be built on a predicate (the `RentalUnit` role) that the money paths do not share, and which predicate decides "in Property Management" is exactly what the owner has to rule on. If the ruling is the Mandate, the helper in section 2 is wrong for these six.
2. Hiding makes the exposure harder to see. Today Hassan's Owners screen shows Hodan and Cali, and the Owner Invoices run shows them too. After the filter his Owners screen would not name them while his Owner Invoices run still would, and could bill them.

I did not change the owner invoice service or the lease service: both need a ledger review and a ruling first.

## 4. The administrator's side (reported, not changed)

The administrator's Property Management screens count the six non-PM flats of Dayax as vacant rentable units. None uses a shared helper that would make a one-line fix "clearly right", and a Company administrator also runs the Association and Real Estate lines, where all ten flats are his business, so I list them and change nothing.

| Where | File:line | What it does with the six |
|---|---|---|
| Units list | `UnitCompanyController.ts:159-192` | Lists all ten; six "vacant". Right as a register of units; wrong as "flats to let". |
| Lease form's unit picker ("Only vacant apartments are shown") | `UnitCompanyController.ts:155-169`; also `BuildingUnitController.ts:312-335` | Offers the six for a new lease (see 3.2). |
| Dashboard | `controller/admin/dashboard/DashboardController.ts:145-147, :236, :242-252` | Total units, vacant units and the per-building occupancy include the six: Dayax reads 4 of 10 occupied, not 4 of 4. |
| Occupancy report | `services/report/occupancy.service.ts:32-52, :192` | The same: by Company and building. |
| Vacancy report | `services/report/occupancy-vacancy.service.ts:39-56` | Lists the six as vacant units. |
| Building report | `BuildingController.ts:959, :996-999` | `occupancyRate` 0.4 for Dayax. |
| Owners list, unit assignments | `OwnerController.ts:88-110`; `UnitAssignmentController.ts:79-118` | Hodan and Cali listed as owners; right for a register of owners. |
| Rent run candidates | `bulk-invoice-generate.service.ts:234-262`; `auto-invoice.service.ts:65-74` | Not affected: leases only. |
| Owner Invoices run | `owner-invoice.service.ts:526-594` | Hodan and Cali are rows (section 3.1). |

## 5. What I could not verify

- Nothing was run: no test, no architecture test, no golden master.
- Whether the demo's Owner Invoices screen shows Hodan and Cali today as MISSING_RATES rows. The code says it does from the September period; nobody has clicked it.
- Whether `building-attachment-single-writer.test.ts` would accept a read of `pmBuildingAttachment` from a second pm file (it is written against writes; I did not read its scan rule line by line).
- The company's time zone in "in force today": the role dates are UTC-midnight day keys; the design compares them with the current instant, so in Mogadishu a period starting on the 1st comes into force at 03:00 local. Brief 15's business-day helpers may be the right clock.
- Whether the walkthrough's "Owners screen names: Hodan, Cali, Zahra, Faarax" was the whole list. By the code a manager's Owners screen lists every owner of the Company (section 1), so it should also have named the Waberi Heights owners.

## 6. Questions for the owner

1. **What makes a unit "in Property Management" for money and for screens: the per-unit role the tick writes (`RentalUnit`), or the Management Mandate?** Today the six flats have a Mandate and no role. One answer is needed for the lists, the Owner Service Charge run and the lease form.
2. **Owner Service Charge:** in a building that has a Property Management attachment, should the run (and New Owner Invoice) leave out units with no role in force? For buildings with no attachment it must stay as it is. This changes who is billed, so it needs a ledger review; I recommend yes, refused by name rather than skipped in silence when someone creates one by hand.
3. **Leases:** should a new lease be refused on a unit with no role in force in an attached building (`UNIT_NOT_IN_PROPERTY_MANAGEMENT`)? I recommend yes; it closes the only way rent can reach the six.
4. **The manager's Owners list is Company-wide today (S3, Phase 1).** For this defect, is it enough to leave out the owners whose only units are non-PM flats of the manager's own attached buildings (the design in section 2), or do you want the list limited to the manager's buildings now? The second is a behaviour change for every existing manager and moves S3 forward.
5. **Dates.** An attachment that has ended: the manager sees no unit of that building (every role was ended with it). An attachment dated in the future: nothing changes until its first day. Agreed?
6. **By address.** After the fix a manager could still open flat 1 or Hodan's page by typing its address (`denyIfManagerUnitDenied`, `utils/manager-scope.ts:144`, checks the building only). Close it now (it reaches every unit-keyed manager route), or leave it with S3?
7. **The administrator's Property Management counts** (section 4): should vacancy, occupancy and the lease picker count only units in Property Management for attached buildings? Each is its own small change; none was made.

## 7. If the answers are "the role table, and yes to 2 and 3"

The list fix is section 2 as written (about 60 lines and one test file, no route, no web change, golden master unmoved). The money fix is two more call sites of the same helper (`unitsHeldOnFirstDay` and `runCreateLeaseTransaction`), with a ledger review, fail-then-pass tests and the same control: a building with no attachment bills and lets exactly as today.
