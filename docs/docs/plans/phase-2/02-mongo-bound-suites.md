# Phase 2, slice 4 (P2-04): the tests that reach the buildings/core Express handlers

**Written 6 December 2026 against `main` at `db37b02c`.** Issue #102. This is safeguard 2 of the owner's
ruling of 6 December (plan `01-buildings-core.md` §3.2), plus the named reference of safeguard 1 and
the backfills of safeguard 3. Paths are relative to `apps/api/` unless they start with `apps/` or `docs/`.

**What it settles, before any buildings/core Express handler is deleted:**

1. **The list is measured, not counted by hand: 51 files reach the module** — 20 vitest files, 30
   harness scripts, 1 web harness. The generator is `scripts/p2/mongo-bound-suites/reach.mjs`, its output
   `reach.json`, and CI fails on a new reaching file without a decision.
2. **Every one has a written decision** in `scripts/p2/mongo-bound-suites/decisions.json`: **22 move,
   16 keep-pinned, 13 stays, 0 retire.** Three moves are big: the golden master (it *writes* through
   `OwnershipController`), the B17 manager-scope suite (20 cases), and the m2 route inventory (the 452
   denominator).
3. **The read reference after deletion: chose the pinned ref's legacy app, served live by the
   harness from its own worktree, as arm A (MongoDB) of the unchanged comparator.** Proven on the
   m1c lane. A recording becomes a cache of this arm, not a separate reference.
4. **The Phase 0 backfills import nothing from the handlers.** The handlers import the backfills
   (only the `BackfillClient` type). The gate proves that none of the backfills, their tests or their
   seven runners reaches the handlers. CI typechecks the runners. Their 24 tests pass.

---

## 1. The measured list

### 1.1 Why neither "13" nor "8"

The plan cites 13, a reviewer's count of *"test files that import the module's controllers or
routers"*. A regex for direct imports found 8. Both counted one kind of reach. The measurement below
finds **13 vitest files that reach the handlers directly**, which by coincidence matches the
reviewer's number, but they are not the 13 a reader would guess. Five of them name the file by path
and do not import it (`brief11-s5-kernel`, `composition-root`, `unit-creators`), or import only the
handler's zod schema (`unit-handover-company-seller`, `quota-lower-bound`). On top of those come 7
vitest files that load the module through a router mount and drive its routes:
`pm-routes-characterisation` records 97 module rows, and the gateway sweep covers all 452 reads.
There are also 30 harness scripts, and the golden master is one of them.

### 1.2 Method (`reach.mjs`, static, cwd-independent)

- **The surface a port deletes.** Routers: the 9 router files `scripts/p2/core-writes/module.ts`
  walks. Controllers: every controller those routers import (9). Two are named as other areas'
  (`BuildingMaintenanceController` is pm's, `owner-login.controller` is platform's), and a stale
  name fails. **Handler-private:** a file outside `src/areas/` whose only non-test importers are
  module controllers goes with the handlers. There are 5: `utils/unit-numbering`,
  `utils/unit-type-attrs`, `utils/uploaded-image-url`, `validation/admin/unit/OwnershipValidation`,
  `validation/admin/unit/UnitHandoverValidation`. Area files that only the handlers import
  (`building-pin.service`, `person-directory.service`, `property.service`, `unit-rental-compat`) are
  the area's own services. The NestJS module reuses them, so they are listed but are not surface.
- **The graph** covers all of `src/` and `scripts/` and has four kinds of edge. `import` is static,
  dynamic or `require`, read with the TypeScript compiler's own `preProcessFile` and resolved through
  `@/` and relative paths. `dyn` is a literal that *is* a specifier, loaded later through a variable,
  as in the M2 walkers' `MOUNTS` tables. `mock` is a `vi.mock` target. `path` is a parsed string
  literal, from tests and scripts only, that is exactly the path of an existing file; a test that runs
  or reads such a file breaks when the file goes. String literals come from the parser, so a path
  inside a comment does not count.
- **Mounts** are non-test files that import a module router: `routes/admin/index.ts`,
  `Manager.Routes.ts`, `Branch.Routes.ts`, `lane-mounts.ts`, `serve-aggregate.ts`, `core-writes/module.ts`.
  Reach is classed as **direct** (a chain through no mount), **mount** (only through one) or **http**
  (no import at all). On top of the class, each entry records `hitPaths`: which of the module's 95
  routes (the 60 writes of `core-writes/inventory.json` plus the 35 reads of plan §2, all checked
  against `m2/route-inventory.json`) its literals, or the literals of a scripts/ helper it reaches,
  name as a request path. It also records `walksRoutes`: whether it loads a route walker
  (`test-support/express-routes.ts`, `ab-comparator/route-table.ts`) or the m2 route inventory, and so
  calls routes it never names.
