# Phase 2, module 1 — buildings/core: the plan

**Written 6 December 2026 against `main` at `9160257e`.** Every `file:line` below is at that ref.
A plan, not code. It answers six questions and ends with tickets and owner questions. Paths are
relative to the repository root; `api/` means `apps/api/`.

The standing instruction this plan serves is `RUN.md` §3 (Phase 2): *"writes that do not touch money,
module by module behind the gateway, buildings/core first … a module enters Phase 2 only when every one
of its read routes counts in the coverage gate's COVERED union … the old Express route is deleted the
same day its replacement lands … backlog item 1 is built in from the start."*

---

## 0. The four facts that shape everything else

1. **There is no NestJS application in this repository.** No `@nestjs/*` dependency in any
   `package.json`; `api/package.json` is `skyproperty-backend`, *"Express, TypeScript, and Prisma"*,
   on `express ^4.18.2` (`api/package.json:85`). The app is built at `api/src/index.ts:58`
   (`const app = express()`) and listens at `:342`; nothing exports it.
2. **There is no gateway and no route recorder.** Ticket 24 (`docs/docs/plans/migration/24-gateway-and-route-recorder.md:7`)
   is unbuilt; `DEPENDENCIES.md:198-200` lists 24, 25 (the pilot port) and 26 (*port the core records*)
   as blocked. The dependency rule (ticket 23, `presentation/` / `infrastructure/` imports) is also
   unbuilt: nothing under `api/src/architecture/` mentions those folders.
3. **Phase 1 "answers from PostgreSQL" means the Express handlers on the PostgreSQL Prisma client.**
   One environment variable picks the client (`api/src/lib/db-provider.ts:12`,
   `api/src/lib/prisma.ts:11-28`); the harness serves *"the APPLICATION'S OWN routers at the
   APPLICATION'S OWN paths"* (`api/scripts/postgres-boot/lane-mounts.ts:1-6`). The comparator is
   GET-only by construction (`api/scripts/ab-comparator/route-table.ts:89`). **No write has ever been
   compared, on either stack.**
4. **No guard comes with a route.** A NestJS route never passes the Express router chain
   (`routes/admin/index.ts:100-104`: `authenticate`, `requireWritableCompany`, `authorize(ADMIN)`;
   `routes/manager/Manager.Routes.ts:60-62`: `requireWritableCompany`, `checkRole([MANAGER])`,
   `requireManagerScope`). Every port reproduces them, and the comparator proves each refusal.

So Phase 2's first module is also the first NestJS code, the first gateway and the first write oracle.
The tickets in §6 are ordered so that each of those is proven on its own before a route moves.

---

## 1. What "buildings/core" is

### 1.1 The boundary

The area map assigns the HTTP layer to `core` by folder (`api/src/architecture/code-area-map.ts:232-240`):
`src/controller/admin/{building,unit,unit-type,facility}/**` and `src/validation/admin/{building,unit,unit-type}/**`,
plus everything under `src/areas/core/**` (`:23`) and named files (`:182-190`, e.g.
`ownership-creation.service.ts`, `building-access.ts`). One file in the building folder is carved out
to `pm`: `BuildingMaintenanceController.ts` (`:126`). The routes file says which mounts are core:
*"/buildings /units /unit-types /facilities /ownerships — Building, Unit, UnitType, Facility and
Ownership are all CORE models"* (`api/src/routes/admin/index.ts:126-127`), and those mounts are left
outside the PM write gate (`:110-145`).

**The module is therefore these mounts**, admin (`api/src/routes/admin/index.ts`) and manager
(`api/src/routes/manager/Manager.Routes.ts`):

