# Ticket 58: tied ORDER BY rows, measured, decided and proved (2 December 2026)

Base: `origin/main` 8f8a8b50. Branch `port/tied-order-determinism`. Every number below is read from a file in this directory.

## Verdicts (exit codes; each report's own verdict field agrees)

| what | file | verdict |
|---|---|---|
| sweep, clean ref 8f8a8b50, with N+1 plant | `sweep-at-8f8a8b50.json` | PASS, exit 0 |
| sweep, the fixed tree | `sweep-at-head-with-fix.json` | PASS, exit 0 |
| build A, comparator run 1 / run 2 | `buildA/compare1`, `buildA/compare2`, `buildA-retake-verdict.log` | PASS exit 0 / PASS exit 0, stable |
| build B (from nothing), run 1 / run 2 | `buildB/compare1`, `buildB/compare2`, `buildB-retake-verdict.log` | PASS exit 0 / PASS exit 0, stable |
| build C, FROM NOTHING AT COMMIT 972b0fc5 (clean tree, hash trail of the judged files), run 1 / run 2 | `buildC-at-head/REF.txt`, `buildC-at-head/run/`, `buildC-at-head/retake-verdict.log` | PASS exit 0 / PASS exit 0, stable; identical to A and B (`buildC-at-head/cross-build.txt`, exit 0) |
| A against B, report for report | `cross-build.txt` | exit 0 (A1/B1, A2/B2, A1/B2) |
| A and B data | `cross-build.txt` | sorted in-PostgreSQL measures byte-identical (`cmp` exit 0) |
| CONTROL: both builds without `tiesBy` (hash trail: `control-without-tiesBy/hash-trail.txt`) | `control-without-tiesBy/summary.txt` | 5 requests' `(order)` content differs between A and B |
| Mongo's buildingIds order | `buildingids-order/fixture-27017.json`, `lane-copy-buildA.json` | PASS, exit 0 |
| default building before / after the fix | `buildingids-order/{before,after}-{postgres,mongo}-buildA.json` | PG FAIL (55/5) then PASS (60/0); Mongo PASS both |
| auth-audit lane (52) from nothing, `/auth/profile` buildingIds ORDER reported | `auth-audit/README.md` | RETAKE PASS exit 0; runs 1 and 2 PASS exit 0; 0 buildingIds differences |

## 1. The sweep, before any fix (`scripts/m2/sweep-tied-order.mjs --at 8f8a8b50 --prove`)