- **Entries:** every vitest file (the config's own `src/**` and `scripts/**` include), every
  `scripts/` file no other non-test file imports (a harness root), and every `apps/web/harness` or
  repository `scripts/` file that names a module route or spawns a reaching file.

**Limit, named.** The walk is static. A route chosen at run time from data (a URL built from a
database row, say) is seen only when the file also loads a walker or names the path. Every file
classed `mount` was therefore read by hand. Each of them either walks routes or names module routes:
`mountNamingNoneAndWalkingNone` is **0** in `reach.json`. The write comparator (PR #116) is not on
`main` and is not measured. When it merges, the gate will list any of its files that reach the
module, and each will need a decision.

### 1.3 The 51

| file | kind | reach | module routes named | decision |
|---|---|---|---|---|
| `apps/web/harness/dom-snapshot.mjs` | outside-api | http | 7 | **move** |
| `scripts/ab-comparator/normalisation-rules.test.ts` | vitest | http | 14 | **stays** |
| `scripts/ab-comparator/run.ts` | harness | http, walks | 35 | **keep-pinned** |
| `scripts/golden-master/run.ts` | harness | direct | 3 | **move** (large) |
| `scripts/m2/measure-by-name-band-routes.ts` | harness | mount, walks | 0 | **keep-pinned** |
| `scripts/m2/narrow-by-name-band-routes.ts` | harness | mount, walks | 0 | **keep-pinned** |
| `scripts/m2/plant-tenancy-people.sh` | harness | http | 2 | **keep-pinned** |
| `scripts/m2/prove-m1c-unmoved.sh` | harness | mount, walks | 35 | **keep-pinned** |
| `scripts/m2/retake-associations.sh` | harness | mount, walks | 35 | **stays** |
| `scripts/m2/retake-auth-audit.sh` | harness | http, walks | 35 | **stays** |
| `scripts/m2/retake-core-admin.sh` | harness | http, walks | 35 | **keep-pinned** |
| `scripts/m2/retake-global-platform.sh` | harness | http, walks | 35 | **stays** |
| `scripts/m2/retake-inventory.sh` | harness | http, walks | 35 | **stays** |
| `scripts/m2/retake-leases.sh` | harness | http, walks | 35 | **stays** |
| `scripts/m2/retake-m1c.sh` | harness | http, walks | 35 | **keep-pinned** |
| `scripts/m2/retake-maintenance-suppliers.sh` | harness | http, walks | 35 | **stays** |
| `scripts/m2/retake-messaging-webhooks.sh` | harness | http, walks | 35 | **stays** |
| `scripts/m2/retake-owner-tenant-financials.sh` | harness | http, walks | 35 | **stays** |
| `scripts/m2/retake-port66-lane.sh` | harness | http, walks | 35 | **keep-pinned** |
| `scripts/m2/retake-settings.sh` | harness | http, walks | 35 | **stays** |
| `scripts/m2/retake-tenancy-people.sh` | harness | http, walks | 35 | **keep-pinned** |
| `scripts/m2/retake-utility-billing.sh` | harness | http, walks | 35 | **stays** |
| `scripts/m2/route-inventory.ts` | harness | mount, walks | 0 | **move** (medium) |
| `scripts/m2/run-comparator-core-manager.sh` | harness | http, walks | 35 | **keep-pinned** |
| `scripts/m2/serve-both.sh` | harness | mount | 19 | **keep-pinned** |
| `scripts/m2/sweep-whole-row-routes.ts` | harness | mount, walks | 0 | **keep-pinned** |
| `scripts/objectid-sweep/probe-harness-location.js` | harness | direct | 20 | **keep-pinned** |
| `scripts/p2/core-writes/inventory.ts` | harness | mount, walks | 3 | **move** (small) |
| `scripts/p2/core-writes/observe.sh` | harness | mount | 44 | **keep-pinned** |
| `scripts/p2/core-writes/observe.ts` | harness | mount | 44 | **keep-pinned** |
| `scripts/p2/core-writes/prove-gate.sh` | harness | http | 4 | **move** (small) |
| `scripts/postgres-boot/serve-aggregate.ts` | harness | direct, walks | 19 | **keep-pinned** |
| `src/architecture/brief11-s5-kernel.test.ts` | vitest | direct | 0 | **move** |
| `src/architecture/composition-root.test.ts` | vitest | direct | 0 | **move** |
| `src/areas/core/ownership-single-writer.test.ts` | vitest | mount | 56 | **stays** |
| `src/areas/core/unit-handover.mongo.test.ts` | vitest | direct | 0 | **move** |
| `src/areas/platform/access/pm-write-gate.test.ts` | vitest | http | 12 | **stays** |
| `src/areas/platform/owner-login/owner-login.mongo.test.ts` | vitest | direct | 0 | **move** |
| `src/areas/pm/rental-profile/unit-creators.test.ts` | vitest | direct | 0 | **move** |
| `src/controller/admin/building/BuildingController.photo.test.ts` | vitest | direct | 0 | **move** |
| `src/controller/admin/building/BuildingController.pin.test.ts` | vitest | direct | 1 | **move** |
| `src/controller/admin/sales/TitleController.private-acl.test.ts` | vitest | direct | 0 | **move** |
| `src/controller/admin/unit/UnitCompanyController.photo.test.ts` | vitest | direct | 0 | **move** |
| `src/controller/manager/manager-pm-scope.b17.test.ts` | vitest | direct | 0 | **move** (large) |
| `src/gateway/gateway-fall-through.test.ts` | vitest | mount | 3 | **move** |
| `src/gateway/gateway-read-sweep.test.ts` | vitest | mount, walks | 0 | **move** |
| `src/routes/admin/module-switch-proof.test.ts` | vitest | direct, walks | 2 | **move** |
| `src/routes/admin/pm-routes-characterisation.test.ts` | vitest | mount, walks | 0 | **move** (medium) |
| `src/routes/admin/pm-write-route-count.test.ts` | vitest | mount, walks | 10 | **move** |
| `src/routes/admin/unit/unit-handover-company-seller.test.ts` | vitest | direct | 0 | **move** |
| `src/validation/admin/association/quota-lower-bound.test.ts` | vitest | direct | 0 | **move** |

Each file's chain (for example `-import-> scripts/golden-master/scenario.ts -import->
src/controller/admin/unit/OwnershipController.ts`) is in `reach.json`. Each file's reason is in
`decisions.json`.

---

## 2. The decisions

**The four values.**
- **move:** the file is re-pointed at the NestJS module or the gateway *in the PR that deletes what
  it reaches*.
- **keep-pinned:** the file runs against the pinned ref's legacy app, served from its own worktree
  (§3). It must state `pinnedHow`.
- **retire:** the file's assertions become a comparator scenario. It must state `coveredBy`.
- **stays:** the deletion does not affect the file. If the file names or walks module routes, it must
  state `whyNotACall`.

The gate refuses a `retire` of any file that imports the surface directly, or that names no module
route. A unit-level test is never retired; it moves. The gate also refuses a `stays` for a file that
imports the surface directly.

**No file is retired.** Every candidate fails at least one test. Either it asserts something the
comparator cannot express, such as which rows a scoped list returns (B17), a photo URL rule with
object storage faked, a source-scan invariant, or a validation schema. Or the file also covers routes
outside the module, so it continues to exist and only its module part changes
(`pm-routes-characterisation`, `pm-write-route-count`, the gateway tests).

**The moves that are not small:**

- **The golden master (large).** The plan says *"its scenario has no building write"*. That is true
  of `Building` only. `scenario.ts:164-168` calls `OwnershipController.createOwnershipForUnit` three
  times, which is the module write `POST /units/:unitId/ownerships`. `:241-244` reads the unit list
  and detail through `UnitCompanyController`. When those controllers are deleted, the calls are
  re-pointed at the NestJS handlers, and the canonical output must stay byte-identical. The golden
  master runs on MongoDB only. If a ported handler uses PostgreSQL-only code, the fallback is the
  core service the handler already delegates to (`openOwnership`), with the difference declared in
  `golden-master/expected-differences.json`. The canonical output is never silently re-baselined.
- **`manager-pm-scope.b17.test.ts` (large, 20 cases).** These cases decide which rows a manager's
  scoped lists return, over FakePrisma. The comparator's "manager outside scope" refusal scenario
  checks a refusal, not a row set. The cases move with each handler.
- **`scripts/m2/route-inventory.ts` (medium).** This script writes the 452 reads the coverage gate
  counts, by walking the Express routers. After a deletion the walk would lose the module's reads and
  the denominator would **shrink silently**. In the first deletion PR it must also walk the NestJS
  registrations, by name. `gateway-read-sweep.test.ts` makes the same change: it subtracts the
  Nest-routed set by name instead of losing it.
- **`pm-routes-characterisation.test.ts` (medium).** This file records 97 module rows (status and
  body, with no entitlement rows). Its walk is re-pointed at the gateway, so the recorded Express
  answers are compared with the NestJS ones. The fixture is not re-recorded.

**The harness, which the deletion PRs must edit on `main`.** `serve-aggregate.ts` imports
`Building.Routes` at the top, and `lane-mounts.ts` imports ten module routers for every lane. Once a
router file is deleted, **no lane compiles**, including the ten non-module lanes, which are all
**stays**. So the PR that deletes a router also removes its imports and its module lanes from main's
harness. Those lanes are then served from the pinned worktree (§3). The module lanes are m1c,
m2-core-admin, m2-core-manager, m2-tenancy-people (facilities, unit types, persons) and m2-hrm-branches
(`/branches/:branchId/units`).

---

## 3. The read reference after deletion

**Chose: the pinned ref's legacy app, served live by the existing harness from its own worktree, as
arm A of the unchanged A/B comparator. Arm B is main (the gateway). Recordings are a cache of that
arm.** Five reasons:

1. **It needs no new tooling, and it is proven.** `run.ts` already compares two base URLs. Only
   `AB_MONGO_BASE` changes. A recording needs ticket 24's recorder, which is not built, and its
   normalisation would have to be re-applied to stored bodies.
2. **Its database is MongoDB, which `main` no longer changes.** Arm A runs the pinned ref's Prisma
   client against the Mongo lane fixture. Owner ruling Q2 already makes MongoDB "only the comparators'
   reference arm". When main's PostgreSQL schema moves on, arm A's client and data do not move with
   it, so the arm keeps booting.
3. **Re-recording is the same thing.** The plan's safeguard 1 already says *"re-recording runs the
   pinned ref in its own worktree"*. Comparing against that arm directly removes one copy, and with it
   the question of whether the copy is stale.
4. **Main cannot be the reference, as measured below.** With the route deleted from both arms, the
   comparator does not pass silently. It fails, because the lane still plans the route and neither arm
   answers it. A ported route can only pass against an arm that still serves the Express answer.
5. The ref is named in the proof: `pinnedRef` is the full SHA of the worktree's `HEAD`. The rule from
   safeguard 1 stands: the pinned ref is the last commit before the PR that deletes the group's
   Express registrations.

**The proof.** `scripts/p2/mongo-bound-suites/prove-read-reference.mjs <pinned-worktree> <out>`
produced `read-reference-proof/proof.json`, verdict **AS-STATED**. It ran the m1c lane (six
`admin/buildings` reads, the `sukaan_ab_mongo` / `sukaan_pg_ab` fixture) three times through the
unmodified `run.ts`. Each server was started as its own `node` process, and each was stopped by its
own PID.

| arm | A (reference) | B | measured |
|---|---|---|---|
| arm-pinned | pinned worktree `C:/dev/p2-04-pin` @ `db37b02c`, own `pnpm install`, on MongoDB | main's tree on PostgreSQL | **exit 0, PASS**, 6 reads, 66 comparisons, 0 undeclared |
| deleted | pinned, as above | main with `GET …/:buildingId/location` deleted (a plant, asserted landed in main's `/__harness/route-table` and present in the pinned one) | **exit 2**, *"mongo-only: [GET /api/v1/admin/buildings/:buildingId/location]"*: the missing answer is seen |
| control-main | **main's own** tree on MongoDB, same plant | main, same plant | **exit 1, FAIL**, `coverage.foreign` = the location route, 4 undeclared `Cannot GET` bodies |

Two further checks held. The plant was reverted, and `Building.Routes.ts` matched its committed blob
under `git hash-object`. `dbHash` of `sukaan_ab_mongo` was `06411cdc…` before and after, so MongoDB on
27017 was only read.

The control arm was first written to expect a silent PASS. The first run measured a FAIL instead,
from the comparator's own "plan for a route not served" check. The arm now states what was measured,
and reason 4 above rests on that measurement.

**What this does not prove yet, and who builds it.**
- The pinned ref equals main's base here: both are `db37b02c`. The proof shows the mechanism: a
  separate worktree with its own `node_modules`, serving at the same time as main. It does not show
  refs that have drifted apart. Reason 2 is why drift should not matter for arm A.
- Arm B will be the NestJS gateway, not the harness. `run.ts` checks 1 and 2 read
  `/__harness/identity` and `/__harness/route-table`, so the gateway, when run as arm B, must answer
  both, and its route table must include the Nest-registered routes. This is slice 5's work (the
  first port). Until then, the "deleted" arm shows what happens without it: CANNOT ANSWER, never a
  pass.
- For writes, the same rule applies to the write comparator (PR #116): arm A is the pinned worktree,
  and each arm starts from a freshly loaded fixture.

**How to run it for a group's deletion PR:**
1. `git worktree add --detach <dir> <pinned-sha>`
2. In `<dir>`: `pnpm install --frozen-lockfile`, then `npx prisma generate` for both schemas. Never
   junction `node_modules`.
3. Start `serve-aggregate.ts` from `<dir>/apps/api` with `SUKAAN_DB=mongo`.
4. Point `AB_MONGO_BASE` at it.
5. Remove the worktree with `git worktree remove` when done.

---

## 4. The Phase 0 backfills (safeguard 3)

**What they import from the handlers: nothing.** The dependency runs the other way.
`property-backfill.ts` imports only `type Prisma`. `address-backfill.ts` imports types from
`property-backfill` and helpers from `address/address.ts`. `BuildingController.ts:31` and
`BuildingUnitController.ts:4` import `type BackfillClient` from `property-backfill`, as do
`address.service.ts` and `property.service.ts`. Deleting a handler therefore cannot break a backfill.

**What they mirror.** The backfills and the handlers share the copy rule. `address-backfill` and
`address.service`'s `createBuildingAddressTx` / `syncBuildingAddress` both build from `address.ts`.
`property-backfill` and `property.service`'s `ensureBuildingProperty` share the Property link. Both
services are area files that **only the handlers import** (`areaFilesOnlyTheSurfaceImports` in
`reach.json`). **Proposal: the NestJS buildings module calls `address.service` and `property.service`;
it does not copy them.** If the port reimplemented them, the backfill tests would keep passing against
a rule the product no longer used. Those tests import both services by name (`property-backfill.test.ts:13`,
`address-backfill.test.ts:8`), so the services must stay where they are.

**Kept runnable and tested, by three checks:**
- `reach.mjs` walks the full import closure of the 2 backfills, their 2 tests and their 7 runners
  (`p0-step3-property-up/down/roundtrip`, `p0-step4-address-up/down/check/hook`). Each must reach
  none of the surface. The plant (an import of `BuildingController` added to `property-backfill.ts`)
  reddens all 11 closures, by name.
- CI runs `tsc -p scripts/p2/mongo-bound-suites/tsconfig.backfills.json`: the seven runners typecheck
  together with everything they import. It took about 20 s here and exited 0. A planted type error in
  `property-backfill.ts` makes it exit 2 and name the file.
- The tests: `property-backfill.test.ts` and `address-backfill.test.ts` ran **24 of 24 passed** here,
  and they are in the full suite.

---

## 5. The gate, and how to re-run it

| what | command | verdict |
|---|---|---|
| measure and judge | `node apps/api/scripts/p2/mongo-bound-suites/reach.mjs` | exit code + JSON `verdict`, `undecided`, `staleDecisions`, `badDecisions`, `problems`, `addedSincePinned` |
| regenerate `reach.json` | `… reach.mjs --write` | refuses (exit 1, `REFUSED`) while any reaching file is undecided |
| prove the gate both ways | `bash apps/api/scripts/p2/mongo-bound-suites/prove-gate.sh [out.json]` | `gate-proof.json`: 16 arms, all as stated |
| prove the read reference | `node apps/api/scripts/p2/mongo-bound-suites/prove-read-reference.mjs <pinned-worktree> <out>` | `read-reference-proof/proof.json` |
| backfill runners | `tsc -p apps/api/scripts/p2/mongo-bound-suites/tsconfig.backfills.json` | exit code |

`prove-gate.sh` runs its plants against real files, and each plant is asserted to have landed:

- A **new test importing `FacilityCompanyController`** fails the gate. It is named in `undecided` and
  in `addedSincePinned`, from the repository root and from `apps/api/src/routes`.
- A **new scripts/ test that only names `/api/v1/admin/facilities`** fails the gate.
- A **new test that walks the real admin router** fails the gate.
- `--write` refuses while a plant is in place.
- **Retiring `BuildingController.photo.test.ts`** is refused with *"it moves"*.
- A **decision for a file that reaches nothing** is reported as stale.
- The **backfill plant** fails the gate, and so does the **backfill type plant**.
- `--write` run twice on the clean tree is byte-identical.

CI runs all three gates after P2-01's write-inventory gate.

**When a deletion PR lands,** the gate goes red until `decisions.json` and `reach.json` follow. A
**move** changes the file in that PR. A **keep-pinned** file keeps its entry for as long as it still
names or walks module routes on main. If it stops reaching the module, its decision becomes stale and
the gate makes the PR remove it, with that PR's reason. Either way, no test is dropped silently.
