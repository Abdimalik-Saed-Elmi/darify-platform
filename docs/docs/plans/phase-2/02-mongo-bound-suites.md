# Phase 2, slice 4 (P2-04): the tests that reach the buildings/core Express handlers

**Written 6 December 2026 against `main` at `db37b02c`, revised the same day after the Fable review
and the owner's ruling on recordings, against `main` at `46d71c86` (PR #116, the write comparator,
merged).** Issue #102. This document covers three of the owner's safeguards from 6 December (plan
`01-buildings-core.md` §3.2): safeguard 2 (the tests), safeguard 1 (the named reference for reads
after deletion) and safeguard 3 (the backfills). Paths are relative to `apps/api/` unless they start
with `apps/` or `docs/`.

**What it settles, before any buildings/core Express handler is deleted:**

1. **61 files reach the module.** The list is measured, not counted by hand: 23 vitest files, 37
   harness scripts and 1 web harness. The generator is `scripts/p2/mongo-bound-suites/reach.mjs` and
   its output is `reach.json`. CI fails when a new file reaches the module without a decision, and
   also when a decided file disappears without saying where its assertions went.
2. **Every file has a written decision** in `decisions.json`: 22 move, 20 keep-pinned, 18 stays,
   0 retire, and 1 split (the golden master). `keep-pinned` decisions are structured: each names a
   harness lane, a recording path and an existing generator script.
3. **Reads are judged against recordings after a route is deleted** (owner ruling, 6 December).
   - The pinned legacy app, served live from its own worktree, is only the **generator**.
   - Each deletion PR commits arm A's raw responses, together with the pinned git ref and the fixture
     fingerprint. The comparator then replays them.
   - Both halves are proven: the generator works on a pinned worktree, including a drifted pin, and
     the unchanged `run.ts` passes against a replay and fails on a planted recorded value.
   - A native replay arm in `run.ts` is follow-up **#122**.
4. **Four of the five module lanes were mixed; #121 split them.** Each is now `<lane>-module` (the
   module only) and `<lane>-rest`, and a lane loads only its own routers. Deleting the module's
   routers stops the module lanes by name and no other lane (§2.4).
5. **The Phase 0 backfills import nothing from the handlers.** The gate proves it, and CI typechecks
   the scripts that run them.

---

## 1. The measured list

### 1.1 Why neither "13" nor "8"

The plan cites 13, a reviewer's count of *"test files that import the module's controllers or
routers"*. A regex for direct imports found 8. Each of those counted only one kind of reach. The
measurement finds 13 vitest files that reach the handlers **directly**, but five of them never import
a controller:
- three name the handler file by path and read its source;
- two import only the handler's zod schema.

Beyond those 13, 10 more vitest files reach the module:
- 7 load it through a router mount and drive its routes. One of them, `pm-routes-characterisation`,
  records 97 module rows, and the gateway sweep covers all 452 reads.
- 3 name module segments, which turn out to be object-storage key prefixes.

37 harness scripts also reach it, among them the golden master and the write comparator.

### 1.2 Method (`reach.mjs`: static, cwd-independent)

**The surface that a port deletes.**
- **Routers.** The 9 router files that `scripts/p2/core-writes/module.ts` walks.
  `MODULE_ROUTER_EXPORTS` names which of each file's exports are the module's routers;
  `Building.Routes.ts` used to export pm's `buildingMaintenanceRoutes` too; #121 moved it into its own
  file, `BuildingMaintenance.Routes.ts` (same router, same handlers, same mount order).
- **Controllers.** The 9 controllers those routers import. Two other controllers are named as other
  areas' (`BuildingMaintenanceController` is pm's, `owner-login.controller` is platform's).
- **Handler-private files.** 5 files outside `src/areas/` that only the controllers import.
- **Not surface:** files under `src/areas/` that only the handlers import, such as
  `building-pin.service` and `property.service`. These are the areas' own services, which the NestJS
  module reuses, so they are listed but not counted as surface.

**The graph** covers all of `src/` and `scripts/`. A file reaches another through any of these:
- **Imports.** Static and dynamic imports, and `require`, as found by `ts.preProcessFile`.
- **Specifiers held in a variable.** A literal that *is* a specifier, such as the M2 walkers'
  `MOUNTS` tables.
- **Template-literal specifiers.** `import(\`@/controller/admin/building/${ctl}\`)` reaches every
  matching file in that directory.
