# M2 ticket 70: bounded pagination for the missing-relation sorts (6 December 2026)

Ticket: `docs/docs/plans/migration/70-bounded-missing-relation-pagination.md`. Ticket 68 (PR #52) made
the two PAGINATED sites that sort Units by their OPTIONAL building's name -
`UnitAssignmentController.listUnitAssignments` (unit-centric mode) and
`OwnerProfileController.listOwnerUnits` - read the WHOLE matching set per request on PostgreSQL and
cut the page after a post-fetch repartition. This ticket bounds that read to the page.

Resources (no other session's): mongod 27701 (measurement), 27711-27712, 27721-27722, 27731-27732,
27741-27744 on dbpaths under `C:/dev/t70-dbs`; PostgreSQL `t70_*` in `sukaan-pg`; harness 4971-4992.
Each dbpath and database was removed once its evidence was in this directory (`cleanup/`). The shared
fixture `sukaan_b23_test` on 27017 was only READ.

## 1. The design

`src/lib/missing-relation-sort.ts` gains `missingRelationPagePlan` (pure) and
`pageAcrossMissingRelation`. MongoDB's page is the concatenation of two contiguous blocks - the rows
whose relation is MISSING and the rows whose relation is PRESENT - ordered as `MONGO_MISSING_RELATION`
says (missing first ascending, last descending); inside each block both engines already agree (PR #52's
measurement). So on PostgreSQL each site runs, per request:

1. `count(where)` and `count(where AND <relation> is null)` in parallel;
2. at most two bounded `findMany`s - the missing block and the present block, each with the site's
   ORIGINAL orderBy and its slice (`skip`/`take`) computed across the boundary, in the database. A block
   whose slice takes nothing is not queried.

The block predicate is the RELATION (`building: { is: null }` / `isNot: null`; through `unit` for
Ownership), not `buildingId: null` - the same LEFT JOIN NULL the sort sees (PR #52 review item 4). The
MongoDB arm runs the one paged query it always ran. `occupancy-vacancy.service` (unpaginated) still uses
`mongoMissingRelationOrder` and is unchanged.

## 2. Test-first

| What | Artifact | Result |
|---|---|---|
| Site tests (`src/controller/admin/owner/missing-relation-pages.t70.test.ts`): both handlers through FakePrisma, with an overlay answering the two sorted delegates as PostgreSQL does (NULLS LAST asc) and COUNTING the rows returned; 9 page cases per site against MongoDB's order written out by hand | `tests/red-sites-at-origin-main.json` | **18 of 18 RED at origin/main, on the bound alone** (8 rows read for a 2-row page, etc.; every page and total already matched) |
| The same, after the fix, plus the library tests | `tests/green-sites-and-lib.json` | 46 of 46 green |
| Control: the direction flipped to `desc` at both sites | `tests/control-sabotage-direction-desc.json` | 10 of 18 red on page content (the 8 that pass are pages the flip cannot move: beyond the total, empty or all-missing block) |
| Library (`src/lib/missing-relation-sort.test.ts`): the ticket's matrix both directions (s<M, straddling, s=M, s>M, last partial, beyond total, empty missing block, all-missing block, nothing matches), each equal to ticket 68's repartition-then-slice and reading exactly the page; plus EXHAUSTIVE M,P in 0..5, skip 0..11, take 1..7, both directions (6,048 cases) | in `green-sites-and-lib.json` | green |

## 3. Measured on a planted lane copy (`measure/`)

An m2-core-admin lane copy carrying ticket 69's plant (Unit `T68-NO-BUILDING` without `buildingId`,
its RentalProfile and an Ownership; `measure/plant-building-less-unit.json`), the sites' own handlers
called on each arm by `scripts/m2/measure-bounded-missing-relation-pages.ts`, which counts the rows
every sorted `findMany` returned through a query extension on the application's own client. The two
site files were swapped between origin/main's and this branch's (`how/t70-measure.sh`), clock frozen.

| Judge (`scripts/m2/judge-bounded-missing-relation-pages.mjs`) | Exit |
|---|---|
| origin/main, parity + `--bound` (`judge-before-bound.json`) | **1** - all 20 cases' pages agree, 16 named UNBOUNDED: 49 rows read for every unit-assignments page of the unfiltered set, 17 for every owners/units page (the other 4 are pages whose whole matching set already fits the limit) |
| origin/main, parity only (`judge-before-parity-only.json`) | 0 |
| this branch, parity + `--bound` (`judge-after-bound.json`) | **0** - 20 of 20 equal pages, order and totals; PostgreSQL rows read = the page (1, 2, 1, 1, 20, 5, 9, 0, 5, 1, 6 / 1, 2, 1, 1, 10, 7, 0, 0, 1); the planted Unit is IN the compared page in 8 cases |

MongoDB arm PINNED: `cmp-mongo-pin.txt` - all 20 responses byte-identical before vs after AND before
vs before-again (A-B-A). PostgreSQL before vs after: `cmp-postgres-before-after.txt`, 20 of 20
byte-identical - the bounded read returns exactly what the whole-set read returned.

## 4. The sweep (`sweep/`)

`sweep-missing-relation-sorts.mjs` gains the `two-block` treatment (a `Ticket 70` comment, a
`pageAcrossMissingRelation` call whose direction equals the orderBy's, the relation block predicates,
the `if (usePostgres)` guard). Fixed tree: PASS exit 0 (`sweep-fixed.json`). Sabotages: direction
flipped at UnitAssignmentController - FAIL exit 1 naming it; OwnerProfileController's blocks cut by
`buildingId: null` instead of the relation - FAIL exit 1 naming it; reverted - PASS exit 0
(`EXIT-CODES.txt`). Before the sweep learnt the treatment it FAILED (exit 1) on this branch's tree,
naming both sites - it watches them, it does not wave them through.

## 5. The lanes, from nothing, from this branch, twice each

Every lane that carries one of the three `missing-relation-sort` call sites, each built from nothing
TWICE on this ticket's own resources, every build WITH ticket 69's planted building-less Unit. The code
under test is the working tree at origin/main ef6afddd plus this change; the three source files' blob ids
are in `CODE-UNDER-TEST.txt` and equal the committed blobs. Verdicts are read from each report's own
`verdict` field and the drivers' exit codes, never from a log line.

| Lane (call site) | How | Run 1 | Run 2 | Stability (`compare-two-reports.mjs`) |
|---|---|---|---|---|
| m2-core-admin (admin `owners/:ownerId/units`, site 1) | `run-post-backfill-wave.sh retake-core-admin.sh` (plant is a default step since ticket 92) | exit 0, PASS, 0 undeclared, 0 stale, 511 comparisons | exit 0, PASS, same | exit 0 |
| m2-core-manager (manager `owners/:ownerId/units`, site 1) | `how/t70-run-core-manager.sh` (ticket 69's wrapper) | exit 0, compare1 + compare2 PASS, 401 each | exit 0, same | exit 0 |
| m2-tenancy-people (admin + manager `unit-assignments`, site 2) | `how/t70-run-tenancy-people.sh` (ticket 68's plant between `source` and `pgdb`) | exit 0, comparator runs 1 and 2 PASS, 418 each | exit 0, same | exit 0 |
| m2-admin-reports (admin `reports/occupancy-vacancy`, site 3, unchanged) | `how/t70-run-with-backfill.sh` = ticket 78's `retake-with-backfill.sh --plant` | exit 0, both passes PASS, 224 | exit 0, same | exit 0 |
| m2-reports-manager (manager `reports/occupancy-vacancy`, site 3, unchanged) | the same | exit 0, both passes PASS, 162 | exit 0, same | exit 0 |

Reports: `<lane>/run{1,2}/comparator-report-run*.json` (core-manager: `run{1,2}/compare{1,2}/comparator-report.json`).

**The plant is in the compared payloads, not only in the databases**: section 3 measured the two
paged sites' handlers on the same lane state as core-admin's builds - the planted Unit at index 0 of
unit-assignments' default page and of the owner's page 1 on both engines. As ticket 69 established,
the two MANAGER routes can never surface it (their scope is `buildingId IN (...)`).

**What did not pass first, recorded rather than dropped:**
- `core-manager/control-gate-refuses-plant/`: ticket 78's fixture-state gate, added to
  `retake-core-manager.sh` after ticket 69 ran, refuses the planted copy - exactly ONE ragged site,
  `Unit.buildingId (1 of 49 lack it)`, the plant itself (its `buildingId` is removed on purpose). The
  wrapper now sets `M2_CM_FIXTURE_GATE=report` and each run commits its `04b-fixture-gate.json`, which
  names that one site and no other.
- `admin-reports/without-backfill/`: ticket 69's plain p66 wrapper (plant, NO backfill) - comparator
  FAIL exit 1 twice, 20 undeclared, all on `GET /api/v1/admin/reports/occupancy` - the SAME 20 keys as
  ticket 69's own run 1 (F11), compared key by key; occupancy-vacancy agreed 200/200 with 0 differences
  in every request. Ticket 78 released F11 by backfilling after the plant, which is why the PASS runs
  above use its driver. Two first attempts (`attempt0-pg-unreachable`) never reached a comparison: the
  raw-DDL step could not reach PostgreSQL while five builds ran at once.

## 6. Cleanup

`cleanup/teardown.txt`: every `t70_*` database dropped, `C:/dev/t70-dbs` deleted, no listener left on
27700-27800 or 4960-5000. Harness logs and pid files are not committed.

## 7. Typecheck and suite

`tsc --noEmit -p apps/api` exit 0 (`tsc-noEmit-apps-api.txt`); the harness booted and served in all ten
lane builds above (each lane's `serve` step, both arms). Full vitest run: 3,608 tests, 3,399 passed,
204 skipped, **5 failed - all in `src/architecture/{architecture,unmapped-files}.test.ts`, all naming
`src/utils/exact-sum.ts`** (landed on main by ticket 92 without a `code-area-map.ts` entry). Not this
change's files and not touched here; reported, not fixed in this PR.

## 8. Coverage

`coverage-across-refs.txt`: `node scripts/coverage-across-refs.mjs` in a fresh single-branch clone at 038e1acf, exit 0 - **COVERED 452, held 0**.
