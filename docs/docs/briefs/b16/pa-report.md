# Brief 16, builder PA (Property Management building attachment API, and the building-page read): report

Branch `spike/b16-pa`, tip **b47d22b**, cut from `origin/spike/b16-int4` @ 9b3fb8f. Worktree `C:\dev\sukaan-wt\b16-pa`. Pushed. Three commits, named files only, author abdimalik, no attribution line.

**Nothing was run.** No node_modules: no tsc, no vitest, no prisma, no mongod. Everything below was checked by reading. **The branch does not compile alone**: `src/routes/admin/building/BuildingBusinesses.Routes.ts` imports `readSalesBuildingPeriods` and `readAssocBuildingPeriods`, which the sales and assoc builders are writing. The orchestrator's merge of the three is the first time it compiles.

Shape copied: `src/areas/pm/rental-unit.service.ts` (service) and the inventory-item handlers of `src/areas/sales/sales.controller.ts` (controller); the composition follows `routes/admin/unit/UnitHandover.Routes.ts` with `controller/admin/unit/UnitHandoverController.ts`.

## 1. Commits and files

| Commit | Files |
|---|---|
| fd9a443 | `src/areas/pm/building-attachment.service.ts` (bulk actions appended), `src/areas/pm/building-attachment.validation.ts` (new), `src/areas/pm/building-attachment.bulk.test.ts` (new), `src/areas/pm/building-attachment.service.test.ts` (S's test: one `vi.mock` of the global client added), `src/areas/pm/unit-handover.ts` (ONE change: `MONEY_EPSILON` is now exported) |
| feae215 | `src/areas/core/building-businesses.ts` + `.test.ts` (new), `src/areas/platform/access/module-use.ts` + `.test.ts` (new), `src/controller/admin/building/BuildingBusinessesController.ts` (new) |
| b47d22b | `src/areas/pm/building-attachment.controller.ts` (new), `src/routes/admin/building/PmBuildingAttachment.Routes.ts` (new), `src/routes/admin/building/BuildingBusinesses.Routes.ts` (new), `src/routes/admin/index.ts` (two imports, two mounts, in a `brief 16 PA` block) |

No `code-area-map.ts` line was needed: the pm controller is under `src/areas/pm/**`, the core controller under `src/controller/admin/building/**` (already core), and the two routes files are composition roots.

## 2. Part 1, contract 3.3

All in `src/areas/pm/building-attachment.service.ts`, still the only writer of `pm_building_attachments`. Every function takes the caller's transaction.

| Function | What it does |
|---|---|
| `attachPmBuilding(db, {companyId, buildingId, effectiveFrom, unitIds, byUserId?})` | Checks the Building and every unit id, then opens the period row, then calls `attachRentalUnit` for each named Unit with no open `RentalUnit` row. Returns `{ attachment, attached, alreadyAttached, unitCount }`. |
| `changePmBuildingUnits(db, {companyId, buildingId, effectiveFrom, attach?, detach?, byUserId?})` | Needs the open attachment. All checks run before the first write. Detaches through `detachRentalUnit`, attaches through `attachRentalUnit`. The period row is not written. Returns `{ attachment, attached, alreadyAttached, detached }`. |
| `endPmBuilding(db, {companyId, buildingId, effectiveTo, byUserId?})` | Core rule first, then the open-lettings test over the Building's Units that hold an open `RentalUnit` row, then `detachRentalUnit` for each, then the period row is closed. Returns `{ attachment, detached }`. |
| `readPmBuildingPeriods(db, companyId, buildingId)` | Exactly `{ id, effectiveFrom, effectiveTo, unitCount, unitIds }`, ISO strings, oldest first; `unitIds` are the Building's live Units with a `RentalUnit` row overlapping the period (half-open), in Unit-number order. Throws `BuildingNotFoundError` for a Building that is not the Company's. |
| `openLettingsOfUnits(db, {companyId, units, on})` | The test behind both refusals (exported so it can be reviewed and reused). |

### Endpoints and refusal codes (all under `/api/v1/admin`, not module-gated)

| Endpoint | Success | Refusals |
|---|---|---|
| `GET /pm/buildings/:buildingId/attachments` | 200 `{ success, data: { periods } }` | 404 `BUILDING_NOT_FOUND` |
| `POST /pm/buildings/:buildingId/attachment` `{ effectiveFrom, unitIds }` | 201 | 400 `VALIDATION_FAILED`; 404 `BUILDING_NOT_FOUND`; 409 `UNIT_NOT_IN_BUILDING` (details `units: [{ unitId, unitNumber }]`), `ALREADY_ATTACHED`, `ATTACH_INSIDE_PAST_PERIOD` (building or unit rule) |
| `POST /pm/buildings/:buildingId/attachment/units` `{ effectiveFrom, attach?, detach? }` | 200 | 400 `VALIDATION_FAILED` (no unit named; the same unit on both sides); 404 `BUILDING_NOT_FOUND`; 409 `NOT_ATTACHED` / `ALREADY_DETACHED` (no open period, or a unit to detach has no open row), `CHANGE_BEFORE_ATTACHMENT`, `UNIT_NOT_IN_BUILDING`, `UNIT_HAS_OPEN_LETTINGS` (details `units: [{ unitId, unitNumber, reasons, invoices }]`), `ATTACH_INSIDE_PAST_PERIOD`, `DETACH_BEFORE_ATTACH` |
| `POST /pm/buildings/:buildingId/attachment/end` `{ effectiveTo }` | 200 | 400 `VALIDATION_FAILED`; 404 `BUILDING_NOT_FOUND`; 409 `NOT_ATTACHED`, `ALREADY_DETACHED`, `DETACH_BEFORE_ATTACH`, `BUILDING_HAS_OPEN_LETTINGS` (same details) |

Every one can also answer 400 `PM_RULE_REFUSED` (a books rule met on the way: see 2.2) and 500 `INTERNAL_ERROR`. `reasons` values: `ACTIVE_OR_PENDING_LEASE`, `UNPAID_INVOICE`, `OWNER_BALANCE_NOT_PAID_OUT`.

Audit: `createAuditLog` after the transaction, entity type `PM_BUILDING_ATTACHMENT`, entity id the attachment's. Transactions run with `{ maxWait: 10_000, timeout: 30_000 }` as the unit handover does, because a tick writes a row and a Unit Event per Unit.

Dates: bodies are `YYYY-MM-DD` only. A timestamp, or a day that does not exist (`2026-02-31`), is a 400. The service passes every date through core's `toUtcDayKey`, and hands the same day key to the per-unit functions.

### 2.1 The open-lettings test, and what is reused

- **Lease ACTIVE or PENDING:** one read, the same predicate as the handover listener (`unit-handover.ts`, the `leased` count).
- **Unpaid invoice:** a CALL to the handover's own read, `ownerChangeBlockers(db, { companyId, unitId, transferDate: <the end day> })` (R6-I-1, RUN-DECISIONS I-6). Its `openBeforeTransfer` list plus the `issuedForLaterPeriods` entries with a balance over `MONEY_EPSILON` are together every non-cancelled invoice with a balance.
- **Owner balance not paid out: BUILT.** `findActiveUnitOwnerId` then `getOwnerBalance` (both existing pm reads), refused when the balance is over `MONEY_EPSILON`. No new money logic, no posting, no balance written.

### 2.2 Limits of that test, stated plainly

1. **The owner balance is per Owner, not per Unit.** The Owner Ledger keeps one running balance per Owner. So a Building cannot leave PM while the Company holds anything for the active Owner of one of its attached Units, even if that money was earned by a Unit in another Building. A per-unit owner balance does not exist and would be new money logic, so it was not written. If the owner wants the narrower rule, that is a question for him.
2. **Only Units with an open `RentalUnit` row are tested.** Nothing backfills `RentalUnit` (ruling D2), so a Unit of the Building that has a Lease but was never ticked does not block the end. That follows the contract ("any attached unit"), but on existing data it means the refusal covers only what the tick attached.
3. `ownerChangeBlockers` also runs the handover's other reads (unbilled days, not-posted invoices), which this test ignores. They cost queries per Unit, and one of them can raise the books' "Books Start Date is stored in an older form" error, answered here as 400 `PM_RULE_REFUSED` with the books' own sentence.
4. A Unit whose `RentalUnit` row began AFTER the end date makes the end refuse with the unit rule's `DETACH_BEFORE_ATTACH`, which does not name the Unit.

**Ledger review:** nothing is posted and no balance is written, but `openLettingsOfUnits` reads invoices and the owner ledger to decide a refusal. A read-through by the ledger reviewer is worth arranging.

## 3. Part 2, contract 3.4

- `src/areas/core/building-businesses.ts`: `readBuildingBusinesses(db, deps, { companyId, buildingId, actor })`. Reads the Building through `assertBuilding`; for each source asks the module use (switched modules only), and at `none` answers `{ business, name, use: "none", periods: [] }` WITHOUT calling that reader. PM is always `full` and nobody is asked about it. The entitlement decision is in this service-layer function, not only at the route.
- `src/controller/admin/building/BuildingBusinessesController.ts`: `makeBuildingBusinessesHandler(deps)`. Core: imports kernel and core only.
- `src/areas/platform/access/module-use.ts`: `moduleUseFor(actor, module)`. It is `checkModuleAccess(module, actor, "read")`, the function `requireModule` calls for a GET, folded to `full | read_only | none`. So it applies the deployment release, the Company's Current Use, the user's own grant and the role, and "one function gives the answer" still holds.
- `src/routes/admin/building/BuildingBusinesses.Routes.ts`: hands the handler `readSalesBuildingPeriods`, `readAssocBuildingPeriods`, `readPmBuildingPeriods`, the catalogue names and `moduleUseFor`. No Prisma delegate, no client import, no `$transaction`.
- Mounted at `/buildings/:buildingId/businesses`, not behind `requireModule`.

Answer: `{ success: true, data: { building: { id, name }, businesses: [{ business, name, use, periods }] } }`, in the order sales, assoc, pm. Refusal: 404 `BUILDING_NOT_FOUND`.

## 4. Tests written (none run)

- `src/areas/pm/building-attachment.bulk.test.ts` (FakePrisma `{schema:true}`; rows compared with `toMatchObject`, never by key list): four of ten attached and counted, with one already attached by an earlier per-unit attach; a Unit of another Building refused by number with nothing written, and another Company's Unit refused and not named; a second open period refused; end refused with an ACTIVE Lease naming the Unit, nothing changed; end refused for a PENDING Lease, an unpaid Invoice and an owner balance, each named; end closes the rows and the period, nothing deleted; a re-attach is a new row and the two periods read 4 and 2; unit changes; the three request bodies.
- `src/areas/core/building-businesses.test.ts`: the shape; `use: "none"` with no periods and the reader never called (recorded calls); neither module; a Building of another Company.
- `src/areas/platform/access/module-use.test.ts`: follows the Entitlement; a module the Company has but this user was not granted is `none` for that user only; fails closed.
- **No mongo case.** The neighbour `areas/sales/role-tables.mongo.test.ts` has one; I could not run a mongod, and an unrun mongo test proves nothing, so I did not write one. The fake does not exercise Prisma's ObjectId validation or the real interactive-transaction timeout on a large Building: both want a live run.

## 5. For the orchestrator

### 5.1 PM route characterisation fixture (`pm-routes-at-b12-integration.json`): keys to append

```
GET /pm/buildings/:buildingId/attachments
POST /pm/buildings/:buildingId/attachment
POST /pm/buildings/:buildingId/attachment/units
POST /pm/buildings/:buildingId/attachment/end
GET /buildings/:buildingId/businesses      <- see the decision below
```

**A decision is needed on the fifth.** `GET /buildings/:buildingId/businesses` is not in the test's `NOT_PM` list, so the walker treats it as a PM route. But its answer depends on Entitlement rows by design, and the characterisation's second sweep seeds `sales: active` and expects every answer to equal the fixture. With `ENABLED_MODULES` unset in the test process both sweeps answer `none` and it passes; if the gate's shell exports `ENABLED_MODULES=assoc,sales` (the demo does), the second sweep answers sales `full` and the test fails. I recommend adding `/^\/buildings\/:buildingId\/businesses$/` to `NOT_PM` in `src/routes/admin/pm-routes-characterisation.test.ts` (as Brief 15 A did for the timezone list) and appending only the four PM keys. I did not edit that test or the fixture.

### 5.2 `module-switch-proof.test.ts`: one deliberate pin update

The importer pin (the `toEqual([...])` at the first test of "the enumeration") needs one line, in sorted position after the two `association/` entries:

```
"src/routes/admin/building/BuildingBusinesses.Routes.ts",
```

I did not edit it: the sales and assoc builders' new route files change the same list, and three edits to one array would conflict. The 59-route count and the "no other admin route carries a module gate" test are not changed by my routes (none is gated, none is in a switched router).

### 5.3 Signatures the other two builders must match

`readSalesBuildingPeriods` and `readAssocBuildingPeriods` are called as `(db, companyId, buildingId)` and must return objects assignable to `{ id: string; effectiveFrom: string; effectiveTo: string | null; unitCount: number }` (extra fields pass through). A reader that returns `Date` objects will fail tsc at the routes file.

## 6. Where I departed from the task or the contract

1. **Response envelope.** The contract writes `→ { periods: [...] }` and `→ { building, businesses }`. I answer `{ success: true, data: { ... } }`, as every admin controller does. The web reads `data`.
2. **`moduleUse(companyId, capability)`** became `moduleUse(actor, capability)` with `actor = { id, role, companyId }`: the user's own grant cannot be read from a Company id alone.
3. **Where the pm controller lives.** `src/areas/pm/building-attachment.controller.ts`, beside its service, as `areas/sales/sales.controller.ts` is. The other pm controllers are under `src/controller/admin/lease|tenant|owner/**`, none of which fits a building.
4. **One existing PM file changed:** `MONEY_EPSILON` in `areas/pm/unit-handover.ts` gained `export` (and a one-line comment). No behaviour changes.
5. **S's test file** `building-attachment.service.test.ts` gained a `vi.mock("@/lib/prisma")`, because the service's import graph now reaches the global client.

## 7. Where my standing rules and the build disagree

- **"Entitlement and permission are checked in the service layer as well as the route."** For the building page read the entitlement IS checked in the service-layer function. For the PM writes there is no entitlement (ADR-027), and the service checks the Company scope (`assertBuilding`, every unit id). The ROLE (ADMIN) is checked only by the admin router: the pm services take no actor, as `rental-unit.service.ts` and the sales services do not. A job calling `attachPmBuilding` is held to the Company and Building rules but not to a role. Adding an actor to these services would be a new pattern in pm; I did not add it and am flagging it.
- **"One active role per unit per module, by a partial unique index."** Unchanged from the schema builder's report: "one open attachment per Building" is still a read-then-write check in the caller's transaction, with no database guard.

## 8. What the contract or task got wrong, or left open

1. The task says the businesses route is recorded by the PM fixture. It is, mechanically, but it is entitlement-dependent (5.1).
2. The contract's 3.3 lists no refusal codes for the attach or the unit change; the table in section 2 is what the code answers.
3. `rental-unit.service.ts`'s header still says "no PM screen or route attaches it". That is no longer true. I left the comment alone (an existing PM file).
4. Fields left out because they would need the building-level owner or the trading profit-and-loss: none.
