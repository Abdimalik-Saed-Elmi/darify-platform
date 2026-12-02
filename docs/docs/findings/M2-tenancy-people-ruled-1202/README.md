# M2 lane `m2-tenancy-people`, the five ruled routes (ticket 61) — 2 December 2026

**Verdict: PASS, twice, stable, on all 24 of ticket 46's read routes.** The retake script exited 0
(`retake/retake-exit.txt`, `retake/retake-verdict.log`). Both comparator runs exited 0 and both reports say
`"verdict": "PASS"` (`retake/comparator-run{1,2}.log`, `retake/comparator-report-run{1,2}.json`). The two
runs are identical by key and content sha (`retake/11-stability.txt`). The comparator's reads wrote nothing
to either database (`retake/reads-wrote-nothing.txt`).

**The five routes are declared, not passed.** Under the owner's ruling #25(a) (issue #25), manager
`GET /users`, `/users/:userId`, `/tenants`, `/tenants/:tenantId` and `/tenants/:tenantId/leases` are now
mounted and compared. Their MongoDB-500-vs-PostgreSQL difference is declared in
`expected-differences-tenancy-people.json` (a copy of `apps/api/scripts/m2/`'s). It has 22 classes and 546
differences, each class bounded by `members` + `membersSha`, each reason naming issue #25, each marked
`needsReviewer: true`. **A fresh-context reviewer must sign the members before the PR lands.** The ruling
authorises the class; it does not sign the members.

## The numbers (`route-summary.txt`, from `retake/comparator-report-run1.json`)

| | count |
|---|---|
| routes compared | 24 of 24 (`coverage.unplanned = []`) |
| comparisons per run | 418 |
| differences, all declared | 546, every one on the five ruled routes |
| money-tagged differences | 0 (compared exactly, no epsilon) |
| stale normalisation rules | 0 |
| ticket 46's 19 routes | **identical**: no difference at all |

**Ticket 46's ten classes are gone, measured.** Ticket 55's ADR-018 shim (97dfc41a, 85028b41) hides
`legacyId` and the ADR-054 `companyId` from PostgreSQL results. Those fields no longer reach a response
body, so the ten `legacyId`/`companyId` declarations claimed nothing. That would fail the lane as stale
classes, so they were removed. On the tree that shipped, the lane's committed declarations no longer
matched its own run.

## The declared classes, route by route, against the probe

The probe is `docs/docs/findings/M2-tenancy-people-1201/mongo-500-evidence/probe-application-filters.txt`.
`probe-vs-measured.mjs` checks it request by request, with the result in `probe-vs-measured.txt`: exit 0 on
both runs. Its negative control flips one prediction and fails, exit 1.

| route | requests | declared (MongoDB 500) | PostgreSQL on the declared | probe prediction |
|---|---|---|---|---|
| `/manager/users` | 2 | 2 | 200 (7 rows hassan, 4 sahra) | both managers fail: held |
| `/manager/users/:userId` | 28 | 20 (10 per manager) | 9 × 200, 11 × 404 `User not found` | 10 of 14 users per manager: held, 28 of 28 pairs |
| `/manager/tenants` | 14 | 8 (4 forms × 2) | 200 | default form, both managers: held |
| `/manager/tenants/:tenantId` | 64 | 64 | 32 × 200, 32 × 403 `BUILDING_ACCESS_DENIED` | every id, both managers: held |
| `/manager/tenants/:tenantId/leases` | 64 | 64 | 32 × 200, 32 × 403 | every id, both managers: held |

Each route's classes split by top-level pointer (`/(http status)`, `/error`, `/data`, `/success`, `/code`).
Together they are one fact: a 500 body `{success:false,error}` against PostgreSQL's own answer.

Not declared, because both sides agree. On `/users/:userId`, the 4 users the probe says MongoDB answers
(admin `ahmed@gmail.com`, `global@gmail.com`, and each manager's two manager users) give 404 × 6, plus each
manager's own read at 200 × 2. On `/tenants`, `buildingId` outside the manager's scope gives 403 on both
sides, refused before the query. `leaseStatus=ended` and `no_lease` give 200 with 0 rows on both sides.
**That agreement is vacuous**: it is a fixture artefact and says nothing about the `$size` failure. The
admin forms of the same filters also answer 0 rows on both sides, because every Tenant holds an ACTIVE
lease. It does not show that the NOT forms escape the crash. They are neither declared nor excused: a
fixture holding an ended or lease-less tenant would surface them as an undeclared difference (red, never
green). This was corrected after review.

## The cause of every declared 500 (`cause-of-the-500s.txt`, `retake/serve/harness-mongo.log`)

A 500's wire body is generic, so the harness log is the artifact. `cause-of-the-500s.mjs` counts three
things independently and requires them to agree:

- the 500 lines: 316, all on the five ruled routes;
- the declared status members: 158 per run × 2 runs = 316;
- the Prisma error blocks: 316, all `PrismaClientKnownRequestError` carrying "The argument to $size must be
  an array", and no other error kind anywhere in the log.

Per route, the invocation sites agree with the 500 lines:

- `manager-scope.ts:269` (`denyIfManagerTenantDenied`): 256 = 128 + 128;
- `TenantController.ts:156`: 16;
- `CompanyUsers.Controller.ts:337`: 40;
- `CompanyUsers.Controller.ts:311`: 4.

A negative control replaces one `$size` message in a copy of the log, and the check exits 1. Errors are
counted, not paired line by line. The two sides are served concurrently, so an error block can print next
to a neighbouring request's line. A first, line-paired version of the script mis-attributed 164 of them,
and the script's header records that. `retake/serve/harness-postgres.log` is committed too; it holds no
error.

## The PostgreSQL side is sane (`postgres-200-sanity.txt`, `postgres-200/`)

`postgres-200/sanity-postgres-200.mjs` reruns from the committed bodies
(`postgres-200/bodies-five-routes-and-admin-counterparts.jsonl`, the five manager routes plus the admin
form of each). It checks every manager PostgreSQL 200 against the **same handler's admin answer on the same
PostgreSQL database**:

- single reads are deep-equal;
- every list row is deep-equal to the admin row with the same id.

Exit 0. The tenants split 22 / 10 between the two managers, 32 in all, each tenant visible to exactly one
manager. `/users/:userId` gives 200 for exactly the users that manager's `/users` lists (hassan 7, sahra 4,
counting himself). One tenant (`6afd593acb73743928a01f9b`) has leases in two buildings, and hassan's
`/leases` shows only the one in his building. `managerLeaseUnitWhere` (`LeaseController.ts:337`) narrows by
design, and the row shown is deep-equal to the admin's. The bodies come from a recording run on the same
fixture, frozen clock, and current rules. The official runs pin the same `membersSha`, so the declared
PostgreSQL values are content-identical.

## One order rule added, and four id rules derived (`rules-m2-tenancy-people.ts`)

A manager's own `GET /users/:userId` is the one ruled-route read where both sides answer 200 with an array.
Across two consecutive runs on one database, PostgreSQL returned hassan's two `staffAssignments` in
opposite orders. The `select` has no `orderBy` (`CompanyUsers.Controller.ts:134-150`). One `sort-array` by
resolved id was added, the treatment `rules-core-manager.ts` gives the same include. Then
`derive-resolve-id-rules.mjs` derived that route's 4 `resolve-id` rules from a run with the sort applied;
none was written by hand. The admin form carries the same unordered select. It has not flipped in any run
seen, and it was left as ticket 46 measured it.

## The plant (`plant/`), taken before the retake

`unit_type.name` was set to `'2+1 PLANTED'` in PostgreSQL (`plant-01-planted.txt`). The comparator
answered **FAIL, exit 1**, with exactly 9 undeclared differences, every one the planted `/name` on the four
unit-types routes (`plant-02-*`, `plant-03-pointers.txt`). After the revert, the table checksum equals the
clean one (`plant-04-reverted.txt`) and the comparator answered **PASS, exit 0** (`plant-05-*`). An
earlier attempt exited 2 because it was run without the lane's environment. That is cannot-answer, not a
verdict, and its output was discarded.

## Resources

The resources were mongod 27341 / replset `m2ten`, PostgreSQL `m2_tenancy_pg` (dropped and recreated by
the script), and harness 4741/4742. The merged lane's leftover dbpath `C:/dev/m2-ten-mongo` was set aside
by rename to `C:/dev/m2-ten-mongo.set-aside-merged-lane-1202`, not deleted. This ticket's own scratch
dbpath went to `C:/dev/m2-ten-mongo.scratch-ticket61-1202`. The harness logs (`retake/serve/*.log`) were
committed after review, as the cause evidence; the pid files were not.

## After review (fresh-context reviewer: SIGN + LAND WITH FIXES)

- `origin/main` was merged in (#35 and the held-routes gate). The merge touches no code path of this lane:
  - `fixture-lane.ts`'s new `backfill` is opt-in, and `tenancy-people-opaque-ids.json` declares none;
  - the new `mongo-filters.ts` entry is `AuditLog.companyId`, and AuditLog is not in this lane's model set;
  - `lane-mounts.ts` merged with no conflict, and CI on the merge ref proves it.
- The stale `legacyId`/`companyId` comments in `rules-m2-tenancy-people.ts` were corrected.
- The `/manager/tenants` class reason was reworded as above. A reason is text: `membersSha` is unchanged.
- The coverage line was re-quoted against the current gate, which includes `scripts/held-routes.json`.
  - On the branch @ b0bc58c3 (`coverage-after-merged-port-ticket-46-ruled-routes-b0bc58c3.txt`):
    owner-ruled 5 of 5, held 3 of 3, **COVERED 363**.
  - On origin/main f047ea96, with the same refs minus this branch
    (`coverage-before-merged-origin-main-f047ea96.txt`): owner-ruled 0 of 5, held 3 of 3, **COVERED 358**.
  - That is up exactly 5.
  - The first pair, 361 to 366 (`coverage-before-origin-main-4f4e4f9c.txt`,
    `coverage-after-port-ticket-46-ruled-routes-96c944d5.txt`), was taken before the held-routes gate
    existed and is superseded.