| mount | admin | manager | router |
|---|---|---|---|
| `/buildings` | `:197` | `:95` (create refused, `Building.Routes.ts:50-57`) | `routes/admin/building/Building.Routes.ts:39-91` |
| `/branches` (legacy alias of `/buildings`, `:branchId`) | `:210` | — | `branchCoreRoutes = buildCoreRoutes(true)` (`Building.Routes.ts:91`), re-exported by `routes/admin/branch/Branch.Routes.ts:1` |
| `/buildings/:buildingId/units` | `:198` | `:96` | `Building.Routes.ts:93-104` |
| `/branches/:branchId/units` (legacy alias) | `:206` | — | same |
| `/buildings/:buildingId/businesses` (GET only) | `:190` | — | `BuildingBusinesses.Routes.ts:38` |
| `/units` | `:182` | `:93` | `routes/admin/unit/UnitCompany.Routes.ts` |
| `/units/:unitId/ownerships`, `/ownerships` | `:151`, `:159` | `:71`, `:76` | `OwnershipUnderUnit.Routes.ts`, `OwnershipById.Routes.ts` |
| `/units/:unitId/handover`, `/history` | `:153`, `:154` | — | `UnitHandover.Routes.ts:45-55` |
| `/unit-types` | `:177` | `:89` | `UnitTypeCompany.Routes.ts` |
| `/facilities` | `:176` | `:88` | `FacilityCompany.Routes.ts` |
| `/persons` | `:256` | — | `routes/admin/person/Person.Routes.ts` |

**Outside the module, though mounted beside it:** `POST /persons/:personId/owner-login` is platform's
(`Person.Routes.ts:3,16` → `areas/platform/owner-login/owner-login.controller.ts:30`);
`POST /units/:unitId/owners/bootstrap` is pm's (`controller/admin/owner/**`, `code-area-map.ts:249`);
`/pm/buildings/:buildingId/*`, `/associations/buildings/:buildingId/*`, `/sales/buildings/:buildingId/*`
are the three businesses' attachment routes (pm, assoc, sales). They matter to backlog item 1 (§5).

### 1.2 Every write, its handler, the models it touches, its class

Classes: **NO** = no money. **TERM** = writes a column `MONEY-VERDICTS.md` calls MONEY (an asking rent,
a service-charge rate) but creates no money record and does no arithmetic on it. **MONEY** = writes a
row whose content decides who is charged or credited — Phase 3. `MONEY_MODELS`
(`api/src/architecture/money-writers.ts:64-80`) has no create site under core in
`known-money-writers.ts`; the MONEY class below comes from observers and ports, not direct creates.

Admin mounts (paths under `/api/v1/admin`). Handlers in `api/src/controller/admin/…` unless named.

