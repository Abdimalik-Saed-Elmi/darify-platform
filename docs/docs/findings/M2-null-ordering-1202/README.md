# M2 ticket 63: where NULL sorts (2 December 2026)

Ticket: `docs/docs/plans/migration/63-null-ordering-on-sorts.md`. Lane re-run: m2-auth-audit (ticket 52),
with its own resources only: mongod 27401 / replica set m2aud / dbpath C:/dev/m2-aud-mongo (the merged
lane's leftover was set aside by RENAME to `C:/dev/m2-aud-mongo.set-aside-t63-202612021530`, and each of this
ticket's runs was set aside the same way), PostgreSQL `m2_authaudit_pg` dropped and created by the script,
harness 4801/4802.

| What | Artifact | Verdict (exit code) |
|---|---|---|
| MongoDB NULL placement, both directions, both arms | `measure-both-directions.json` | PASS, exit 0 |
| The sweep of nullable-key sort sites, with its N+1 plant, at 0bdd92f9 | `sweep/sweep-with-plant.json`, `sweep/sweep-listing.txt` | PASS, exit 0 |
| The sweep's required site, both ways | `sweep/required-site-both-ways.txt` | removed: FAIL exit 1; control: PASS exit 0 |
| Run 1, from nothing, at eae20b8a (the 119 classes deleted) | `run1/` | retake exit 1: comparator FAIL exit 1 (0 undeclared, 1 tie class moved) |
| The moved class's members, measured | `run1/order-members-within-ties.txt` | 4 of 4 tie-only, exit 0 |
| Re-record of the remaining classes | `record/` | record exit 2 (by design), declare exit 0: 2 classes, 6 differences |
| Run 2, from nothing, at b71246dd | `run2/` | retake exit 0: comparator PASS exit 0, twice, stable |
| The planted NULLS-LAST regression through the gate | `plant/plant.txt` | see the plant section below |

## 1. The measurement, both directions (`measure-both-directions.json`, script `apps/api/scripts/m2/measure-null-ordering-auth-audit.ts`)

On the lane copy (60 AuditLog rows; 43 have no `userName` and the other 17 share one name):

| Arm | asc | desc |
|---|---|---|
| M1 MongoDB, the generated client (the application's MongoDB arm) | NULL x43, VALUE x17 | VALUE x17, NULL x43 |
| M2 MongoDB, the raw driver (43 MISSING, 0 explicit null) | MISSING x43, VALUE x17 | VALUE x17, MISSING x43 |
| P1 PostgreSQL, the generated client with NO extension (the query before this ticket) | VALUE x17, NULL x43 | **NULL x43, VALUE x17** |
| P2 PostgreSQL, the application's client (the extension applied) | NULL x43, VALUE x17 | VALUE x17, NULL x43 |

M3 is a scratch collection on the lane mongod (`m2_aud_nullprobe`, dropped afterwards) holding one row
each of missing / null / "" / "a" / "b", sorted with a secondary key `k` ascending:
asc `missing, null, empty, a, b`; desc `b, a, empty, missing, null`. Missing and null TIE (the secondary
key orders them the same way on both directions), and both sort below every value, including the empty
string.

**The descending arm, measured rather than assumed: MongoDB puts NULL LAST on descending.** That is
the mirror image of ascending, because MongoDB treats null as the lowest value. PostgreSQL's default
is the reverse on both directions (NULLS LAST ascending, NULLS FIRST descending). So descending was
broken too: lane 52 never asked for `sortBy=userName&sortOrder=desc`, so its declaration covered
only the ascending half.

## 2. The fix at the translation seam (`apps/api/src/lib/postgres-translated-fields.ts`)

The orderBy walk that ticket 53's extension already runs on every PostgreSQL model operation now
writes `{ sort, nulls }` on every NULLABLE scalar key of the PostgreSQL model. A key is nullable when the
DMMF says `isRequired === false`, it is a scalar and it is not a list. The rule is `MONGO_NULLS = { asc: "first", desc: "last" }`.
- The walk reaches a top-level orderBy, an array of orderBys, a relation orderBy (on the related model's
  nullable scalars), a nested `include`/`select` orderBy, and a groupBy's scalar orderBy. A renamed key
  (`parentCompanyId` -> `companyId`) is renamed and gets the clause too.
- A `nulls` the caller wrote is kept. A bare `{ sort }` gets MongoDB's `nulls`. A required key is never
  touched: Prisma rejects `nulls` on one, and a required column cannot hold NULL.
- Prisma 6.12 supports this on PostgreSQL: the generated `AuditLogOrderByWithRelationInput` and
  `...WithAggregationInput` type every optional scalar as `SortOrderInput | SortOrder`.
- **The MongoDB arm is untouched.** `lib/prisma.ts` applies the extension only on its PostgreSQL arm.
  The existing test `lib/prisma on MongoDB: the export is the constructed client, unextended` pins that
  for SUKAAN_DB unset, `mongo` and anything else.
- **Shapes the seam cannot express**, carried here and not hidden:
  (a) a REQUIRED field reached through an OPTIONAL to-one relation. A missing relation is a LEFT JOIN
  NULL, and Prisma has no `nulls` for it. (b) An aggregate inside a groupBy orderBy (`_max: { f }`).
  The sweep lists the call sites: 4 of shape (a), 0 of shape (b).
- Tests: `postgres-translated-fields.test.ts`, describe `ticket 63: NULL placement on the PostgreSQL
  arm reproduces MongoDB's` (6 cases, exact outputs). `tsc --noEmit -p apps/api` exit 0.

## 3. The sweep (`apps/api/scripts/m2/sweep-orderby-nullable.mjs`, at 0bdd92f9)

It uses named searches over `apps/api/src`, reads each value to its balanced end, attributes keys through relations,
and resolves a computed key through the same file's `z.enum`. Dynamic sites and sites with no named model
are counted apart, never dropped.

- 1,027 files, **406 orderBy sites** (360 non-test). 908 nullable scalar fields, 86 optional to-one relations.
- **On the list: 11 sites (10 non-test)**:
  - NULLABLE (the seam writes NULLS FIRST/LAST): 7 (6 non-test). These are `AuditLogController.ts:122`
    (**lane 52's `{ [sortBy]: sortOrder }`, resolved through its z.enum to `userName`**),
    `person-directory.service.ts:95` (person.name), `UnitCompanyController.ts:198` (unit.buildingId),
    `waafi-invoice-payment.service.ts:868` and `:885` (completedAt), `utility-unit.service.ts:491` (dueDate),
    and one test (`unit-handover.mongo.test.ts:264`).
  - VIA-OPTIONAL (not expressible): 4, all `{ building: { name } }` over Unit's optional building
    (ADR-028). They are `OwnerProfileController.ts:269`, `UnitAssignmentController.ts:388`,
    `bulk-invoice-generate.service.ts:289` and `occupancy-vacancy.service.ts:73`. A Unit with no building sorts FIRST
    ascending on MongoDB and LAST on PostgreSQL. This residual is named here, and no lane has measured it.
  - AGGREGATE: 0.
- Dynamic: 11 (1 resolved = lane 52; 10 unresolved, 6 non-test). The seam covers an unresolved site
  whatever its key turns out to be, because it decides at run time from the DMMF.
- No model named: 51 sites (23 non-test). 28 of them carry a key that is nullable on SOME model. All 8
  non-test ones were read by hand. Ownership.startDate and Lease.startDate are REQUIRED on the model they
  sort, and `ticketPayment` (`SystemFeePaymentController.ts:179/1032`) is not a PostgreSQL model at all.
  The other 20 are the ticket's own test literals.
- **N+1 plant** (in memory, the tree never edited): NULLABLE +3 (single-line, multi-line, z.enum-resolved),
  VIA-OPTIONAL +1, AGGREGATE +1, and each negative (the same syntax on a required key) +0.
- **Required site, both ways**: with `userName` removed from the sortBy z.enum, the sweep says MISSING
  and exits 1. With the file as committed, it says FOUND and exits 0.

## 4. The deletion proof: the lane re-run

- The 119 `WHERE NULL SORTS DECIDES WHICH ROWS PAGE 1 SHOWS` classes (468 members) were **deleted** from
  `expected-differences-auth-audit.json` (eae20b8a), and the rule was deleted from `difference-reasons-auth-audit.json`.
- **Run 1** (from nothing, eae20b8a): **0 undeclared differences**, so page 1 of `sortBy=userName asc`
  now returns the same 20 records on both engines. The comparator still said FAIL (exit 1, the channels agree),
  because the one remaining `(order)` class MOVED: its recorded content held the OLD NULL-last order.
  `run1/order-members-within-ties.txt` measures its 4 members. On each, both sides carry the SAME ids
  as a set and the SAME sort-key value at every position. Only the order WITHIN tied groups differs,
  which is ticket 58's class. The class was re-recorded (`record/`). It records 2 classes and 6 differences, all ties, and nothing else.
  Its reason was rewritten as ticket-58 ties only, with the NULL half recorded as fixed.
- **Run 2** (from nothing, b71246dd): retake **exit 0**; comparator run 1 PASS exit 0, run 2 PASS exit 0,
  stable (159 comparisons each, the 6 differences identical by key and content sha). **159 of 159
  requests agree on status, 0 are 5xx** (status-clean). The 6 differences are all declared tie order, and every
  record is compared field for field against the same record (content-clean). Drift: neither database
  was changed by the reads. Money tables: PASS, 670 values, 0 different. Audit images: content identical.

## 5. The hold

`scripts/held-routes.json`: the `/api/v1/global/audit-logs` hold (ticket 63) is REMOVED in this change.
That follows the #39 protocol: the hold goes when the measured re-run is clean.

## 6. The plant (`plant/plant.txt`, driver `apps/api/scripts/m2/plant-null-ordering.sh`, exit 0)

The gate is `scripts/suite-shards.js --no-mongo` (declared; `verdict.json` says `noMongo: true` and names
every skipped mongo suite). An earlier undeclared run went red only because the 28 mongo suites had no
env: 3,520 tests ran and 0 failed.
- CLEAN at 382a67c5 (working blob = HEAD's a1c0d9f1): exit 0, `pass: true`.
- PLANTED (`MONGO_NULLS = { asc: "last", desc: "last" }`, blob 51067f37): exit 1, `pass: false`. The
  failures are exactly 4 tests, all in `ticket 63: NULL placement ...`, and nothing else.
- RESTORED: blob a1c0d9f1 again (`git hash-object` against `git rev-parse HEAD:<file>`).

## 7. The gate line (`gate/`)

`node scripts/coverage-across-refs.mjs` at **7dd9453d**, from the repository root. The branch run and the
control ran at the same time, and `gate/refs-at-quote.txt` and `gate/refs-after-quote.txt` are byte-identical,
so the refs did not move:
- **branch (4 holds): COVERED 393**, exit 0
- control, origin/main's `coverage-across-refs.mjs` with origin/main's `held-routes.json` (5 holds) and
  `owner-ruled-differences.json`: **COVERED 392**, exit 0. The difference is exactly the released route.

Two earlier quotes are NOT the verdict, and they are recorded so the number's history is honest.
(a) `coverage-7dd9453d-control-WRONG-no-owner-ruled-file.txt`: the control copy lacked the owner-ruled
file beside it, so it counted 0 of 0 ruled. (b) 378 (branch) came from before a `git fetch` that brought in
other workers' refs. A later paired attempt saw a ref from another session move mid-quote (393/392 then too).