- **`vi.mock` targets.**
- **Paths.** A literal that is exactly the path of an existing file, a path assembled from
  `path.join`/`path.resolve` fragments or `[...].join("/")` (matched by suffix), or a shell token
  `$HERE/x.sh` or `${API}/scripts/x.ts` (the repo's sibling idiom).

**String literals** come from the parser, so text in comments is ignored. A literal built by `+`
concatenation is folded into one string, with each non-literal operand standing for a substitution.

**Reach is classed** as **direct**, **mount** or **http**. Each entry also records:
- `hitPaths`: which of the module's 95 routes the file names (the 60 writes plus the 35 reads).
- `moduleSegments`: module route segments named as fragments in a file that makes HTTP calls, e.g.
  `SEG=facilities` followed by `curl .../admin/$SEG`.
- `walksRoutes`: whether it loads a route walker or the m2 route inventory.
- `ownLanes` / `ownModuleLanes`: the harness lanes the file names as its own, and which of those
  mount module routers. A comparator or harness runner that names no lane runs the default lane,
  m1c.

**The lanes** are parsed from `lane-mounts.ts` into `reach.json` → `lanes`: each lane is
`module-only`, `mixed` or `none`.

**The entries** are:
- every vitest file in `apps/api`;
- every `scripts/` harness root;
- **every test file anywhere under `apps/web`**, plus `apps/web/harness`;
- the repository's `scripts/`.

**Limits, named, because the walk is static:**
- **Runtime data.** A route chosen from data at run time, such as a URL read from a database row or
  a JSON plan, is seen only if the file also names a module path or segment, or loads a walker.
- **Ad hoc HTTP clients.** A segment fragment counts only in a file with an HTTP indicator (`fetch`,
  `supertest`, `request(`, `axios`, `curl`, `wget`, a localhost URL). An HTTP client the regex does
  not know is missed.
- **Shell scripts are not parsed.** Their non-comment lines are tokenised, so a path built across
  several shell variables is missed.
- **Area services are excluded by design.** A test of an area service the handlers use (e.g.
  `building-pin.service`) is not listed: the port reuses that service, and its test keeps testing it.
- **Hand-read entries.** One entry reaches through a mount with no named route, segment or walker:
  `write-comparator/serve-arm.ts`. It was read by hand; it serves the whole legacy app.

### 1.3 The 61

| file | kind | reach | module routes named | own module lanes | decision |
|---|---|---|---|---|---|
| `apps/web/harness/dom-snapshot.mjs` | outside-api | http | 7 |  | **move** |
| `scripts/ab-comparator/normalisation-rules.test.ts` | vitest | http | 14 |  | **stays** |
| `scripts/ab-comparator/run.ts` | harness | http, walks | 35 | m1c | **keep-pinned** lane m1c |
| `scripts/golden-master/run.ts` | harness | direct | 3 |  | **split** |
| `scripts/m2/measure-by-name-band-routes.ts` | harness | mount, walks | 0 |  | **keep-pinned** |
| `scripts/m2/measure-volatile-settings.mjs` | harness | http | 6 |  | **stays** |
| `scripts/m2/narrow-by-name-band-routes.ts` | harness | mount, walks | 0 |  | **keep-pinned** |
| `scripts/m2/plant-core-manager.sh` | harness | http, walks | 35 | m1c | **keep-pinned** lane m2-core-manager |
| `scripts/m2/plant-tenancy-people.sh` | harness | mount, walks | 35 | m1c | **keep-pinned** lane m2-tenancy-people |
| `scripts/m2/prove-m1c-unmoved.sh` | harness | mount, walks | 35 | m1c | **keep-pinned** lane m1c |
| `scripts/m2/retake-associations.sh` | harness | mount, walks | 35 |  | **stays** |
| `scripts/m2/retake-auth-audit.sh` | harness | mount, walks | 35 |  | **stays** |
| `scripts/m2/retake-core-admin.sh` | harness | mount, walks | 35 | m2-core-admin | **keep-pinned** lane m2-core-admin |
| `scripts/m2/retake-core-manager.sh` | harness | mount, walks | 35 | m2-core-manager | **keep-pinned** lane m2-core-manager |
| `scripts/m2/retake-global-platform.sh` | harness | mount, walks | 35 |  | **stays** |
| `scripts/m2/retake-inventory.sh` | harness | mount, walks | 35 |  | **stays** |
| `scripts/m2/retake-leases.sh` | harness | mount, walks | 35 |  | **stays** |
| `scripts/m2/retake-m1c.sh` | harness | mount, walks | 35 | m1c | **keep-pinned** lane m1c |
| `scripts/m2/retake-maintenance-suppliers.sh` | harness | mount, walks | 35 |  | **stays** |
| `scripts/m2/retake-messaging-webhooks.sh` | harness | mount, walks | 35 |  | **stays** |
| `scripts/m2/retake-owner-tenant-financials.sh` | harness | mount, walks | 35 |  | **stays** |
| `scripts/m2/retake-port66-lane.sh` | harness | mount, walks | 35 | m1c | **keep-pinned** lane m2-core-admin |
| `scripts/m2/retake-settings.sh` | harness | mount, walks | 35 |  | **stays** |
| `scripts/m2/retake-tenancy-people.sh` | harness | mount, walks | 35 | m2-tenancy-people | **keep-pinned** lane m2-tenancy-people |
| `scripts/m2/retake-utility-billing.sh` | harness | mount, walks | 35 |  | **stays** |
| `scripts/m2/route-inventory.ts` | harness | mount, walks | 0 |  | **move** (medium) |
| `scripts/m2/run-comparator-core-manager.sh` | harness | http, walks | 35 | m2-core-manager | **keep-pinned** lane m2-core-manager |
| `scripts/m2/seed-associations.mjs` | harness | http | 0 (segments: buildings) |  | **stays** |
| `scripts/m2/serve-both.sh` | harness | mount | 19 | m2-core-admin | **keep-pinned** lane m2-core-admin |
| `scripts/m2/sweep-whole-row-routes.ts` | harness | mount, walks | 0 |  | **keep-pinned** |
| `scripts/objectid-sweep/probe-harness-location.js` | harness | direct | 20 | m1c | **keep-pinned** lane m1c |
| `scripts/p2/core-writes/inventory.ts` | harness | mount, walks | 3 |  | **move** (small) |
| `scripts/p2/core-writes/observe.sh` | harness | mount | 44 |  | **keep-pinned** |
| `scripts/p2/core-writes/observe.ts` | harness | mount | 44 |  | **keep-pinned** |
| `scripts/p2/core-writes/prove-gate.sh` | harness | direct | 4 |  | **move** (small) |
| `scripts/p2/write-comparator/run-lane.sh` | harness | mount | 1 |  | **keep-pinned** |
| `scripts/p2/write-comparator/run.ts` | harness | mount | 1 |  | **keep-pinned** |
| `scripts/p2/write-comparator/serve-arm.ts` | harness | mount | 0 |  | **move** |
| `scripts/postgres-boot/serve-aggregate.ts` | harness | direct, walks | 19 | m1c | **keep-pinned** lane m1c |
| `src/architecture/brief11-s5-kernel.test.ts` | vitest | direct | 0 |  | **move** |
| `src/architecture/composition-root.test.ts` | vitest | direct | 0 |  | **move** |
| `src/areas/core/ownership-single-writer.test.ts` | vitest | mount | 56 |  | **stays** |
| `src/areas/core/unit-handover.mongo.test.ts` | vitest | direct | 0 |  | **move** |
| `src/areas/platform/access/pm-write-gate.test.ts` | vitest | http | 12 |  | **stays** |
| `src/areas/platform/owner-login/owner-login.mongo.test.ts` | vitest | direct | 0 |  | **move** |
| `src/areas/pm/rental-profile/unit-creators.test.ts` | vitest | direct | 0 |  | **move** |
| `src/areas/sales/deal-papers-private.test.ts` | vitest | http | 0 (segments: units) |  | **stays** |
| `src/controller/admin/building/BuildingController.photo.test.ts` | vitest | direct | 0 |  | **move** |
| `src/controller/admin/building/BuildingController.pin.test.ts` | vitest | direct | 1 |  | **move** |
| `src/controller/admin/sales/TitleController.private-acl.test.ts` | vitest | direct | 0 |  | **move** |
| `src/controller/admin/unit/UnitCompanyController.photo.test.ts` | vitest | direct | 0 |  | **move** |
| `src/controller/manager/manager-pm-scope.b17.test.ts` | vitest | direct | 0 |  | **move** (large) |
| `src/gateway/gateway-fall-through.test.ts` | vitest | mount | 3 |  | **move** |
| `src/gateway/gateway-read-sweep.test.ts` | vitest | mount, walks | 0 |  | **move** |
| `src/lib/digitalocean-spaces.private.test.ts` | vitest | http | 0 (segments: units) |  | **stays** |
| `src/lib/private-acl-plan.test.ts` | vitest | http | 0 (segments: units) |  | **stays** |
| `src/routes/admin/module-switch-proof.test.ts` | vitest | direct, walks | 2 |  | **move** |
| `src/routes/admin/pm-routes-characterisation.test.ts` | vitest | mount, walks | 0 |  | **move** (medium) |
| `src/routes/admin/pm-write-route-count.test.ts` | vitest | mount, walks | 10 |  | **move** |
| `src/routes/admin/unit/unit-handover-company-seller.test.ts` | vitest | direct | 0 |  | **move** |
| `src/validation/admin/association/quota-lower-bound.test.ts` | vitest | direct | 0 |  | **move** |

The chains are in `reach.json`, and the reasons are in `decisions.json`.

---

## 2. The decisions

### 2.1 The values, and what the gate enforces

- **move.** Re-pointed at the NestJS module, or at the gateway, in the PR that deletes what it
  reaches.
- **keep-pinned.** Its module part is judged against a **recording** of the pinned legacy app (§3).
  The decision carries `pinned: {lane, recording, generator, how}`, and the gate checks each field:
  - `lane` is a harness lane that mounts a module router, or `null`;
  - `lane` is one of the file's own module lanes, when the file names its lanes;
  - `recording` lies under `scripts/p2/recordings/`;
  - `generator` names an existing script.
- **retire.** Refused for any file that imports the surface directly or names no route. A unit-level
  test is never retired; it moves.
- **stays.** Refused in three cases:
  - the file imports the surface directly;
  - **its own lane mounts a module router**;
  - it names module routes or segments, or walks routes, without a `whyNotACall`.
- **split.** Parts with their own decisions. A part may be **deferred** only with `untilPhase`, and
  only when every route it names is class MONEY in `core-writes/inventory.json`.

**A decided file never just disappears.**
- **Deleted file.** If a decided file is deleted, its entry must stay and must name an existing
  `movedTo`; otherwise the gate reports it as `vanished`.
- **File that stops reaching.** It keeps its entry with a `noLongerReaches` reason; otherwise the
  gate reports it as `staleDecisions`.
- **Removed entry.** Entries are compared with the decisions committed at **origin/main** and at
  **HEAD**. An entry removed against either base is reported as `dropped`. This is how the review's
  plant is caught: deleting `manager-pm-scope.b17.test.ts` together with its entry, then running
  `--write`, now fails.
- **`--write` refuses** while anything is undecided, vanished, dropped or badly decided.

### 2.2 The moves that are not small

- **`manager-pm-scope.b17.test.ts` (large).** Its 20 cases check which rows a manager's scoped lists
  return, over FakePrisma. They move with each handler.
- **`scripts/m2/route-inventory.ts` (medium).** It produces the 452-read denominator. Unless it also
  walks the NestJS registrations by name, the denominator would shrink silently after a deletion.
  `gateway-read-sweep` needs the same change.
- **`pm-routes-characterisation.test.ts` (medium).** It holds 97 recorded module rows. Its walk is
  re-pointed at the gateway, and those rows keep being compared with the NestJS answers.

### 2.3 The golden master, split in two

`scenario.ts` reaches two module handlers whose fates differ:

- **Ownership writes: deferred until Phase 3.** `scenario.ts:164-168` calls
  `OwnershipController.createOwnershipForUnit` three times. `POST /units/:unitId/ownerships` is class
  **MONEY** (`core-writes/inventory.json`), so it is not ported in Phase 2. The golden master keeps
  calling the Express handler unchanged until the Phase 3 port decides what happens to it.
- **Unit reads: move in Phase 2, with a named fallback.** `scenario.ts:241-244` calls the unit list
  and detail handlers.
  - The earlier text said the golden master would call the NestJS handlers on the Mongo client. That
    was wrong: under ruling Q2 the NestJS stack is PostgreSQL-only, and the golden master is
    MongoDB-only.
  - So in the PR that deletes those two handlers, the golden master stops calling them. The
    "unit list" and "unit detail" screens leave its canonical output, declared by name in
    `golden-master/expected-differences.json`.
  - Those two reads are then judged by the m2-core-admin lane's recording of `GET /units` and
    `GET /units/:unitId` at the pinned ref.

### 2.4 The harness: mixed lanes (corrected)

The first version said each deletion PR would remove the module lanes from main's harness. **That is
impossible for four of the five module lanes.** `reach.json` → `lanes` measures:
- **m1c** is module-only.
- **m2-core-admin** is mixed, with pm maintenance mounted beside the module.
- **m2-core-manager** is mixed.
- **m2-tenancy-people** is mixed (tenants and owners beside facilities, unit types and persons).
- **m2-hrm-branches** is mixed (`/branches/:branchId/units` beside hrm).

A mixed lane cannot stay on main once the module's routers are deleted. It also cannot be served
from the pinned ref for long, because its other half moves on with main.

There is a second problem. `serve-aggregate.ts` imports `Building.Routes` at the top, and
`lane-mounts.ts` imports ten module routers for every lane. Deleting one router file therefore stops
**every** lane from compiling, including the 17 lanes that never mount the module.

**Done in #121, before the first deletion (slice 5):**
- **Split.** `m2-core-admin`, `m2-core-manager`, `m2-tenancy-people` and `m2-hrm-branches` are gone;
  each is `<lane>-module` + `<lane>-rest`. An old name is refused, naming its halves. `reach.json` →
  `totals.mixedModuleLanes` is **0**, and the gate holds it there. `/admin/branches` is the module's
  (Branch.Routes.ts re-exports `branchCoreRoutes`), so it is in `m2-hrm-branches-module`.
  Proof: `apps/api/scripts/p2/lane-split/evidence/` - `route-tables.before.json` (base c7af2230) and
  `route-tables.after.json`, judged by `prove-split.mjs` into `split-proof.json`: per old lane, the
  union of its halves is its table byte for byte (empty diff); every other lane is equal in order;
  at runtime every `-module` lane serves only module routes (plus the one route `inventory.json`
  lists as carved out of a module router file: platform's owner login on Person.Routes.ts), and no
  other lane serves one.
- **Lazy.** `scripts/postgres-boot/lanes/<lane>.ts` holds each lane's mounts; `lane-mounts.ts`
  `require`s only the served lane's file, and `serve-aggregate.ts` imports no router. A lane that
  cannot load or mount its routers refuses: `harness lane <lane> cannot load its routers`. CI
  typechecks the lane files one by one (`tsconfig.lanes.json`). Proof: `plant-delete-module-routers.mjs`
  DELETES every module router file outright (and Branch.Routes.ts, only a re-export of one; nothing is
  rewritten) in a throwaway worktree; `prove-lazy.mjs` judges `evidence/lazy-proof.json` - every
  module lane refuses by name, every other lane boots with an unchanged table, and the typecheck fails
  only in module lane files.
- **By file, gated (#121 review).** The review found three `-rest` lanes taking pm's
  `buildingMaintenanceRoutes` from `Building.Routes.ts`: they loaded the module's router file (all four
  module routers and their controllers) while `reach.mjs` read them as `none`, because it classed by
  export name; and nothing failed the gate on a mixed lane. Fixed: the maintenance router moved to
  `BuildingMaintenance.Routes.ts`; `reach.mjs` classes a lane by the module router FILES it loads too
  (`loadsModuleRouterFiles`), a mixed lane is a gate failure naming the lane and what it mixes, and
  `--write` refuses to pin one. `prove-gate.sh` arm `plant-mixed-lane` (the review's plant: `/hrm` in
  `m2-hrm-branches-module`) must FAIL and its `--write` must be REFUSED. Re-proved at the fix (c886328a/9f97eb92):
  route tables equal to the previous ones in order (`evidence/split-proof.json`), the plant deleting
  ten files and rewriting none (`evidence/lazy-proof.json`), `evidence/gate-proof.json` 27/27 arms as
  stated, and the three `-rest` lanes whose files changed re-taken once from nothing, PASS
  (`evidence/retakes-review-fix/`).
- **Comparator halves.** `ab-comparator/lanes.ts` derives each half from the old lane
  (`lane-split.ts`): plan and rules restricted to its routes; `run.ts` sets aside the other half's
  declared differences (counted in the report as `declarationsSetAside`) and refuses `--record`. The
  retake drivers take `RETAKE_LANE=<half>`; `lane-split/retake-split-lane.sh <half> <slot> <out>` runs
  one from nothing on its own mongod, dbpath, PostgreSQL database and ports. Each of the eight halves was re-taken from nothing twice at 8f64ccaf
  (`lane-split/evidence/retakes/`): 16 retakes, every comparator report PASS, both arms clean at that
  commit; per old lane the halves compare exactly its requests (511, 400, 418, 166), and every
  request's statuses and difference count equal the old lane's latest PASS report
  (`retakes/per-request-verdicts.json`).
- **Identity.** `serving-tree.ts` measures, at boot, from the serving tree itself: `git rev-parse HEAD`
  and `git status --porcelain` over apps/api, package.json and pnpm-lock.yaml. `/__harness/identity`
  (and the write comparator's `/__p2/identity`) answer `servingTree {sha, dirty, dirtyPaths}`. A tree
  that cannot be measured does not serve. Both comparators refuse (exit 2) an arm that does not state
  its commit, and every report carries `trees.{mongo,postgres}.{sha,dirty}`. A dirty tree is
  **flagged** by the harness and **refused** by the recorder.
- **Pin tags.** Annotated, pushed, never moved: `p2-pin/<group>/<yyyy-mm-dd>` (first:
  `p2-pin/buildings-core/2026-12-06`). See §3.2.

---

## 3. The read reference after deletion: recordings (owner ruling, 6 December)

**The rule.** ADR-057 says the port is compared *"against the recording"*. Reads after an Express
route is deleted are therefore judged against a recording:

1. **Generator.** The pinned legacy app, served live by the harness from its own worktree, generates
   the recording and does nothing else.
2. **Recording.** Each deletion PR commits arm A's raw responses (status, headers, body bytes) for
   the group's lanes under `scripts/p2/recordings/`. The file's header names:
   - the pinned git ref (a pushed tag, #121);
   - the fixture fingerprint (MongoDB `dbHash` md5).
3. **Replay.** The comparator replays the committed recording, in CI, with no second install.

**What changed from the first version.** The first version chose "the pinned worktree, served live,
as arm A". Under the ruling, that live arm is the generator only. The recording, not the live app, is
the reference.

### 3.1 Proof that the generator works (kept from the first version)

`prove-read-reference.mjs` runs the m1c lane through the unmodified `run.ts`, three times. The
committed result, `read-reference-proof/proof.json`, is **AS-STATED**:

| arm | measured |
|---|---|
| A = a pinned worktree with its own `pnpm install`, on MongoDB; B = main on PostgreSQL | exit 0, PASS, 66 comparisons |
| main with a module route deleted (a plant, asserted to have landed); A = pinned | exit 2: the route is named |
| A = main itself, with the same plant | exit 1, FAIL: `coverage.foreign` names the route. Main cannot be the reference |

During the review, the same proof was re-run on a **drifted** pin, `c1aa9c4d` (315 commits behind),
with the same three results.

### 3.2 Proof that a replay is a reference the comparator can pass and fail against

The tool is `record-replay.mjs`, which has two modes:
- **record:** a proxy in front of the generator's harness writes every answer `run.ts` asks for,
  identity and route table included, as NDJSON. The header carries the fixture md5. A key that answers
  differently on a repeat is refused. Since #121 it takes `--tag p2-pin/<group>/<yyyy-mm-dd>` (the old
  `--ref` is refused) and refuses to start unless the generator states a **clean** serving tree and
  `git ls-remote origin` lists the tag naming exactly that commit. The header carries `pinnedRef` (the
  tag), `pinnedSha` and the generator's identity.
- **check:** `record-replay.mjs check --file <rec>` re-verifies a committed recording: its tag is
  still on origin naming `pinnedSha`, and every recorded identity states that clean commit.
  `lane-split/prove-pin.mjs` proves it both ways (`evidence/pin-proof.json`): a pushed tag records and checks;
  an unpushed tag, a bare `--ref` and a dirty generator are refused; a moved header fails `check`.
- **replay:** serves those answers. A request that was not recorded gets 599, and a fixture
  fingerprint that differs from the recorded one refuses to start.

`prove-replay.mjs` produced `replay-proof/replay-proof.json`, verdict **AS-STATED**, using the
unmodified `run.ts` on the m1c lane:

| arm | measured |
|---|---|
| generate: A = recorder in front of the generator's harness (MongoDB); B = main (PostgreSQL) | exit 0, PASS; 68 answers recorded; header = generator sha + fixture md5 |
| replay: generator and recorder **stopped**; A = replay of the file | exit 0, PASS: the reference needs no legacy app |
| plant: one recorded Building name changed (asserted to have landed) | exit 1, FAIL; the undeclared difference is `GET /api/v1/admin/buildings … /data/0/name` |
| fixture: a recording whose fingerprint is not the fixture's | replay refuses to start, exit 2 |
| MongoDB read-only | `dbHash` unchanged |

**Size.** The raw m1c recording is 8.7 MB, because each Building answer is about 2 MB. Only its
manifest is committed (`replay-proof/m1c-manifest.json`: key, status, bytes and sha256 per answer).
Where deletion PRs store their raw recordings is part of #122.

### 3.3 What `run.ts` still needs: follow-up #122 (`ready-for-agent`, `model:opus`)

The proxy replay proves the reference works without changing `run.ts`, but **`run.ts` still reads
arm A's fixture rows from MongoDB** (`AB_MONGO_URL`). It uses them to build its plans and to resolve
`legacy_id`. So a CI replay today still needs the MongoDB fixture: a second database, though not a
second install.

#122 specifies a native replay arm:
- `AB_REPLAY=<recording>` replaces `AB_MONGO_BASE`.
- The recording also stores the fingerprinted plan inputs, so the plans and the id resolution are
  rebuilt without MongoDB.
- The fingerprint is checked against the fixture the PostgreSQL side was loaded from.
- The report carries `armA: {replay, pinnedRef, fixture}`.
- An unrecorded request fails the run.
- The write comparator gets the same shape: request, raw response and row delta per scenario.
- CI replays every committed recording.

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
| measure and judge | `node apps/api/scripts/p2/mongo-bound-suites/reach.mjs` | exit code + JSON `verdict`, `undecided`, `staleDecisions`, `vanished`, `dropped`, `badDecisions`, `problems` |
| regenerate `reach.json` | `… reach.mjs --write` | refuses (exit 1, `REFUSED`) while anything is undecided, vanished, dropped or badly decided |
| prove the gate both ways | `bash apps/api/scripts/p2/mongo-bound-suites/prove-gate.sh [out.json]` | `gate-proof.json` |
| prove the generator | `node …/prove-read-reference.mjs <pinned-worktree> <out>` | `read-reference-proof/proof.json` |
| prove the replay | `node …/prove-replay.mjs <out> [<generator apps/api>] --tag <p2-pin tag>` | `replay-proof/replay-proof.json` |
| check a recording's pin | `node …/record-replay.mjs check --file <rec>` | exit code + JSON `verdict` |
| prove the split (#121) | `node apps/api/scripts/p2/lane-split/prove-split.mjs --before … --after … --out …` | `lane-split/evidence/split-proof.json` |
| prove lazy lanes (#121) | `node …/lane-split/prove-lazy.mjs …` (see its header) | `lane-split/evidence/lazy-proof.json` |
| prove pin tags (#121) | `node …/lane-split/prove-pin.mjs --tag <p2-pin tag> --out <dir outside the repo>` | `lane-split/evidence/pin-proof.json` |
| lane typecheck (#121) | `tsc -p apps/api/scripts/postgres-boot/tsconfig.lanes.json` | exit code |
| backfill runners | `tsc -p apps/api/scripts/p2/mongo-bound-suites/tsconfig.backfills.json` | exit code |

`prove-gate.sh` plants against real files, and each plant is asserted to have landed.

**New files that must be caught:**
- a new test importing a controller (checked from the root and from a subdirectory);
- an HTTP-only test;
- a router-walking test;
- **the five kinds the review planted:**
  - a path joined from fragments;
  - a template-literal controller import;
  - a source read through `path.join` fragments;
  - a shell harness calling `"$HERE/serve-both.sh"` and `curl …/admin/$SEG`;
  - a test in `apps/web/lib`.

**Decisions that must be refused:**
- **the review's decision plants:**
  - b17 deleted together with its entry, then `--write` (reported as `dropped`);
  - b17 deleted while its entry is kept without `movedTo` (reported as `vanished`);
  - `retake-m1c.sh` decided `keep-pinned` with `pinnedHow: "x"` (refused);
  - `retake-m1c.sh` decided `stays` with filler text (refused, because its own lane m1c mounts the
    module);
- a retired unit-level test;
- a stale decision.

**Other arms:**
- a backfill that reaches a handler, and a backfill type error;
- a byte-identical rewrite.

CI runs the gate, its plants and the backfill typecheck after P2-01's gate.