| # | route | handler | models written | class |
|---|---|---|---|---|
| B1 | `POST /buildings` | `building/BuildingController.ts:421` | Building, Property (`:557`), Address + pin (`:558-560`), Unit + pm `RentalProfile` via `autoGenerateBuildingUnits` (`:139-145`), AuditLog (`:599`) | TERM — `Unit.monthlyRent`, `RentalProfile.monthlyRent` (`MONEY-VERDICTS.md:400,511`) |
| B2 | `POST /buildings/upload/:buildingId/image` | `BuildingController.ts:1180` | Document (`:1232`), Building (`:1250`); Spaces upload (`:1215`) | NO |
| B3 | `POST /buildings/upload/:buildingId/gallery` | `BuildingController.ts:1269` | Document (`:1333`), Building | NO |
| B4 | `PATCH /buildings/:buildingId/toggle-status` | `BuildingController.ts:945` | Building (`:973`), AuditLog | NO |
| B5 | `PUT /buildings/:buildingId` | `BuildingController.ts:634` | Building (`:723`), Address (`:781`, pin `:786`), AuditLog | NO |
| B6 | `DELETE /buildings/:buildingId` | `BuildingController.ts:855` | Building soft delete (`:906`), Property flag (`:911`), Address (`:912`), AuditLog | NO |
| U1 | `POST /buildings/:buildingId/units/bulk` | `building/BuildingUnitController.ts:632` | Unit (`:810`), RentalProfile (`:819`), AuditLog | TERM — rents, `serviceChargeOverride` (`MONEY-VERDICTS.md:511-516`) |
| U2 | `POST /buildings/:buildingId/units` | `BuildingUnitController.ts:403` | Unit (`:484`), RentalProfile (`:495`), AuditLog | TERM |
| U3 | `PUT /buildings/:buildingId/units/:unitId` | `BuildingUnitController.ts:874` | Unit (`:955`), RentalProfile via `handRentalFieldsToPm` (`:964`), AuditLog | TERM |
| U4 | `DELETE /buildings/:buildingId/units/:unitId` | `BuildingUnitController.ts:1008` | Unit soft delete (`:1048`), AuditLog | NO |
| U1′–U4′ | the same four under `/branches/:branchId/units` | same handlers (`index.ts:206`) | same | as U1–U4 |
| B1′–B6′ | the same six under `/branches` (`POST /branches`, `/branches/upload/:buildingId/{image,gallery}`, `PATCH /branches/:branchId/toggle-status`, `PUT`, `DELETE /branches/:branchId`) | same handlers (`index.ts:210`) | same | as B1–B6 |
| C1 | `POST /units/bulk-assign-type` | `unit/UnitCompanyController.ts:337` | Unit `updateMany` (`:398`), AuditLog (`:410`) | TERM — `unitTypeId` decides the resolved service charge (`services/service-charge-rate.service.ts:49-61`) |
| C2 | `POST /units/upload/:unitId/image` | `UnitCompanyController.ts:449` | Document (`:503`), Unit (`:522`) | NO |
| C3 | `POST /units/upload/:unitId/gallery` | `UnitCompanyController.ts:541` | Document (`:605`), Unit | NO |
| T1 | `POST /unit-types/bulk` | `unit-type/UnitTypeCompanyController.ts:182` | UnitType (`:236`), AuditLog (`:253`) | TERM — `UnitType.serviceChargeRate` (`MONEY-VERDICTS.md:80`) |
| T2 | `POST /unit-types` | `UnitTypeCompanyController.ts:113` | UnitType (`:129`), AuditLog | TERM |
| T3 | `PUT /unit-types/:unitTypeId` | `UnitTypeCompanyController.ts:320` | UnitType (`:356`), AuditLog | TERM |
| T4 | `DELETE /unit-types/:unitTypeId` | `UnitTypeCompanyController.ts:414` | UnitType soft delete (`:439`), AuditLog (`:444`) | NO, measured: the rate is resolved through `unitTypeCatalog` with no `isDeleted` filter (`service-charge-rate.service.ts:27-30`), so a soft-deleted type still charges the same — the comparator scenario pins this |
| F1 | `POST /facilities/bulk` | `facility/FacilityCompanyController.ts:182` | Facility (`:203`), AuditLog (`:213`) | NO |
| F2 | `POST /facilities` | `FacilityCompanyController.ts:119` | Facility (`:135`), AuditLog (`:143`) | NO |
| F3 | `PUT /facilities/:facilityId` | `FacilityCompanyController.ts:253` | Facility (`:289`), AuditLog (`:298`) | NO |
| F4 | `DELETE /facilities/:facilityId` | `FacilityCompanyController.ts:338` | Facility soft delete (`:363`), AuditLog (`:368`) | NO |
| P1 | `POST /persons` | `areas/core/person-directory.controller.ts:80` → `person-directory.service.ts:134` | Person | NO |
| O1 | `POST /units/:unitId/ownerships` | `unit/OwnershipController.ts:88` | Ownership, + observers | **MONEY** |
| O2 | `PUT /ownerships/:ownershipId` | `OwnershipController.ts:179` | Ownership (`changeOwnership`), Unit occupancy, + observers | **MONEY** |
| O3 | `DELETE /ownerships/:ownershipId` | `OwnershipController.ts:261` | Ownership, + observers | **MONEY** |
| H1 | `POST /units/:unitId/handover` | `unit/UnitHandoverController.ts:28` → `areas/core/unit-handover.ts:202` | Ownership transfer, sales sale, pm/assoc targets | **MONEY** |

Manager mounts (`/api/v1/manager`): B1–B6 (B1 is the 403 stub `MANAGER_CREATE_BUILDING_FORBIDDEN`,
`Building.Routes.ts:50-57`), U1–U4, C1–C3, T1–T4, F1–F4 = **21 no-money**, and O1–O3 = **3 money**.

