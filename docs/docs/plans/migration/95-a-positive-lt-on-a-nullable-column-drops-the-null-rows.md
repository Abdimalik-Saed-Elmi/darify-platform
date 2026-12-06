# 95 — A positive `lt`/`lte` on a nullable column drops the null rows MongoDB returns

**Carried out of ticket 93** (its question 1 for the owner, probe shapes `plainLt`, `plainLte`, `dateLt`,
`noneLt`). `{ f: { lt: x } }` on an OPTIONAL field: MongoDB returns the row whose field is an **explicit
null**; PostgreSQL does not (SQL's `NULL < x` is NULL).

**Owner decision (6 Dec, docs/owner/RUN.md section 4, "Taken on the recommendation"):** `lt`/`lte` on a
nullable column - PostgreSQL REPRODUCES MongoDB: an explicit null matches. Any site where the inherited
answer looks like a latent product defect is LISTED for the owner here, NOT changed.

**Mechanism** (measured in ticket 93, confirmed by its review): Prisma's MongoDB connector sends
`$match: { $expr: { $and: [{ $lt: ["$f", v] }, { $ne: ["$f", "$$REMOVE"] }] } }`. Inside `$expr` BSON
order puts null below every value, so null passes `lt`/`lte` and fails `gt`/`gte`; the `$ne` arm
excludes an ABSENT field.

**Blocked by:** nothing. **Related:** ticket 93 (the negation fix whose leaf-level truth this extends),
ticket 78 (the backfill that made unset fields explicit nulls), ticket 70 (two review follow-ups ride
this PR, below).

## Acceptance criteria

- [x] MongoDB measured for lt, lte, gt, gte on String, Float, Int and DateTime columns, alone, in closed
      ranges, beside `not`/`in`/`contains`/`not: null`, under OR/AND/NOT/NOT NOT, inside some/none/every/
      is/isNot/NOT{some}/NOT{none}/NOT{every}, with `undefined` operands
- [x] Seam fix, test-first (red on origin/main, green after); tsc 0
- [x] ticket 93's carried `noneLt` and `NOT{every}` closed or kept with the reason
- [x] Census of every lt/lte/gt/gte site; the 25 unresolved resolved; every optional site whose answer
      changes listed, with the owner question where the inherited answer looks like a defect
- [x] Lanes re-run where a changed site meets nulls on the fixture; coverage quoted
- [x] Ticket-70 review follow-ups (a) and (b)

## Measured outcome (6 December 2026, branch `fix/95-lt-on-nullable`)

Evidence: `docs/docs/findings/M2-lt-on-nullable-1206/`.

### MongoDB measured (`probe-not-on-nullable.ts`, extended: 114 shapes, 51 of them new)

Scratch mongod 27951 (`t95_probe`, replica set `t95rs`) and PostgreSQL `t95_scratch` (0001 + raw DDL);
MongoDB's rows deleted at the end, PostgreSQL's rolled back (0 left). Same planted rows as ticket 93
(set, explicit null, and on MongoDB absent).

| on an explicit null | MongoDB | PostgreSQL before |
|---|---|---|
| `lt` / `lte` (String, Float, Int, DateTime), open-ended or with an `undefined` lower bound | **matches** | drops |
| `gt` / `gte`, any type | no match | no match |
| closed range `gte`+`lt`, `gt`+`lte`, `not: null` + `lt` | no match | no match |
| `lt` beside `in`/`contains` | no match (the other operator fails) | no match |
| `lt` beside `not` | matches (ticket 93 already rewrote it) | matches (seam) |
| `not: { lt }`, `NOT { lt }` | no match | no match |
| `NOT NOT { lt }` | matches | matches (seam) |
| `some { lt }`, `none { lt }`, `is { lt }`, `NOT { some/none { lt } }` | null child counts as matching | not |
| `every { lt }`, `isNot { lt }`, `NOT { is { lte } }` | as ticket 93's negation contexts | same (seam) |
| absent field, any order operator | no match (the `$ne: "$$REMOVE"` arm) | - |

`probe-lt-on-nullable.before.json` (seam at origin/main): **21 DIFFERENT**, every one a positive lt/lte
whose null row MongoDB returned and PostgreSQL dropped (`plainLt`, `plainLte`, `dateLt`, `noneLt` and 17
`t95*` shapes); every gt/gte shape SAME. `probe-lt-on-nullable.after.json`: **0 DIFFERENT**, exit 0.

### The fix (`postgres-translated-fields.ts`, `nullLeaf`)

Ticket 93's `nullTruth` already said MongoDB's null SATISFIES `lt`/`lte` (`NULL_MATCHES_ORDER`); the leaf
was only rewritten when it was a negation or sat under one. Now a leaf whose null truth is TRUE because
it carries an `lt`/`lte` with a real operand also gains `{ OR: [{ f: F }, { f: null }] }`, wherever it
is. It composes: `{ gte, lt }` has truth FALSE (gte fails) and is untouched; `{ not: null, lt }` is FALSE;
`{ lt: undefined }` is no filter (ticket 93's review rule) and `{ gte: undefined, lte: x }` is open-ended,
as Prisma sends it to MongoDB. Required columns, Json, lists, cursors and `having` are untouched as before.

**Red/green** (the two translator files): `vitest-red-at-origin-main.json` 55 of 57, the two new ticket-95
cases failing (positive lt/lte on String/DateTime/Float incl. under OR/some/is and an undefined lower
bound; and lt under none). `vitest-green-after-fix.json` **57 of 57**. `tsc --noEmit -p apps/api` exit 0.

### Ticket 93's carried shapes

- **`noneLt` - CLOSED.** It was the same question: `none` is an EXISTS over a leaf whose null child
  matches `lt` on MongoDB. With the leaf rewritten, PostgreSQL answers `[cEmpty]` like MongoDB.
- **`NOT { every }` - STILL CARRIED** (`NOTeveryNot`, and the new `t95NOTeveryLt`). MongoDB's connector
  answers `NOT { every { c } }` as `every { NOT c }`: it returns the company with NO overrides (`cEmpty`)
  and, over `not: "x"`, drops the mixed one. The leaf-level null truth cannot reach that: the difference
  is in the quantifier, present with no null in play (`cEmpty` has no child at all). No source site writes
  `NOT` around `every` (the census finds 0 `every` sites).

### Census (`sweep-not-on-nullable.mjs` -> `orderOperators`, two runs byte-identical)

**306 order-operator sites** in non-test `src/` (`lt` 52, `lte` 99, `gt` 45, `gte` 110; 290 as a key, 16
as an assignment `where.f.lte = x`, a form ticket 93's sweep did not read). The 25 sites ticket 93 left
unresolved, and 3 more the assignment form found, are resolved by hand in the sweep's `HAND` table, each
with its reading.

**lt/lte, 151 sites:** 134 required, 9 closed-range helpers (`QueryExecutor`'s `DateRange`,
`billingMonthBounds`: `gte` is always beside `lt`), 2 type annotations, 1 not a filter (a unit alias
`lt: "litre"`), 1 no-such-model (`prisma.ticketPayment`), **0 unresolved**, and 4 on optional columns:

| site | column | class | answer moves? |
|---|---|---|---|
| `services/jobs/lease-auto-expire.job.ts:41` | `Lease.endDate lt` | guarded by `not: null` | no |
| `services/jobs/lease-expiry.job.ts:64` | `Lease.endDate lte` | guarded by `not: null` | no |
| `controller/utility/UtilityPortalController.ts:191` | `UtilityBill.billingPeriodStart lte` | closed range (`gte` beside it) | no |
| **`controller/admin/lease/LeaseController.ts:128`** | **`Lease.endDate lte endTo`** | **lower bound is a conditional spread** | **yes, when `endTo` is given without `endFrom`** |

**gt/gte, 155 sites:** none can move (null fails gt/gte on both engines). 12 sit on optional columns, 4
remain unresolved (`[to]`/`[field]` computed keys and two on a model neither schema has); they are
recorded, not resolved, because no answer depends on them.

**The one site whose answer changes:** `listLeases`, served at `GET /api/v1/admin/leases` and the
manager's `GET /api/v1/manager/leases` (the same router). With `?endTo=D` and no `endFrom`, MongoDB
already returned the OPEN-ENDED leases (null `endDate`) among "leases ending on or before D"; PostgreSQL
now does too. **Not a money total** (a list and its count). On the fixture: `Lease.endDate` is null on
**0 of 33** rows, 0 absent (`fixture-lease-enddate.json`, `countDocuments` only, read-only), and no lane's
comparator requests `endTo`. So no fixture route answer moves and no lane is re-run for the seam change.

### Question for the owner (listed, not changed)

1. **`GET /leases?endTo=D` lists the leases with NO end date as "ending by D".** That is MongoDB's
   answer, now reproduced. An open-ended lease does not end by any date, so it reads as a latent product
   defect: the lease jobs beside it guard the same column with `not: null` for exactly this reason.
   Should the filter exclude open-ended leases on both engines (a product change, one line)?

No other site was found whose inherited answer looks like a defect.

## Ticket-70 review follow-ups (same PR, separate commits)

**(a) `missingRelationPagePlan` refuses a non-finite `take` or `skip`** with a RangeError naming the
argument, before anything is fetched. Before, `take: NaN` planned NaN slices whose `> 0` test is false,
so both blocks were skipped and the page came back empty with no error. Red 29 of 36 at origin/main (the
7 refusal cases), green 36 of 36 (`vitest-*-nonfinite-take*.json`).

**(b) A unique tie-break on the two bounded PostgreSQL reads.** `building.name asc, unitNumber asc` is
not total: building-less Units can share a unitNumber, Units in two same-named buildings can, and two
Ownerships of one Unit always tie. With LIMIT/OFFSET in PostgreSQL a top-N heapsort may split a tie
differently per page. The PostgreSQL arm's orderBy at `UnitAssignmentController.listUnitAssignments`
(unit-centric) and `OwnerProfileController.listOwnerUnits` now ends with `{ id: "asc" }` (the 5 Dec
ruling: determinism wins where MongoDB's own order cannot be reproduced). The MongoDB arm's orderBy is
unchanged, pinned by `missing-relation-pages.mongo-arm.test.ts` (green before and after). Red 18 of 22
at origin/main (ties paged in insertion order, and the orderBy shape), green 68 of 68 with the library
tests (`vitest-*-tiebreak*.json`). `sweep-missing-relation-sorts.mjs` PASS on this tree.

## Lanes

The seam change moves no fixture answer (above), so no lane is re-run for it. The tie-break changes two
bounded PostgreSQL reads, and each is carried by different lanes:

- `OwnerProfileController.listOwnerUnits` (`GET /admin|manager/owners/:ownerId/units`): m2-core-admin
  (admin) and m2-core-manager (manager).
- `UnitAssignmentController.listUnitAssignments` (`GET /admin|manager/unit-assignments`, unit-centric):
  m2-tenancy-people only. (The first version of this paragraph said core-admin and core-manager carry
  both reads; they carry only the first. The review caught it, and tenancy-people was then run.)

Each of the three lanes was built from nothing twice, from this branch, on this ticket's own resources
(mongod 27961-27964 and 27971-27972, harness 4961-4968 and 4971-4974, PostgreSQL `t95_*`), each with its
ticket-69/70 plant (wrappers in `how/`, copied from ticket 70's with only the paths changed;
tenancy-people uses ticket 68's plant between `source` and `pgdb`, as ticket 70 ran it). Verdicts were
read from each report's own `verdict` and `judgement` fields and the drivers' exit codes.

| Lane (read it carries) | Run 1 | Run 2 | Stability (`compare-two-reports.mjs`) |
|---|---|---|---|
| m2-core-admin (owners/:ownerId/units; `run-post-backfill-wave.sh retake-core-admin.sh`) | exit 0, PASS, 0 undeclared, 0 stale, 511 comparisons | exit 0, PASS, same | exit 0, every URL and status identical |
| m2-core-manager (owners/:ownerId/units; `how/t95-run-core-manager.sh`) | exit 0, compare1 + compare2 PASS, 401 each, 0 undeclared, 0 stale | exit 0, same | exit 0 |
| m2-tenancy-people (unit-assignments; `how/t95-run-tenancy-people.sh`) | exit 0, comparator runs 1 and 2 PASS, 418 each (18 unit-assignments requests), 0 undeclared, 0 stale, 0 changed | exit 0, same | exit 0, 546 declared differences identical by key and content sha |

No declared tie class moved: 0 undeclared, 0 stale and 0 changed in all ten comparator reports, so
nothing was re-declared. Reports: `core-admin/run{1,2}/comparator-report-run1.json`,
`core-manager/run{1,2}/compare{1,2}/comparator-report.json`,
`tenancy-people/run{1,2}/comparator-report-run{1,2}.json`.

## Coverage

`coverage-across-refs-880dcbae.txt` (first round) and `coverage-across-refs-7fcbb4d9.txt` (after the
tenancy-people runs): `node scripts/coverage-across-refs.mjs` in a fresh single-branch clone, exit 0
both times - **COVERED 452, held 0**.

## Cleanup

`cleanup-teardown.txt`: every scratch mongod stopped, every `t95_*` database dropped, the dbpaths
removed, no listener left on this ticket's ports. The shared fixture `sukaan_b23_test` was only read
(`countDocuments`). Harness logs and pid files are not committed.
