# Ticket 69: the holds, and the gate line with its ref

## The four ticket-69 holds, one line each

| Hold | What ticket 69 measured | Decision in this PR |
|---|---|---|
| `/api/v1/admin/owners/:ownerId/units` | The planted building-less Unit rides **index 0 of page 1 on BOTH engines**, 200/200, with the page cut after the repartition on the PostgreSQL arm; the lane re-ran from nothing TWICE, comparator PASS exit 0 each time, the declaration set re-recorded from the comparator's own `--record` run, the declared drift exactly as declared. | **RELEASED** |
| `/api/v1/manager/owners/:ownerId/units` | Compared in every one of its requests and the plant is **ABSENT on both engines** - `managerBuildingIdFilter` scopes Units to `buildingId IN (the manager's buildings)`, which no building-less Unit matches. The lane re-ran from nothing TWICE with the plant in its databases (Unit/Ownership/RentalProfile 49 each, same sha256 on the source copy and the compared side), comparator PASS exit 0 twice per build with the driver's own stability check. | **RELEASED** on PR #52's manager-scope ruling (the same discharge it accepted for `manager/unit-assignments`) |
| `/api/v1/manager/reports/occupancy-vacancy` | The same scope wall (`getOccupancyVacancyReport` applies `{ buildingId: { in: scope.buildingIds } }` for a scoped principal): the plant is absent from all 162 compared payloads on both engines (the run's own reports: docs/docs/findings/M2-ticket69-planted-reruns-1203/reports-manager/run1/comparator-report-run1.json and docs/docs/findings/M2-ticket69-planted-reruns-1203/reports-manager/run1/comparator-report-run2.json, with the census in docs/docs/findings/M2-ticket69-planted-reruns-1203/reports-manager/run1/PLANT-IN-COMPARED-BODIES.txt). The lane re-ran from nothing TWICE with the plant present, comparator PASS exit 0 twice per build, stability exit 0, and the comparator's reads moved 0 of 59 collections. | **RELEASED** on the same ruling |
| `/api/v1/admin/reports/occupancy-vacancy` | The route's OWN comparison is clean with the plant visible - 49 rows, the planted Unit at index 0 on both engines. But its lane FAILS: 20 undeclared differences on the neighbouring `GET /api/v1/admin/reports/occupancy`, a second defect the plant exposed (F11 in `BROKEN-81-CAUSES.md`: a `{ field: null }` filter does not match a MISSING field on MongoDB, so the Unit vanishes from the snapshot on the MongoDB arm). Only PASS reports count toward COVERED, and declaring a live defect as expected breakage is not an option. | **STAYS HELD**, re-cited to TICKET 77 / F11 (docs/docs/plans/migration/77-null-filter-misses-a-missing-field.md, written in this PR) with the measured cause and the fix direction |

## The gate — measured in a clone that holds nothing but main (5 December 2026)

PR #59's review found that the earlier rounds' "this branch set aside" was not: the gate walks
`refs/heads` AND `refs/remotes/origin`, and this branch is pushed, so its 248 reports stayed inside
every figure - including the one quoted as main's. Re-measured in a throwaway
`git clone --single-branch --branch main` (four refs, three of them main), `core.longpaths true` set
before the first run. All three runs exit **0**; outputs and the exact commands are in `gate/`.

| run | ref set | held file | IDENTICAL | held | **COVERED** | exit |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **main alone** (`8e8ec8ad`) | main's (8 holds) | 443 | 8 of 8 | **444** | 0 |
| 2 | main **+ this branch** (`d8a8081d`) | main's (8 holds) | 443 | 8 of 8 | **444** | 0 |
| 3 | main **+ this branch** | this branch's (5 holds) | 443 | 5 of 5 | **447** | 0 |

> `COVERED (identical + owner-ruled - held):      447  <- the coverage number`   (run 3; `main` at
> `8e8ec8ad`, this branch at `d8a8081d`, ref list in `gate/clone-refs.txt`)

**Main alone is 444. This branch takes it to 447, and all +3 are hold removals.** Run 2 minus run 1
is the control the earlier rounds asserted without running: adding this branch's four PASS reports
moves ANSWERING IDENTICALLY by **nothing** and COVERED by **nothing**, because every route they
compare was already status-clean in main's own reports. Run 3 minus run 2 is the +3, one per
released hold. **5 holds remain:** the suppliers trio (ticket 64), `/api/v1/utility/dashboard`
(issue #40 / ticket 59 follow-up), and `/api/v1/admin/reports/occupancy-vacancy` (ticket 77 / F11).

The two earlier rounds are kept in `gate/` under their own headings, with the flaw written at the
top of that README rather than edited out: round 1 (442 → 445, 7 holds, pre-merge) and round 2
(444 → 447, 5 holds, post-merge, 55-ref union). Round 2's run B answered 447 as well, which says the
other workers' refs add nothing beyond main for this metric today.

### The earlier rounds, kept for the record

#### What the earlier rounds measured (their ref sets included this branch via origin/)


`node scripts/coverage-across-refs.mjs`, run from this worktree, three runs - and **the “set
aside” did not work**: the gate reads `refs/remotes/origin` as well as `refs/heads`, this branch is
pushed, so `origin/fix/69-planted-reruns` and its 248 reports stayed in the union of every run below,
including the one labelled main. What survives is the comparison that needs only ONE ref set: runs A
and C share theirs and differ only in the held file, so the +3 is the hold removals and 447 with 5
holds is the end state. “Main alone” and “the PASS reports add nothing” are NOT shown here - they are
shown in the clone round above, which is why that round was taken.

| run | ref set | held file | IDENTICAL | held | **COVERED** | exit |
| --- | --- | --- | --- | --- | --- | --- |
| A | every ref, **this branch deleted** | origin/main after PR #58 (8 holds) | 443 | 8 of 8 | **444** | 0 |
| C | the same refs, this branch's held file only | this branch (5 holds) | 443 | 5 of 5 | **447** | 0 |
| B | those refs **plus this branch** (567bb9f1) | this branch (5 holds) | 443 | 5 of 5 | **447** | 0 |

> `COVERED (identical + owner-ruled - held):      447  <- the coverage number`   (run B, ref `fix/69-planted-reruns` at `567bb9f1` - the merge of `origin/main` `19a33b71` into this branch)

**+3, and every one of them is a hold removal.** Run B = run C, so the four PASS reports this branch
commits add nothing to ANSWERING IDENTICALLY - those routes were already status-clean in other refs.
Main after PR #58 (ticket 72) is **444**, not 442: that PR released the two `financial/invoices`
holds. This branch's three releases take it to **447** with **5 holds** left - the suppliers trio
(ticket 64), `/api/v1/utility/dashboard` (issue #40 / ticket 59 follow-up), and
`/api/v1/admin/reports/occupancy-vacancy` (ticket 77 / F11).

RE-MEASURED AFTER MERGING origin/main, because both inputs moved: the ref set (PR #55, #56, #57,
#58 landed) and the held file (main removed 2 holds, this branch 3). The pre-merge quote - 442 -> 445
with 7 holds - is kept below for the record, and the outputs of both rounds are committed in
`gate/`. Full outputs and the ref-aside technique: `gate/`.

### The pre-merge round, kept for the record

| run | ref set | held file | IDENTICAL | held | **COVERED** | exit |
| --- | --- | --- | --- | --- | --- | --- |
| A | every ref, **this branch deleted** | origin/main (10 holds) | 443 | 10 of 10 | **442** | 0 |
| C | the same refs, this branch's held file only | this branch (7 holds) | 443 | 7 of 7 | **445** | 0 |
| B | those refs **plus this branch** (0f507883) | this branch (7 holds) | 443 | 7 of 7 | **445** | 0 |

> `COVERED (identical + owner-ruled - held):      445  <- the coverage number`   (run B, ref `fix/69-planted-reruns` at `0f507883`, `origin/main` at `6d250afe`)

**+3, and every one of them is a hold removal.** Run B = run C, so the four PASS reports this branch
commits add nothing to ANSWERING IDENTICALLY - those routes were already status-clean in other refs.
And ANSWERING IDENTICALLY was already 443 without this branch, not the 442 the ticket was briefed
with. Full outputs and the ref-aside technique: `gate/`.