**Totals: 60 write registrations — 53 no-money (18 of them TERM: B1, B1′, U1–U3, U1′–U3′, C1, T1–T3
on admin; U1–U3, C1, T1–T3 on manager), 7 money.** Admin 36 (32 + 4), manager 24 (21 + 3). The 60 agree
with the router walk already committed: `api/scripts/m2/route-inventory.json` `writesExcluded` (taken
25 Nov), filtered to the module's mounts, lists exactly these 60 and the same 7 money routes. The first
edition of this plan said 54: it missed the `/branches` alias of the building router. Slice 1 pins the
walk so the count cannot be read by eye again.

**`POST /branches` is a second, ownerless building-registration door**, used by
`apps/web/app/dashboard/admin/branch/new/page.tsx:126-129`. **Owner ruling, 6 Dec: retire it.** The web
page moves to the normal building wizard (with Phase 4 unless trivial), and the `/branches` building
router is deleted in slice 11 with `POST /buildings`.

**The model sets are a first reading.** Slice 1 replaces them with the models each registration is
*observed* to change in the comparator's row delta. Only persons and ownership have services under
`src/areas/core/**`; facility, unit-type, building and unit logic is inline Prisma in the handlers
(above), so each port is an **extraction** into an application service under ADR-057's rule — the
DTO declares the frozen shape — not a wrapper around an existing service.

