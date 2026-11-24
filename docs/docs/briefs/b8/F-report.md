# Brief 8, section F: the role table and the listing — report

**Branch:** `sukaan-api` `spike/b8-f-sales-listing`, from `spike/three-lines-base` @ `9043585`. Worktree `C:\dev\sukaan-wt\b8-f`.
**Tip:** `de35112` (reopened fix on top of `bb120a0`), pushed.
**Mongod:** my own, port 27145, dbpath `C:\dev\sukaan-wt\.mongo-b8-f`, database `gm_b8f`. Stopped at the end.

## 1. Done against the brief's "done when"

| Done when | State | Evidence |
|---|---|---|
| A unit can hold `pm.rental_unit` and `sales.inventory_item` at once | **Done** | `src/routes/admin/sales/unit-two-roles.test.ts` (composition root): one Unit with an ACTIVE TENANT Lease gets an open `RentalUnit` and an open `SalesInventoryItem`; both are active on the same day on the same `unitId`; the Unit, Lease and LeaseTenant rows are byte-identical before and after; the listing reads `SUBJECT_TO_TENANCY` until the lease's end |
| The architecture test passes with `sales` in the register | **Done** | `SalesInventoryItem`, `Listing` → sales; `RentalUnit` → pm; prefixed collections. `npx vitest run src/architecture` passes (results below) |
| The test proves sales cannot read pm and pm cannot read sales | **Done** | 8 new tests in `architecture-negative.test.ts`, on the **real** models and the **real** files (edited in memory): schema both ways (implied link and declared relation), code both ways (model delegate and import), plus sales reaching pm's occupancy reader `src/utils/occupancy.ts`. A positive case shows the composition root may import both |

