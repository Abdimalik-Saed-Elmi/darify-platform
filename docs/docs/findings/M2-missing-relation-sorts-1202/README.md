# M2 ticket 68: where a missing to-one relation sorts (2 December 2026)

Ticket: `docs/docs/plans/migration/68-missing-relation-sorts.md`. Four sites sort Units by
`{ building: { name } }` over Unit's OPTIONAL building (ADR-028). Ticket 63's seam cannot reach the
LEFT JOIN NULL a missing relation becomes, so six COVERED routes were held in
`scripts/held-routes.json`. No lane fixture contained a building-less Unit, so the defect had never
been exercised - THE PLANT IS THE POINT.

Lane re-run: m2-tenancy-people (its 24 routes carry admin+manager `unit-assignments`), on THIS
ticket's own resources via the retake's new `M2_TEN_*` overrides: mongod 27371 / replica set m2ten /
dbpath under `C:/dev/t68-dbs` (deleted once each run's artifacts were committed), PostgreSQL
`t68_tenancy_pg` in the sukaan-pg container (dropped at the end, proof committed), harness 4875/4876.
The shared fixture `sukaan_b23_test` was only ever READ (the plant script cannot even name it).

| What | Artifact | Verdict (exit code) |
|---|---|---|
| THE PLANT: a cloned Unit, `buildingId` REMOVED, + its RentalProfile, in the lane src copy only | `run1/plant-building-less-unit.json`, `run2/`, `bringup/` | PASS, exit 0, asserted landed |
| MongoDB's missing-relation placement, BOTH directions, all three site shapes | `measure-missing-relation-sort.json` | PASS, exit 0 |
| `nulls` on the relation scalar ("where Prisma allows it") | the same file, arm P3 | REJECTED: PrismaClientValidationError, both directions |
| CONTROL at main's code (fix stashed), planted copy | `control/` | comparator FAIL exit 1: ALL 284 undeclared on GET /api/v1/admin/unit-assignments, both sides 200 |
| The first control, before the RentalProfile was part of the plant | `control-missing-rentalprofile/` | FAIL exit 1: the Mongo arm 500s (RentalProfileMissingError) the moment the planted Unit pages into view |
| The Mongo arm PINNED: the four sites' own handlers, before vs after the fix, same copy, frozen clock | `pin/cmp-before-after-mongo.txt` | all 6 captures byte-identical (cmp exit 0 each) |
| The sweep, fixed tree / unfixed tree, with BOTH N+1 plants | `sweep/sweep-fixed.json` / `sweep-unfixed-control.json` | PASS exit 0 / FAIL exit 1 naming all four sites |
| Run 1, FROM NOTHING, planted | `run1/` | retake exit 0: comparator PASS exit 0, twice, stable |
| Run 2, FROM NOTHING, planted | `run2/` | retake exit 0: comparator PASS exit 0, twice, stable |
| The lane databases dropped at the end | `cleanup/` | committed below |

## 1. The measurement (`measure-missing-relation-sort.json`, script `apps/api/scripts/m2/measure-missing-relation-sort.ts`)

On the lane copy (49 Units, one planted without `buildingId`):

| Arm | asc | desc |
|---|---|---|
| M1 MongoDB, the generated client, `unit.findMany orderBy { building: { name } }` | **MISSING-BUILDING x1, VALUE x48** | VALUE x48, **MISSING-BUILDING x1** |
| M2 MongoDB, the raw driver ($lookup + the same sort; 1 missing, 0 explicit-null buildingId) | MISSING x1, VALUE x48 | VALUE x48, MISSING x1 |
| M3 MongoDB, scratch db: `ownership.findMany orderBy { unit: { building: { name } } }` (OwnerProfileController's shape, a planted Ownership on the building-less Unit) | missing FIRST | missing LAST |
| M3 MongoDB, scratch db: `lease.findMany`, the same through-unit shape (bulk-invoice-generate's) | missing FIRST | missing LAST |
| P1 PostgreSQL, bare generated client (the pre-fix query) | VALUE x48, **MISSING x1** | **MISSING x1**, VALUE x48 |
| P2 PostgreSQL, the application's client, ticket-63 extension applied | same as P1 | same as P1 |

**MongoDB puts the missing relation FIRST ascending and LAST descending - in every one of the
three shapes the four sites use. PostgreSQL's LEFT JOIN default is the exact opposite on both
directions.** P2 = P1 proves the ticket-63 seam genuinely cannot reach it (the hold was real).
P3: Prisma 6.12 REJECTS `{ building: { name: { sort, nulls } } }` with PrismaClientValidationError
("Expected SortOrder, provided Object") on both directions - so the ticket's "explicit nulls on the
relation scalar where Prisma allows it" option is closed by measurement, and the fix is the
ticket's named fallback: a post-fetch stable sort matching the measurement. The page boundary is
in the measurement too: ascending at limit 5, the planted Unit is IN page 1 on MongoDB and absent
from it on PostgreSQL (`M1.asc.page1_limit5` vs `P1.asc.page1_limit5`).

## 2. The fix (`apps/api/src/lib/missing-relation-sort.ts` + the four sites)

`mongoMissingRelationOrder(rows, relationIsMissing, direction)` - pure and STABLE: the rows whose
relation is missing move as ONE BLOCK to where MongoDB puts them (`MONGO_MISSING_RELATION`,
asc first / desc last); every other row keeps its fetched order. Within the missing block both
engines agree already (the primary key ties at null/missing on both, so the secondary key decided
the fetched order), and among present rows only the null placement ever differed - so moving the
block is the whole repair. Exact-output tests: `src/lib/missing-relation-sort.test.ts` (7 cases).

- `UnitAssignmentController.listUnitAssignments` (:388 pre-fix) and
  `OwnerProfileController.listOwnerUnits` (:269 pre-fix) are PAGINATED: on the PostgreSQL arm the
  query drops `skip`/`take`, the repartition runs, and THEN the page is cut - so page MEMBERSHIP
  matches MongoDB, not just order. The MongoDB arm sends the exact query it always sent.
  **DOCUMENTED TRADEOFF (PR #52 review item 2):** this is parity-first and O(matching set) per
  page request on the PostgreSQL arm - the whole matching set is read so the page can be cut
  after the repartition. Both sites say so in a comment, and ticket 70
  (`docs/docs/plans/migration/70-bounded-missing-relation-pagination.md`) owns the bounded
  two-block successor (missing and present blocks paged separately, O(page) rows), due before
  Phase 2 writes or any cutover traffic.
- **The missing-relation predicate is the RELATION OBJECT** (`building === null` /
  `unit.building === null`) at every site, never the foreign key: a dangling buildingId yields
  the same LEFT JOIN NULL, and only the relation-object test mirrors what the database sorted
  (pinned in the lib's doc comment; PR #52 review item 4).
- `occupancy-vacancy.service.getOccupancyVacancyReport` (:73 pre-fix): unpaginated; repartition only.
- `bulk-invoice-generate.getBulkInvoicePreview` (:289): **no repartition, and the site's comment
  says why** - the response order is `selectedLeases`' own in-memory sort, which places ADR-028's
  building-less Units explicitly, identically on both arms; the database order reaches the output
  only through `leaseByUnit`'s first-wins tie, and leases OF ONE UNIT share every key of this
  orderBy, so that order is a tie on BOTH engines (ticket 58's class, not 68's). The measurement's
  M3 lease arm pins the engine behaviour all the same.
- Every repartition call is gated by `usePostgres` (lib/db-provider): on the MongoDB arm the code
  path is the one that shipped. PINNED by bytes, not by reading the diff: the four sites' own
  handlers called on the planted lane copy (frozen clock), before the fix and after it -
  all 6 captures byte-identical (`pin/`).
- `tsc --noEmit -p apps/api` exit 0. The harness BOOTS and serves (every serve step below).

## 3. The sweep (`apps/api/scripts/m2/sweep-missing-relation-sorts.mjs`)

The detector is ticket 63's committed sweep (`sweep-orderby-nullable.mjs --json --prove`, its
VIA-OPTIONAL N+1 plant required to hold: base 4, planted 5, negative 4). On top of its site list,
every VIA-OPTIONAL site must carry a treatment ITS OWN FILE substantiates. **HARDENED after the
PR #52 review (item 3)** - the first cut keyed HANDLED by file alone and grepped a window for the
call name, so a site with DB paging restored on both arms, or with the repartition direction
flipped, still swept PASS (the reviewer reproduced both). Now a HANDLED entry is matched by file
AND the site's own orderBy text; `repartition` requires the `mongoMissingRelationOrder` call's
direction LITERAL to EQUAL the orderBy direction it rides, and a `paged` site must carry the
`usePostgres ? {}` skip/take drop; `in-memory-sort-decides` still requires the site comment and
the file's explicit ADR-028 placement. A site missing, mismatched, flipped or unpaged is NAMED
and the sweep exits 1 - that is how the next such sort site (or a broken fix) reddens.

- FIXED tree: PASS exit 0, 4/4 sites substantiated (`sweep/sweep-fixed.json`).
- UNFIXED tree (the four sites at origin/main's blobs): FAIL exit 1, all four sites named
  (`sweep/sweep-unfixed-control.json`).
- This sweep's OWN N+1 plant, in memory: a virtual unhandled VIA-OPTIONAL site flips the verdict
  and is named; the negative (the same virtual site, handled and substantiated) does not move it.
- **The reviewer's two sabotages, committed as controls:** DB paging restored on both arms at
  UnitAssignmentController -> FAIL exit 1, `DB PAGING NOT DROPPED ON THE POSTGRESQL ARM`
  (`sweep/sabotage-paging-restored.json`); repartition direction flipped to "desc" -> FAIL
  exit 1, `REPARTITION DIRECTION FLIPPED` (`sweep/sabotage-direction-flipped.json`); each
  reverted and the clean PASS re-run committed (`sweep/after-sabotage-reverts-clean.json`).

## 4. The proof: two from-nothing re-runs WITH the plant

Each run: a mongod on a dbpath that did not exist, the 25 collections copied from the source,
THE PLANT (asserted: exactly one Unit without `buildingId`, exactly one RentalProfile on it),
PostgreSQL from empty + baseline + raw DDL, the money gate, the loader twice (row counts and
in-PostgreSQL sha256 checksums byte-identical across loads), both harness sides stating their
identity from their live connection (clock frozen on both), the comparator TWICE, the drift check,
stop. **Run 1: retake exit 0 - comparator PASS exit 0 twice, stable. Run 2 (a second from-nothing
copy): the same.** 418 comparisons each; every difference declared (the owner-ruled #25(a)
500s and the lane's standing declarations). The planted Unit rides PAGE 1 ASCENDING of
GET /admin/unit-assignments (default and unassignedOnly) on BOTH engines; what `page=2&limit=5`
proves is the ONE-ROW SHIFT - at main's code that request alone carried 45 of the control's 284
undeclared differences (every row on the page displaced by one), and with the fix it carries 0.
These are the exact requests the control run failed at main's code.

The manager-portal routes (`manager/unit-assignments`, and the manager side generally) scope Units
to the manager's buildings (`buildingId IN (...)`), which a building-less Unit never matches - so
the manager arm of the defect cannot be exercised by ANY fixture; it is repaired by the same site
code, re-run clean here with the plant present.

## 5. The holds

**Ticket 68's "six holds released in the same PR" criterion is PARTIALLY met: 2 released here,
4 to ticket 69** - accepted by the coordinator's PR #52 review ruling (3 Dec 2026), conditional
on the owed work having its own ticket in this PR. It does:
`docs/docs/plans/migration/69-planted-rerun-releases-the-last-four-holds.md` owns the planted
re-runs of m2-core-admin, m2-core-manager and the two reports lanes, and all four kept holds in
`scripts/held-routes.json` cite it.

Released (this PR, `scripts/held-routes.json`): `/api/v1/admin/unit-assignments` and
`/api/v1/manager/unit-assignments` - the lane above proves them with the plant.

Still held, ticket field moved to 69, note saying the CODE FIX LANDED here and only the lane
re-run is owed:
- `/api/v1/admin/owners/:ownerId/units`, `/api/v1/manager/owners/:ownerId/units` - carried by the
  m2-core-admin / m2-core-manager lanes. Their declaration sets pin member counts to the fixture's
  48 Units (e.g. `GET /api/v1/admin/units /data/[]/building/id`, 48 members) and their declared
  drift is exact-sized, so a planted 49th Unit invalidates those declarations wholesale: the
  re-run belongs to those lanes' own re-record cycle, not inside this PR.
- `/api/v1/admin/reports/occupancy-vacancy`, `/api/v1/manager/reports/occupancy-vacancy` - the
  reports lanes are parked and a sibling worker is unparking them concurrently; their re-run is
  theirs.

## 6. The gate (`gate/`, `node scripts/coverage-across-refs.mjs` from this worktree)

At 1f6cb146 (origin/main 17ee09a1 at the quote, `gate/refs-at-quote.txt`):

> `COVERED (identical + owner-ruled - held):      429  <- the coverage number` (held 9 of 9)

Control in the same cycle, with origin/main's held-routes.json swapped in (11 holds, this ticket's
two releases undone) and nothing else changed: **427** - so the two released holds are worth
exactly +2, on top of the 427 the gate reads with the sibling's reports-lane work (PR #51) in.
Both full outputs are committed (`gate/coverage-branch-1f6cb146.txt`,
`gate/coverage-control-main-holds.txt`).