**Why the seven are money, and excluded to Phase 3:**
- **O1–O3**: every Ownership write calls `notifyOwnershipObservers` (`areas/core/ownership.service.ts:69,92`);
  pm registers the Mandate observer (`areas/pm/mandate/mandate.service.ts:284-286`), which closes
  Management Mandates and freezes their fee terms into `ManagementMandate.closedFeeTerms`
  (`mandate.service.ts:113-121`), a money-verdict JSON (`MONEY-VERDICTS.md:117`). Ownership is also
  what owner rent credit keys on (`areas/core/building-owner.service.ts` header: *"the owner money of
  Property Management still keys on the login id through the Ownership of each Unit"*).
- **H1**: the handover's pm port reads invoices and rent-bearing leases to refuse a transfer that would
  move rent between owners (`areas/pm/unit-handover.ts:88-110`, ledger review D1–D7) and transfers
  Ownership (`ownership.service.ts:180-267`). It is a money path by its own reviews.

---

## 2. Qualification: every read route is COVERED

Measured in a fresh `git clone -c core.longpaths=true --single-branch --branch main --no-tags` at
`9160257e`: `node scripts/coverage-across-refs.mjs --covered-routes=<file>` → exit 0,
**`COVERED (identical + owner-ruled - held): 452`**, held 0 of 0, owner-ruled 7 of 7. The flag writes the
set itself (`scripts/coverage-across-refs.mjs:216-236`), so the intersection below is with the set, not
a count.

The module's 35 GET routes (from the routers in §1.1), intersected: **35 of 35 COVERED, none of them
owner-ruled** (all answer identically). Re-measured for this revision in a second fresh clone at the
same `9160257e`: exit 0, COVERED 452, 35 of 35.

- admin: `/buildings`, `/buildings/:buildingId`, `…/report`, `…/location`, `…/businesses`, `…/units`,
  `…/units/:unitId`, `/branches/:branchId/units`, `…/units/:unitId`, `/units`, `/units/:unitId`,
  `/units/:unitId/ownerships`, `/units/:unitId/history`, `/unit-types`, `/unit-types/:unitTypeId`,
  `/facilities`, `/facilities/:facilityId`, `/persons`, `/persons/:personId`, and the `/branches` alias's
  `/branches`, `/branches/:branchId`, `/branches/:branchId/report` (22);
- manager: `/buildings`, `/buildings/:buildingId`, `…/report`, `…/location`, `…/units`, `…/units/:unitId`,
  `/units`, `/units/:unitId`, `/units/:unitId/ownerships`, `/unit-types`, `/unit-types/:unitTypeId`,
  `/facilities`, `/facilities/:facilityId` (13).

The three attachment lists backlog item 1 reads are COVERED too: `/admin/pm/buildings/:buildingId/attachments`,
`/admin/associations/buildings/:buildingId/attachments`, `/admin/sales/buildings/:buildingId/attachments`.

**Result: buildings/core qualifies. Nothing blocks it.** One caveat carried from Phase 1 does not touch
it: the GET that writes (tickets 74/82) is `GET /units/:unitId/assignment`, a pm route.

---

## 3. The NestJS side, the gateway, and the two databases

### 3.1 What is decided

- **ADR-051** (`docs/docs/decisions/ADR-051-…md:10`): *"Express → NestJS 11, MongoDB → PostgreSQL 16 …
  hand-rolled validation → class-validator DTOs … **The product does not move.**"*
- **ADR-057** (`ADR-057-…md:12-14`): *"before a module is touched, it **records** that module's routes'
  answers on Express + Postgres. The module is ported, and the NestJS answers are compared against the
  recording … **the Express route is still deleted the same day** and no route is ever live twice."*
  And `:25`: *"**the response DTO declares the frozen shape**"*.
- **MIGRATION-BRIEF P4** (`docs/docs/plans/MIGRATION-BRIEF.md:180-190`): *"One gateway in front. Each
  module moves behind it … **Order: read-only modules first, then writes.**"*;
  `STACK-MIGRATION.md:202`: *"strangler-style. One gateway in front."*
- **Ticket 24** (`migration/24-…md:7-11`): *"One gateway routes a path to either implementation, chosen
  per route group"*; the recording *"includes the accepted input, not only the response"*.
- **Ticket 26** (`migration/26-…md:7-9`): buildings, units, owners, tenants; recorded first, deleted in
  the same change.
- **ADR-049** (`ADR-049-…md:10`): *"This system has **no production**."* `RUN.md` §3 Phase 5 still
  names *"the real data migration"* and *"the production copy"* — the predecessor's data, copied once.

### 3.2 What was not decided, and the owner's rulings of 6 Dec

No ADR decided dual write, the source of truth, or whether reads move with writes.
(`SPIKE-steps-3-4.md:151` *"dual write until step 13"* is Building's old address columns and `Address`
written together inside one database — a behaviour the port keeps, not an engine strategy.)

- **Ruled (Q2): PostgreSQL is the only database of the new stack; no dual write; MongoDB is only the
  comparators' reference arm.** The gateway runs the legacy Express app with `SUKAAN_DB=postgres`, so a
  NestJS write and an Express read see one database. Nothing is deployed until Phase 5 (ADR-049); the
  predecessor's data is copied once, after the ticket-78 backfill. **Named consequence:** behind the
  gateway the *unported* Express writes (pm money included) run on Postgres unproven until their phase.
  **The safeguards that come with the ruling:**
  1. **The reference arm after deletion.** Every group's reads and writes are recorded (request,
     response, row delta) at a **pinned ref** — the last commit before the PR that deletes its Express
     registrations — and the ref is written into the recording. The read comparator of a ported route
     runs NestJS against that recording; re-recording runs the pinned ref in its own worktree.
  2. **The Mongo-bound suites.** The review counts 13 test files that import the module's controllers
     or routers (e.g. `routes/admin/pm-routes-characterisation.test.ts`,
     `controller/manager/manager-pm-scope.b17.test.ts`, `areas/pm/rental-profile/unit-creators.test.ts`).
     Slice 4 measures the exact set and decides each: re-pointed at the NestJS handler, kept at the
     pinned ref, or replaced by a comparator scenario. None is deleted silently.
  3. **The Phase 0 backfills stay runnable and tested** for the Phase 5 copy:
     `areas/core/property/property-backfill.ts`, `areas/core/address/address-backfill.ts` (and their
     tests). An extraction that moves the logic they mirror keeps them green.
- **Ruled (Q1): reads move with writes.** A group is ported whole; its 35 reads keep their comparator
  rules (`scripts/ab-comparator/lane-m2-core-admin.ts`, `rules-core-manager.ts`) against the reference
  arm in safeguard 1.