Also built, as asked:
- **`SalesInventoryItem`** (`sales_inventory_items`): effective-dated, half-open `[effectiveFrom, effectiveTo)`, attach and detach without touching the Unit, never deleted (a re-attach is a new row).
- **`Listing`** (`sales_listings`): `askingPriceMinor Int` (integer cents, ADR-010) with `currency` (the Company's at creation), `availableFrom`, `notes`, an explicit stored `state` (`DRAFT | LISTED | UNDER_OFFER | WITHDRAWN | SOLD`), `stateChangedAt`, `listedAt`. Possession is read, never stored.
- **`RentalUnit`** (`pm_rental_units`): the minimal pm role table (section 4).
- **The API**, behind the sales module switch and the ADMIN role, under `/api/v1/admin/sales` (section 5).
- **Unit Events for attach and detach** through the core Unit Event service (section 6).

## 2. The hard part: a Unit rented and for sale at once

**Both roles attach at once and nothing in sales touches the Lease.** The tenant keeps it; the buyer buys subject to it. The listing has to say so, and that is the question.

**What core exposes, and why none of it is lawful for this:**

| Route | Verdict |
|---|---|
| `Unit.status` (core model) | **Not lawful.** It is the Occupancy cache, classified pm by ADR-005 ("No module other than pm may ask core whether a Unit is occupied"). The architecture test would **not** see the read (field-level), which is why I added a check for it (below). It also has no end date. |
| `src/utils/occupancy.ts` | pm-mapped. sales importing it fails the test (proved by a negative test). |
| Core Unit Events (`LEASED`, `LEASE_TERMINATED`, `LEASE_RENEWED`) | **Lawful by the code map, but wrong on two counts.** (1) ADR-005 again: core would be answering occupancy, and ADR-012 says sales agents never see tenancy events. (2) It cannot be answered from them: the events deliberately leave out lease status (auto-expiry, PENDING) and `occupantType` (`unit-history-rules.ts` header), so they cannot tell a running tenant lease from an expired one or from an owner-occupier. |
| Staff-entered "subject to tenancy" on the listing | Lawful, but a second copy of a pm fact that goes stale the day the lease is renewed or terminated: a buyer would be told the wrong thing. Kept as the fallback in the round 6 candidate. |

**The route taken: the composition root.** `src/routes/admin/sales/Sales.Routes.ts` (unchecked by design, the place contracts §3 says modules meet) builds the sales controller with an injected reader, `(unit) => readTenancyEncumbrance(unit)`.
- `src/areas/pm/tenancy-encumbrance.ts` (pm, 33 lines) answers with pm's own rule (`pickActiveLease` from `utils/occupancy.ts`): `{ subjectToTenancy, tenancyEndsOn }`. A TENANT lease is an encumbrance; an owner-occupier's lease is not (the seller is the occupier). Nothing else crosses: no tenant, rent, lease id or arrears (tested: the response is checked not to contain them).
- `src/areas/sales/listing.service.ts` declares `TenancyEncumbranceReader` as a plain function type. sales imports nothing from pm; pm imports nothing from sales. With no reader, possession is `UNKNOWN`, never guessed.
- The response carries `possession: VACANT_POSSESSION | SUBJECT_TO_TENANCY | UNKNOWN` and `tenancyEndsOn` (null when open-ended).
- Contract A8 holds: the route file calls only exported Module functions and names no Prisma delegate.

**"Is it tenanted, and until when" comes from exactly:** the Unit's active Lease (`status ACTIVE`, not deleted, latest start), `occupantType === "TENANT"`, and its `endDate`, read by pm in `readTenancyEncumbrance`, called from the composition root.

**This departs from the brief's wording** ("through core or through platform, never through pm"). It is the only route that keeps ADR-005; the core route contradicts it. Filed as round 6 candidate R6-F-1.

**The new guard, `src/architecture/occupancy-boundary.ts`** (60 lines + 39 test lines). ADR-005's rule was unenforced for the new Modules: a sales or assoc file could `db.unit.findFirst({ select: { status: true } })` and the area check passes it, because reading Unit is allowed. The guard fails any sales or assoc file that names `status` or `occupancyType` in a call on the `unit` or `ownership` delegate, or inside a nested `unit`/`units`/`ownership`/`ownerships` object, or names the `UnitStatus` / `OccupancyType` enums. It passes on today's repository and has 4 negative cases. This also enforces contract A3's "no `status`" on Unit reads.

## 3. Reuse table (R5)

Line counts are `git diff --numstat` additions (deletions in brackets).

**Reused unchanged**

| File | Lines | Used for |
|---|---|---|
| `src/utils/occupancy.ts` (pm) | 189 | `pickActiveLease`: pm's rule for the active lease, behind the tenancy reader |
| `src/areas/core/unit-history.service.ts` existing writer pattern | 197 | Unit Event shape, origin, opaque source refs (extended, below) |
| `src/lib/prisma.ts` | 34 | the client, directly (R4) |
| `src/utils/logger.ts` | 204 | error logging |
| `src/utils/money.ts` | 33 | `formatMoney` for the display price |
| `src/utils/company-context.ts` | 10 | `getCompanyIdOrRespond` |
| `src/controller/global/audit/AuditLogController.ts` | 491 | `createAuditLog`, one row per write (see RUN-DECISIONS on A4) |
| `src/middlewares/auth.ts`, `company-access.ts` | 298 + 29 | authenticate, ADMIN, read-only company, via the admin router |
| zod, the `{ success, data }` / 400 / 404 / 409 controller pattern | — | as in `OwnershipController.ts`, `UnitCompanyController.ts` |
| `src/test-support/fake-prisma.ts` | 735 | every service and composition test |
| `src/architecture/{code-check,schema-check,areas}.ts` | 200 + 246 + 94 | unchanged checkers; the new tests drive them |
| The golden-master harness, the steps hook, the orchestrator's seed and baseline | — | unchanged |

**Extended or parameterised**

| File | Change |
|---|---|
| `src/areas/core/unit-history.service.ts` | +53: `recordUnitRoleChange`, the one writer of `ROLE_ATTACHED` / `ROLE_DETACHED` |
| `prisma/schema.prisma` | +89 (−2): two `UnitEventType` values; the F block (RentalUnit, SalesInventoryItem, ListingState, Listing); two doc comments on UnitEvent |
| `src/architecture/area-register.ts` | +14 (−3): three models in one marked block (A9) |
| `src/architecture/code-area-map.ts` | +6: `src/middlewares/module-switch.ts` → platform, explicitly (A2) |
| `src/routes/admin/index.ts` | +3: mount `/sales` |

**Lifted:** none. Nothing PM-owned had to move; the only pm code sales needs is reached through the composition root.

**New**

| File | Lines | Why it is new, not reused |
|---|---|---|
| `src/areas/core/unit-roles.ts` | 81 | The role-object rules (one open period, no overlap, half-open, never deleted). Did not exist. Written once, in core, for pm, sales **and assoc** (B can call it; `ASSOC_UNIT` is already a kind) |
| `src/areas/core/unit-role.service.ts` | 62 | `attachUnitRole` / `detachUnitRole`: the rules + the Unit Event, with each Module's table writes passed in as callbacks, so core names no module table |
| `src/areas/pm/rental-unit.service.ts` | 40 | pm's attach/detach: 2 calls into the core role service |
| `src/areas/pm/tenancy-encumbrance.ts` | 33 | pm's answer for a listing, over `utils/occupancy.ts` |
| `src/areas/sales/inventory-item.service.ts` | 66 | sales's attach/detach (core role service) + the open-listing guard |
| `src/areas/sales/listing-rules.ts` | 87 | the listing state machine, price rule, possession (pure) |
| `src/areas/sales/listing.service.ts` | 156 | create, read, list, update, transition |
| `src/areas/sales/sales.validation.ts` | 36 | zod bodies |
| `src/areas/sales/sales.controller.ts` | 197 | 8 handlers in the existing controller pattern |
| `src/middlewares/module-switch.ts` | 36 | the switch did not exist (section 8) |
| `src/routes/admin/sales/Sales.Routes.ts` | 32 | routes + the composition |
| `src/architecture/occupancy-boundary.ts` | 60 | the ADR-005 guard |

**Totals.** Production: **new 886** (core 143, pm 73, sales 542, platform 36, composition root 32, architecture 60); **extended 165** (schema 89, core service 53, register/map/index 23); **lifted 0**; **reused unchanged ~2,800** lines across the files above. Tests: **500** new lines (6 files). Of the 542 sales lines, 197 are HTTP handler boilerplate in the existing pattern and 345 are the domain (inventory role, listing state, price, possession).

## 4. RentalUnit: what it is, and what it does NOT do

- **Is:** `pm_rental_units`, `{ id, companyId, unitId, effectiveFrom, effectiveTo?, attachedByUserId?, detachedByUserId?, createdAt, updatedAt }`, with `attachRentalUnit` / `detachRentalUnit` / `listRentalUnitPeriods` in `src/areas/pm/rental-unit.service.ts`, going through the same core role rules and writing `ROLE_ATTACHED`/`ROLE_DETACHED` with `module: "pm"`, `sourceKind: "PM_RENTAL_UNIT"`.
- **Does not:** hold any rental field (rents, `serviceChargeOverride`, the Occupancy cache all stay on Unit); have a row for any existing Unit (no backfill was written or run); get read or written by any existing PM code, route or screen. PM behaviour is unchanged, and the golden master proves it (31/31).
- **Step 9 must:** backfill one open row per live Unit PM manages (dated from the Unit's first Lease or its creation, R6-F-2), carry the ADR-005 rental fields onto it, repoint PM's readers and writers, and decide whether PM attaches it on Unit creation. The backfill also writes one `ROLE_ATTACHED` per row (origin BACKFILL, so the step 7 down script's rule still applies).

## 5. The API (`/api/v1/admin/sales`, ADMIN, `ENABLED_MODULES` must contain `sales`)

| Method, path | Does |
|---|---|
| `POST /units/:unitId/inventory-item` `{ effectiveFrom? }` | attach (201; 409 `ALREADY_ATTACHED` / `ATTACH_INSIDE_PAST_PERIOD`; 404 unit) |
| `POST /units/:unitId/inventory-item/detach` `{ effectiveTo? }` | detach (409 `OPEN_LISTING`, `NOT_ATTACHED`, `ALREADY_DETACHED`, `DETACH_BEFORE_ATTACH`) |
| `GET /units/:unitId/inventory-items` | every period, closed ones included |
| `POST /listings` `{ unitId, askingPriceMinor, availableFrom?, notes?, state?: DRAFT\|LISTED }` | create (409 `NO_INVENTORY_ITEM`, `OPEN_LISTING_EXISTS`; 400 non-integer price) |
| `GET /listings?state=&open=&unitId=&page=&limit=` | list, with `pagination` |
| `GET /listings/:listingId` | read |
| `PATCH /listings/:listingId` `{ askingPriceMinor?, availableFrom?, notes? }` | update (409 `PRICE_FROZEN` when UNDER_OFFER or SOLD) |
| `POST /listings/:listingId/state` `{ to: LISTED\|WITHDRAWN }` | staff moves |

Every listing response carries `askingPriceMinor`, `currency`, `askingPrice` (formatted), `possession`, `tenancyEndsOn`. Every write leaves an audit row.

## 6. Interfaces for G, H and I (write against these)

**Unit Event types (for I's role-history read):**

| type | module | sourceKind | sourceRef | occurredOn | summary.facts |
|---|---|---|---|---|---|
| `ROLE_ATTACHED` | `pm` / `sales` / `assoc` | `PM_RENTAL_UNIT` / `SALES_INVENTORY_ITEM` / `ASSOC_UNIT` | the role row id | effectiveFrom | `{ type, role, effectiveFrom, effectiveTo: null }` |
| `ROLE_DETACHED` | same | same | same row id | effectiveTo | `{ type, role, effectiveFrom, effectiveTo }` |

`origin: RECORDED`, `personIds: []`. Written only by `recordUnitRoleChange` (core), called only through `attachUnitRole` / `detachUnitRole`. They never enter the Ownership/Lease fold (`recordSourceStates` reads by sourceKind; `foldEvents` leaves unknown kinds at null; tested). **B:** to use `ASSOC_UNIT`, call `attachUnitRole(db, { …, kind: "ASSOC_UNIT" }, { periods, create })` from your `AssocUnit` service.

**Exports:**
- `src/areas/sales/inventory-item.service.ts`: `attachInventoryItem(db, { companyId, unitId, effectiveFrom, byUserId? })`, `detachInventoryItem(db, { companyId, unitId, effectiveTo, byUserId? })` (refuses while a listing is DRAFT, LISTED or UNDER_OFFER), `activeInventoryItem(db, companyId, unitId)`, `listInventoryItemPeriods(...)`.
- `src/areas/sales/listing.service.ts`: `transitionListing(db, { companyId, listingId, to, by: "DEAL", now? })` for G: `LISTED → UNDER_OFFER`, `UNDER_OFFER → LISTED` (fell through), `UNDER_OFFER → SOLD` (closing). Conditional update, so two writers cannot both move it. Staff cannot withdraw a listing UNDER_OFFER.
- `src/areas/pm/rental-unit.service.ts`: `attachRentalUnit`, `detachRentalUnit`, `listRentalUnitPeriods` for I's sales → pm handover.
- `src/areas/core/unit-roles.ts`: `activePeriod`, `isActiveAt`, `UNIT_ROLE_KINDS`.
- **Field names (A1):** `SalesInventoryItem` and `Listing.salesInventoryItemId`. G's and I's stubs must use these.

## 7. Golden master and architecture test

- **Baseline:** the orchestrator's `C:\dev\sukaan-wt\three-base\golden-master-out\base-steps` (9043585, `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts --from-seed t2-seed`). Seed copied into my worktree.
- **Candidate 1** (all production code, before the last test fixes and a null-check in `unit-roles.ts`): `--from-seed golden-master-out/t2-seed`, same hook, my mongod: run exit 0, **31/31 files identical**, compare exit 0, leak check clean.
- **Candidate 2** (the committed tree, `bb120a0`): same run, **31/31 files identical**, compare exit 0, leak check clean. Outputs in the b8-f worktree, golden-master-out/f-cand2 (not committed).
- **Architecture test** (`src/architecture`, inside the full run on `bb120a0`): `architecture.test.ts` 13/13, `architecture-negative.test.ts` 50/50 (8 new), `occupancy-boundary.test.ts` 5/5 (new): **68/68**. Base was 55.
- `npx tsc --noEmit`: clean.

## 8. Tests

`src/areas/core/unit-roles.test.ts` (5), `src/areas/sales/sales.service.test.ts` (8), `src/routes/admin/sales/unit-two-roles.test.ts` (4, the composition), `src/middlewares/module-switch.test.ts` (2), `src/architecture/occupancy-boundary.test.ts` (5), 8 new in `architecture-negative.test.ts`.

**Full suite on `bb120a0`:** 1016 passed, 24 skipped, 1 failed by timeout: `ownership-single-writer.test.ts` took 6.9 s against the 5 s default under tonight's load (it scans every file). It passes alone with `--testTimeout=120000` (4/4). Not caused by F, but my 18 new files make the scan a little longer; worth a per-test timeout on that one test at integration. `tsc --noEmit` clean.

**Correction to the commit message:** it says the architecture test was "3 files, 64 tests"; that count mixed in sales test files. The exact figure is 68/68 in the three architecture files, above.

## RUN-DECISIONS

- F: Role periods are half-open `[effectiveFrom, effectiveTo)`; a detach and the next attach may share a date. Smaller than inclusive end dates, which need a day arithmetic convention.
- F: The role rules and the attach/detach Unit Event are one core service with the Module's table writes passed as callbacks, so pm, sales and assoc share one implementation and core names no module table.
- F: One open listing per inventory item; an inventory item with an open listing cannot be detached. Smaller than cascading a withdraw.
- F: Listing states DRAFT/LISTED/UNDER_OFFER/WITHDRAWN/SOLD, with staff moves and deal moves separated; staff cannot withdraw a listing UNDER_OFFER.
- F: Asking price is frozen while UNDER_OFFER or SOLD.
- F: The listing stores the Company's currency at creation beside `askingPriceMinor`, so a later currency change cannot silently re-denominate a price.
- F: The API takes the price as integer cents (`askingPriceMinor`) and rejects decimals with 400; no float conversion on the way in.
- F: `Listing.salesInventoryItemId` is a plain scalar with no `@relation`, even within sales, to follow A3 to the letter and add no mirror list anywhere.
- F: The module switch is an operator setting, `ENABLED_MODULES` (default: every new Module off), behind `requireModule("sales")`; step 12 swaps `isModuleEnabled` for the Entitlement without touching routes. Smaller than a schema field on CompanySettings, which would also touch a platform model in the golden master.
- F: Audit rows use `createAuditLog` (platform-mapped, `src/controller/global/audit/`), not `src/lib/audit-logger.ts` named in A4, because the lib writer leaves `AuditLog.companyId` empty (it puts it in metadata only), so sales rows would vanish from the company's audit screen. The same writer the core Ownership controller uses.
- F: Possession is computed at read time, never stored on the listing (no stale copy).
- F: An owner-occupier's active lease is not a tenancy encumbrance for a sale (the seller is the occupier): possession reads VACANT_POSSESSION.

## Round 6 candidates

**R6-F-1. Where a sales listing learns that a Unit is tenanted.** *(contradicts an accepted ADR either way it is read; a buyer would notice)*
- **Question.** The brief says the listing's occupancy comes "through core or through platform, never through pm". ADR-005 says no module other than pm may ask core whether a Unit is occupied, and ADR-012 says sales agents never see tenancy events. They cannot both hold.
- **Options.** (a) The composition root calls pm's `readTenancyEncumbrance` and hands sales a plain value (`subjectToTenancy`, `tenancyEndsOn`), no identities. (b) A core read over Lease Unit Events: lawful by the code map, but contradicts ADR-005/ADR-012 and cannot tell an active lease from an expired one or an owner-occupier. (c) Staff type "subject to tenancy until D" on the listing: lawful, but goes stale when the lease is renewed or ends.
- **Default followed:** (a). Built and tested.
- **If wrong:** under (b), a core `unitEncumbrance(unitId)` over events, plus `occupantType` and status changes in the event facts (a step 7 change); under (c), two listing fields and a staff form. Either is a few hours; nothing stored today has to be migrated, because possession is never stored.

**R6-F-2. Backfilling `RentalUnit` for existing Units.** *(the client's real data; not run)*
- **Question.** Which existing Units get an open `pm_rental_units` row, dated from when?
- **Options.** (a) Every non-deleted Unit, from its earliest Lease start, else its `createdAt`. (b) Only Units with at least one Lease. (c) Every non-deleted Unit, from `createdAt`.
- **Default followed:** none run. Recommend (a) at step 9, written as a `GM_BEFORE_EXERCISE`-runnable up/down pair with `ROLE_ATTACHED` events of origin BACKFILL.
- **If wrong:** the role history I's read shows starts at the wrong date; nothing PM does reads it before step 9.

## Wrong in the brief, and why

1. **"Per-company module switches" and "entitlements" are listed as built. They are not.** No route checks a module switch or an Entitlement; `Entitlement` is reserved in platform for step 12 (`area-register.ts` RESERVED_PLACEMENTS). I built the smallest switch (section 8 / RUN-DECISIONS). **B, G, H and I will hit the same gap**: they should mount `requireModule("assoc" | "sales")` from `src/middlewares/module-switch.ts` rather than invent their own, or integration will find several.
2. **"`sales.inventory_item`" collides with stock's `InventoryItem`** (fixed by A1; I had already named it `SalesInventoryItem`).
3. **"Through core or through platform, never through pm"** conflicts with ADR-005 (R6-F-1).
4. **"Reuse money.ts conventions" for minor units:** `money.ts` has no minor-unit helpers; the integer-cents convention lives in books (`journal-rules.ts` `toCents`). The listing stores integer cents directly and formats with `money.ts`.

## What contract amendment 1 made me redo

- A1: renamed the reference field `inventoryItemId` → `salesInventoryItemId` (schema, two services, tests).
- A3: dropped the within-sales `@relation` from Listing to SalesInventoryItem (and its `listings` mirror). Unit reads already used `select: { id: true }` only.
- A8: the route file no longer imports `prisma`; `readTenancyEncumbrance(unit, db = prisma)` takes the client by default.
- A9: moved my register lines into one `// ----- brief 8 section F -----` block, and the code-map line into one.
- A2: added the explicit `module-switch.ts` line.

## Commits

- `bb120a0` Brief 8 F (one commit; golden master 31/31 identical; architecture 68/68). Pushed to `origin/spike/b8-f-sales-listing`. No force-push, no merge, no branch deleted. Committed as abdimalik, no co-author line.
- `de35112` Brief 8 F reopened (the null-field fix; golden master 31/31 identical; architecture 68/68). Pushed, fast-forward.
- My mongod on 27145 is stopped (`status`: not running).

## Refused operations and process notes

- **Refused:** `rm -rf golden-master-out/*` in my worktree (the safety check could not resolve the glob after a `cd`). Not worked around; I wrote to new output names instead. The stale outputs `f-base*`, `fb-*`, `fs-*` in `C:\dev\sukaan-wt\b8-f\golden-master-out\` are mine and can be deleted by hand.
- My own first baseline attempt failed on the transient "not primary" and a missing Prisma client (npm ci still running); I stopped it, and its orphaned ts-node process (my own), when the orchestrator's baseline arrived.

## Reopened (08:10–08:30): open role rows did not match on MongoDB

**The defect (found by section I on a real mongod).** Prisma's `where: { effectiveTo: null }` does not match a MongoDB document that lacks the field. The `SalesInventoryItem` and `RentalUnit` creates did not write `effectiveTo`, so `activeInventoryItem` returned nothing straight after an attach. Section I saw `NOT_IN_SALES` as a result. My tests missed it because the in-memory fake treats a missing field as null. It also hid the same gap in reverse: the fake returned `undefined` for unwritten fields, which is why my first service tests needed `== null` in `unit-roles.ts`.

**The fix, `de35112` (a new commit; no amend, no force-push):**
- (a) Every role-table create writes `effectiveTo: null`, `attachedByUserId` and `detachedByUserId` explicitly (`inventory-item.service.ts`, `rental-unit.service.ts`). The `Listing` create writes `listedAt`, `availableFrom`, `notes` and `createdByUserId` explicitly too.
- (b) The only `x: null` query, `activeInventoryItem`, now uses the codebase convention `OR: [{ effectiveTo: null }, { effectiveTo: { isSet: false } }]` (`books.service.ts:259`), so a row written before the fix still matches. Nothing else in F queries an optional field as null: pm reads its periods with `findMany` and picks the open one in memory, with `== null`.
- (c) New `src/areas/sales/role-tables.mongo.test.ts`, in the `*.mongo.test.ts` pattern (`TIER2_INDEX_TEST_URL`, 127.0.0.1 only, its own database dropped per case). It covers, on a real mongod (27145): attach and then `activeInventoryItem` finds the row; the raw document holds `effectiveTo: null`; a listing can be created right away; detach and then reattach; a legacy row with no `effectiveTo` field is still found and refuses a second attach; RentalUnit and SalesInventoryItem are both open on one Unit; RentalUnit detaches and reattaches. **3/3 passed.** It is skipped without the URL, like its siblings.
- (d) The commit message gives the architecture figure correctly: **68/68** (13 + 50 + 5). `bb120a0`'s message said 64.

**Results on `de35112`.**
- Golden master: steps hook, `--from-seed t2-seed`, my mongod, compared with `three-base/golden-master-out/base-steps`: **31/31 identical**, compare exit 0, leak check clean (`f-cand3`). Run inside GM slot 1, 08:19–08:24, and the slot was released.
- Architecture test 68/68. `tsc --noEmit` clean. Sales and composition tests 13/13, plus the mongo test 3/3.
- `git stash` was not used. The mongod is stopped.

**For G and I:** nothing in the interface changed. Rows that a stub wrote before this fix, without `effectiveTo`, are still treated as open.