| shape | sites | files |
|---|---|---|
| A: `orderBy` keys hold no unique key of the model | 272 | 126 |
| B: JS `.sort` comparator that reads no `id` (stable sort keeps the read's order for ties) | 120 | 73 |
| C1: `findFirst` with no top-level orderBy (603 filter on a unique key, 79 may match many) | 682 | 189 |
| C2: `x[0]` of an unordered `findMany` in the same file | 8 | 4 |
| C3: `buildingIds[0]`, api and web (5 not guarded by `length === 1`) | 10 | 6 |
| D1: top-level `findMany` with no orderBy | 533 | 154 |
| D2: list relation under select/include with no orderBy | 65 | 29 |
| dynamic (key not readable from text), counted apart | 22 | 11 |

On the list, as the verdict requires: the three moved routes (OwnerController.ts:199, OwnerFinanceController.ts:226, PropertyOwnerController.ts:283, all `startDate desc`). Also the four amendment sites: getSupplierProfile's sorts (supplier-bill.service.ts:569/603/640) and its unordered payment read (:573), staffAssignmentListSelect (CompanyUsers.Controller.ts:158), resolveStaffBuildingIdsForUser (staff-assignment.ts:7), and the web's `buildingIds[0]` (AuthOptions.ts:369). Plant: each shape rose by exactly its plants (D2 twice, once per path) and each negative (the same syntax with a total order) by nothing. The sweep also failed once, honestly, before D2 learned the `return {...}` path: it reported staffAssignmentListSelect MISSING and exited 1. That run is the verdict's other direction.

On the fixed tree, staff-assignment.ts is OFF the D1 list (533 to 532). It is marked `fixedBy: 58`, so the verdict requires it to be absent here and present at the ref.

## 2. The phenomenon, reproduced on these two builds

`raw-tie-order-between-builds.txt`: 7 owners have ownerships tied on `start_date`. In both builds they have the same members and the same dates, yet 3 of the 7 come back in a different tie order. `control-without-tiesBy/`: with the comparator's old rules on the same two builds, abdirahman.owner's lists on the three moved routes, reached through two managers, give 5 `(order)` differences whose content differs between A and B. That is exactly M2-core-manager-merged-1202's failure.

## 3. The decision, per site class

- **A, orderBy ties (the three moved classes): (a).** New `tiesBy` on `sort-array` (normalisation.ts `tiedOrder`). Product untouched. The three classes are DELETED.
- **A, other tie-admitting orderBy in this lane: (a) where the fixture ties, nothing where it does not.** Ten rules were given `tiesBy`. Six were stale (no tie in the fixture), and on one the key is not in the body (assignment `invoices`: `createdAt` not selected, so the guard reported 30 `(ties)` differences). All seven were reverted (`buildA-measure/`).
- **B, getSupplierProfile bills / payments: (a)** by `tiesBy: ["billDate"]` / `["paidAt"]`. The key is in each element, and the fixture ties: 9 bulk bills on one billDate, 9 payments on one paidAt (`supplier-profile-ties-fixture.txt`). Lane 51's rules, so ticket 60.
- **B, getSupplierProfile statement: (b).** (a) CANNOT work there. `balance` is a running total, and supplier `...e1c` has 3 uncancelled payments on one paidAt with 3 different amounts, so the per-line balances (money) depend on tie order. It needs a tiebreak in the JS sort, and lane 51's comparator must prove Mongo agrees. Ticket 60.
- **C3, resolveStaffBuildingIdsForUser: (b).** The product itself was nondeterministic on PostgreSQL. `orderBy: [{ createdAt: "asc" }, { id: "asc" }]`, which reproduces Mongo's measured order (below).
- **C1 / C2: (b) where a lane shows it moving, otherwise nothing.** A one-row read cannot be set-compared. 603 of 682 filter on a unique key and cannot tie.
- **D1 / D2, staffAssignmentListSelect included: (a), already available.** `sort-array` without `reportOrder` is set semantics by resolved identity (M1c's rule). The three routes it feeds (admin /users, /users/:userId, manager-users) need that rule in lane m2-tenancy-people. Ticket 60.

## 4. Mongo's order for buildingIds, measured

Fixture (27017): the only user with two or more live assignments (hassan.manager) is read through `StaffAssignment_userId_idx`, so the order is RecordId (insertion) order. It was the same 12 of 12 reads: Hodan Towers (`...e2e`) then Waberi Heights (`...e30`). The lane copy (collection scan) gives the same, 12 of 12. On the fixture that order equals createdAt ascending (.791 < .798, no tie), `_id` ascending and buildingId ascending. On PostgreSQL, created_at ascending reproduces it. building_id ascending does NOT, because the derived ids sort Waberi first. So the fix is createdAt, with `id` breaking an exact createdAt tie. The acceptance test is the web consumer's rule (`buildingIds.filter(Boolean)[0]`) applied to the real function, 60 reads per side on build A (`probe-staff-default-building.ts`). Before the fix, PostgreSQL gave Hodan 55 times and Waberi 5 times; Mongo gave Hodan 60 times. After the fix, both sides gave Hodan 60 of 60.

## 5. Declarations

`expected-differences-core-manager.json`: 12 classes deleted, all named stale by the comparator (`buildA-measure/compare1`):
- the 3 tie classes (set semantics);
- 5 `location` and 4 `units-of-measure` classes: both routes answer alike on main now.

The two uom id rules were DERIVED (`buildA-measure/derived-rules.txt`, model set filtered to models carrying legacyId: `derived-rules.env`). One class remains: `manager/units /data/(order)` (ORDER BY an id column, not a tie).

## Resources

mongod 27431/27432 (replsets m2tie58a/b), dbpaths set aside as `C:/dev/m2-tie58{a,b}-mongo.set-aside-ticket58-1202`, PostgreSQL `m2_tie58a_pg`/`m2_tie58b_pg`, harness 4931-4934. Auth-audit: 27433, `m2_tie58aud_pg`, 4935/4936. The drivers take these through new env overrides; unset, they use exactly the resources they always did.

## Not covered, recorded (from the review of PR #43)

- **`groupBy` is a shape this sweep does NOT cover.** apps/api/src has 33 `.groupBy(` call sites (grep at 874bbdcd, tests excluded). A Prisma `groupBy` without `orderBy` returns its groups in no specified order, and some push them straight into a response, e.g. occupancy.service.ts:150. They are not in A-D: A only sees an `orderBy`, D1 only `findMany`. That shape is a ticket-60 amendment on main, written by the coordinator.
- **`ownerships[0]` pre-fill consumer:** apps/web/app/dashboard/building_manager/owners/[id]/edit/page.tsx:175 reads `owner.ownerships?.[0]?.unit?.buildingId` as the edit dialog's default building. Those ownerships are the `startDate desc` list whose tied rows ticket 58 now compares as a SET. So position 0 within a tie is still product-nondeterministic on PostgreSQL: the same class as `buildingIds[0]`, with the impact limited to a dialog pre-fill. Recorded, not fixed.
- **The exact-createdAt tie in resolveStaffBuildingIdsForUser:** `id asc` makes the order total but cannot reproduce MongoDB when two rows share a millisecond (ObjectId order vs derived-id order). The fixture has none. Whether production does is owner issue #44.
- **The sweep's seen-for-real FAIL:** the run that reported staffAssignmentListSelect MISSING (exit 1) printed to the terminal only, and its output was not saved, so it is GONE. What survives is that the `fixedBy` arm is checked in both directions by committed reports (`sweep-at-8f8a8b50.json`: found; `sweep-at-head-with-fix.json`: absent).