- **NestJS lives inside `apps/api`** (taken, §6.3): it must use the same `src/lib/prisma.ts` client,
  whose PostgreSQL branch carries the translation shim and the ADR-018 omit (`prisma.ts:30-40`). Only
  persons and ownership already have services under `src/areas/core/**`; the rest is extracted (§1.2).
- **The gateway is the NestJS app, with the legacy Express app mounted as its fallback** (taken):
  one process; a path NestJS registers wins, everything else falls through unchanged. Needs `index.ts`
  to export an app factory without `listen` (`:58`, `:342`). **What slice 3 must prove passes through
  unchanged:** the 50 MB JSON and urlencoded limits and the WaafiPay webhook's raw-body capture
  (`api/src/index.ts:231-241`, `rawBody` set only for `/webhooks/waafipay`), multipart uploads
  (`companyDocumentsUpload`, `Building.Routes.ts:59-70`), and the Express 4 app's own path syntax under
  NestJS 11's Express 5 adapter.

---

## 4. The oracle for writes

| instrument | what it proves today | how it applies to a ported write |
|---|---|---|
| **A/B route comparator** (`api/scripts/ab-comparator/run.ts`, lane plans) | a GET answers identically, Mongo vs Postgres | Unchanged for the 35 reads, re-run **through the gateway** after each port (the read-back half below reuses its rules). GET-only: `route-table.ts:89`. |
| **reads-wrote-nothing probes** (`api/scripts/m2/reads-wrote-nothing-*.mjs`) | a run left every collection of a model set as found (sha256 per collection) | Becomes the **scope check** of a write: everything outside the write's declared model set is unchanged. Ticket 75's lesson applies: the set must come from the client's DMMF, not a hand list. |
| **Lane fixture loader** (`api/scripts/m2/fixture-lane.ts:312` `loadFixture`) | loads the same rows into Mongo and Postgres with `legacyId` | Gives both arms of a write scenario the same starting state, and its document-to-row translation maps a Mongo-side delta onto Postgres columns. |
| **Golden master + database half** (`api/scripts/golden-master/run.ts:1-20`) | frozen clock, seeded demo company, invoice/payment/statement/trial-balance scenario, canonical dump | Its **determinism controls** (`controls.ts`: TZ, frozen clock, seeded randomness) are what the write comparator runs under. Its scenario has no building write; it stays the regression net for the seed path. It is Mongo-only (it refuses any URL but `127.0.0.1:27117`). |
| **Characterisation suites** (`company-core-lists.characterisation.test.ts`, `pm-routes-characterisation.test.ts`) | eight platform→core read sites and two pm routes byte-for-byte | No core write is characterised. Not grown per route (ADR-057 rejected that) — the comparator replaces it. |
| **Money-writer register** (`api/src/architecture/money-writers.ts`) | every create of a money model is listed with its guard | Must stay unchanged by every Phase 2 PR: a NestJS file creating a money model fails the build. |
| **Plant harness** (`apps/web/harness/plant.mjs`) | a plant that fails to apply is refused (exit 3) | Web-only. The write comparator's plants must assert their own landing the same way (`RUN.md` §6). |

**New tooling: the write comparator** (slice 2). A *write scenario* is a list of requests (actor,
method, path, body) built from fixture rows, as the read lanes build their plans. Each arm starts from a
freshly loaded lane fixture, under the golden master's controls, with object storage replaced by a
deterministic fake at the kernel storage port. Per scenario it judges four things, from a JSON report
and its exit code — never from text:

1. **The response** of every request, status and body, through the lane's normalisation rules, with
   ids minted during the run mapped by creation order (`cuid()` vs ObjectId, `schema.postgres.prisma`
   `Building.id @default(cuid())`).
2. **The row delta** of every model in the write's declared set: Mongo-side documents translated to row
   shape, compared column by column against the Postgres rows, **including columns no response
   returns** — a comparator cannot prove what a response omits; a table comparison can.
3. **The scope**: every model outside the declared set unchanged on both arms (the reads-wrote-nothing
   measure); a write into an undeclared model is a failure, by name.
4. **The read-back**: the module's covered reads after the scenario, through the read comparator's rules.

**Scenario rules (from the review):**
- **A refusal scenario per guard and per validation branch** — unauthenticated, wrong role, read-only
  company, manager outside scope, each zod branch. Zod's `fieldErrors` bodies are frozen (e.g.
  `FacilityCompanyController.ts:39-43`), so the class-validator DTOs ADR-051 names must produce the same
  body, through the presentation mapper.
- **A 5xx on both arms is never "identical"**; it fails the scenario.
- **At least one 2xx scenario with a non-empty delta per registration.**
- **Row translation treats absent and null as one** (`RUN.md` §4, ticket 78).
- **Ids are mapped by natural key** where a write creates many rows (`createMany`, bulk routes), and
  the mapping is applied inside AuditLog JSON images too. Database-side timestamps are masked by a
  named rule, never by a blanket ignore.
- **Partial failure is a scenario.** `createBuilding` is three steps — the transaction (`:556`), unit
  generation outside it (`:580`), the audit (`:599`) — so a failure after the first leaves a state the
  port must reproduce.
- **Checksums are computed inside PostgreSQL** (`RUN.md` §3), as Phase 1's lanes do.

Plants, each asserted to land: a changed column value on arm B; a write into an extra model; a dropped
AuditLog row; a difference only in a column no response returns. Each must redden the verdict.

**Which arms.** First Express+Mongo vs Express+Postgres (slice 2, then each group before its port): the missing proof that the Express
writes are already right on Postgres — which the gateway relies on for every unported route. Then, per
ADR-057, the NestJS port vs the Express+Postgres **recording** taken at the pinned ref of §3.2. The recording stores request, response and row delta (ticket 24:11).

---

## 5. Backlog item 1 — the qasab owner field

**Measured: it is already built, on the attachment writes, since the owner's ruling of 18 November.**

- **Rules**, once for all three businesses: `api/src/areas/core/building-owner.ts` — `OWNER_REQUIRED`
  (*"neither a person nor 'this company owns it' was given"*), `OWNER_AMBIGUOUS`, `OWNER_NOT_FOUND`, …
  (`:48-62`); the kind is the attachment (`:6-12`).
- **Service**: `api/src/areas/core/building-owner.service.ts` — company-wide search and inline create
  reuse `person-directory.service.ts` (`searchPersons`, `recordPerson` `:134`); *"This company owns
  it"* is `ensureCompanySelfPerson` (`person.service.ts`), *"one click and one row"*.
- **Write path**: the three doors call it — pm `attachPmBuilding` → `assertOwnerGiven`
  (`areas/pm/building-attachment.service.ts:352-356`), owner change (`:142`, `:157`, route
  `PmBuildingAttachment.Routes.ts:20`); assoc (`areas/assoc/building-attachment.service.ts:5-6`, routes
  `Association.Routes.ts:33-37`); sales (`areas/sales/building-attachment.service.ts:4-5`,
  `Sales.Routes.ts:29-30`).
- **Web**: `apps/web/app/dashboard/admin/buildings/_components/BuildingOwnerField.tsx:1-16` (required,
  company-wide `PersonSelect` over `GET /admin/persons`, inline `NewPersonDialog`, the one-click
  company-self), used per business in `BusinessesStep.tsx:327,516,759`.
- **Schema**: no owner column on `Building`, by design (`building-owner.service.ts` header); pm keeps
  dated `pm_building_owners` rows.

**Owner ruling (Q4): keep the 18 November shape.** **Where it lands in the Phase 2 write path.** The building form posts `POST /admin/buildings` first
(`BuildingFormWizard.tsx:462-464`), then each business's attachment with its owner
(`businesses-api.ts:36-43`). So item 1 lives in **P1 (`POST /persons`, the inline create)** and in the
**attachment writes**, not in B1. Two gaps are measured and stay as they are under that ruling: a building
registered with **no** business records no owner (`RUN.md` §4: *"No business line is compulsory"*), and
the owner arrives in a second request, so a refused attachment leaves a saved building without one.
The second door without an owner, `POST /branches`, is retired (§1.2). Item 1 is built in by porting P1 in this module and making the three doors' `OWNER_REQUIRED` refusal
a comparator scenario from the first write ticket on; the attachment writes themselves are pm/assoc/sales
routes and move with a measured classification (slice 12) — `attachPmBuilding` also opens lettings
(`building-attachment.service.ts:268`).

---

## 6. Slices, and the owner's rulings

### 6.1 Slices (each a PR; each proof a committed JSON report and an exit code, never text)

| # | slice | blocked by | proof |
|---|---|---|---|
| **1** | **Inventory pin from the walk.** The route-table walker (`route-table.ts:74`) without its GET filter; the 60 registrations of §1.2 pinned with class, alias twins paired (`/branches` ↔ `/buildings`, admin ↔ manager), and model sets taken from **observed** deltas, in `scripts/phase-2/buildings-core-writes.json`. | none — **startable now** | vitest JSON reporter; agrees with `route-inventory.json`; plant: an added `router.post` under `/facilities` reddens, asserted to land. |
| 2 | **Write comparator on `POST /facilities` only**, Express+Mongo vs Express+Postgres, with the four plants of §4 and the scenario rules. | 1 | report + exit code; each plant reddens; Mongo-vs-Mongo self-compare clean. |
| 3 | **Gateway shell, zero routes moved.** NestJS 11 in `apps/api`, Express as fallback. | none | all 452 reads PASS through the gateway; one upload, the WaafiPay raw body and the 50 MB limit pass through; slice 2's write passes through. |
| 4 | **Decide the Mongo-bound suites that reach the module's handlers** (safeguard 2). | 3 | the measured file list, each with its decision, committed; suite shards green. |
| 5 | **First port: `POST /facilities`** with guards, refusal scenarios and the dependency rule (ticket 23) and its plants; the Express registration deleted in the same PR. | 2, 3, 4 | write comparator vs the pinned recording PASS; architecture suite JSON with plants; slice 1's pin moves by exactly this route; money register unchanged. |
| 6 | **Rest of facilities**, both mounts, reads included. | 5 | as 5; read comparator PASS through the gateway. |
| 7 | **Unit-types** (T1–T4). TERM: fresh Fable review. | 6 | as 6 + review. |
| 8 | **Persons `POST` and reads**, plus `OWNER_REQUIRED` scenarios on the three doors. | 6 | as 6; the refusals in the report. |
| 9 | **Buildings B2–B6 with their `/branches` twins** (uploads via a storage fake; address/property sync kept). | 6 | as 6. |
| 10 | **Units on three mounts plus C1–C3.** TERM: review. | 9 | as 6 + review. |
| 11 | **`POST /buildings`, and `POST /branches` retired** with the rest of the `/branches` building router. TERM: review. | 10 | as 6 + review; the partial-failure scenario; the route gone from the walk. |
| 12 | **Attachment doors: classify first**, then port the no-money ones with the owner field. | 11 | inventory JSON; then as 6. |

O1–O3 and H1 stay on Express (on Postgres behind the gateway) until Phase 3.

### 6.2 The owner's rulings, 6 Dec

1. **Q1 — reads move with writes: yes.** The reference arm is the pinned-ref recording (§3.2).
2. **Q2 — PostgreSQL the only database, no dual write, Mongo only the comparator reference: yes,** with
   the three safeguards of §3.2.
3. **Q3 — money-term writes in Phase 2: yes,** C1 and `POST /branches` included, each with a fresh
   Fable review.
4. **Q4 — backlog item 1 keeps the 18 November shape.** `POST /branches`, the ownerless door, is retired.
5. **Q5 — Ownership create/edit/delete and the unit handover go to Phase 3: yes.**

### 6.3 Taken on the recommendation

- **NestJS inside `apps/api`**, sharing `src/lib/prisma.ts` — chose it because the PostgreSQL client's
  translation shim and omit are load-bearing and must not be duplicated.
- **The gateway is the NestJS app with the Express app as fallback** — chose it because moving a group
  is then one deletion, and nothing is ever live twice (ADR-057).
- **The write comparator's first arms are Express vs Express** — chose it because the gateway runs every
  unported write on Postgres, and that has never been measured.
