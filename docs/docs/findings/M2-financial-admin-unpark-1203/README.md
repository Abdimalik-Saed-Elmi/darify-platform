# The financial-admin unpark (3 December 2026) — ticket 71, BROKEN-81-CAUSES F3

The lane was a wall at the load-order gate: `Company.currentMembershipId <-> CompanyMembership`
is a genuine cycle of optional relations (F3), so no linear load order exists and PR #48's boot
exited 1. This run builds the recorded need — **a declared deferred edge, written in a second
pass and admitted by name in the gate** — and then runs the lane from nothing.

Branch `rerun/financial-admin-unpark`, cut from origin/main `77f86f54`.

**Own resources** (run-fa-unpark.sh): lane mongod on 27391 (hrm boot on 27392), replset `fap66`
(`fap66h`), harness ports 4871/4872 (4873/4874), dbpaths under `C:/dev/fa-dbs` (removed after
every run, the runner logs it), PostgreSQL databases `fa_unpark_*` in sukaan-pg (dropped at the
end, proof committed). Fixture source `sukaan_b23_test` on 27017, read only.

## The mechanism

- `model-set-financial-admin.json` declares `deferredEdges["Company.currentMembershipId"]`
  (target CompanyMembership, with the why).
- `prove-load-order.mjs` (shared gate) admits a forward edge ONLY when declared deferred by that
  exact name. An undeclared cycle still exits 1. A declaration matching no forward edge is stale
  and exits 2. Only an OPTIONAL edge may defer. A set with no `deferredEdges` key takes exactly
  the old path.
- `migrate-financial-admin.mjs` (lane-owned loader): pass 1 writes the declared column NULL and
  remembers the source value; pass 2, after every model has loaded, writes the resolved id —
  pinning every `@updatedAt` field to the value pass 1 landed — and verifies the read-back from
  the database. A deferred value that resolves to nothing is exit 1, never a silent null. The
  report carries `deferredEdges` (rowsHoldingValue / written / verified) and the row never
  appears under `nulledForeignKeys`.

## The three plants (gate-plants/, plant-c-dangling/)

| plant | claim exercised | exit |
|---|---|---|
| (a) declared | the financial-admin set passes the gate, the one edge admitted by name | **0** |
| (b) `--plant-undeclare=Company.currentMembershipId` | an undeclared cycle still reddens | **1** |
| (c) `--plant-dangling-deferred=Company.currentMembershipId` | a deferred value naming no row is a loud stop at pass 2 | **1** |

Each plant's exact command and exit code sit next to its output.

## Boots

- **boot-a-updatedat-caught/** — the first boot FAILED its own byte-identical gate
  (BOOT-EXIT-CODE 1): pass 2's update let the client auto-bump `@updatedAt`, so load 2 could not
  reproduce load 1 (company's checksum moved and nothing else). The fix pins `isUpdatedAt`
  fields in the pass-2 update; the FAIL evidence is kept because the idempotency gate catching
  the new pass is the point of having it.
- **boot/** — BOOT-EXIT-CODE **0**: 52 tables, loads 1 and 2 byte-identical on every row count
  and in-PostgreSQL checksum, legacy_id coverage full, the gate admitting exactly one deferred
  edge, route table 65 registrations / 30 GET on both sides. (Ran on the working tree carrying
  only the pin on top of `e2340c51`; committed unchanged as `946f290d` — loader blob `22b778b9`.)
- **hrm-branches-boot/** — the backward-compatibility measurement: a lane with NO `deferredEdges`
  key boots through the amended gate unchanged, BOOT-EXIT-CODE **0** (73 registrations / 30 GET).

## Runs

| run | steps | verdict |
|---|---|---|
| pass-a | full | RETAKE-EXIT-CODE **1**: 632 undeclared (19 id-spelling groups, all derived into resolve-id rules), 41 classesStale (retired on the report's naming), 1 class moved (the ticket-57 enum-order class, re-pinned to the comparator's own foundSha, needsReviewer) |
| pass-b | full | RETAKE-EXIT-CODE **1**: 8 undeclared + 40 moved, ALL on `GET /api/v1/admin/financial/invoices` — see F4 below |
| pass-c | full | comparator PASS ×2 (345 comparisons, 719 differences identical by key and content sha), drift clean; RETAKE-EXIT-CODE **1** only at moneytables: 1 of 10,659 values undeclared — the known Account.balance one-ulp BSON artifact, then declared (`applicationReadsOnMongo` 20757.4 = the PostgreSQL value) |
| pass-d | full | RETAKE-EXIT-CODE **0**: comparator PASS ×2, stable, drift clean, money tables PASS (50 models, 10,659 values, 1 different, 0 undeclared) |
| pass-e | full | RETAKE-EXIT-CODE **0**: same shape as pass-d |

**Cross-build stability:** `compare-two-reports.mjs` across builds exits 0 twice —
pass-c vs pass-d and pass-d vs pass-e each hold 345 comparisons and 719 differences identical
by key and content sha (`runs/compare-pass-c-vs-pass-d.txt`, `runs/compare-pass-d-vs-pass-e.txt`).
The pass-b order flip (F4) did not recur in three later builds; its evidence stands committed.

## F4: the `/invoices` cross-build tie order (BROKEN-81-CAUSES, dated 3 Dec)

Between pass-a and pass-b — two from-nothing builds whose PostgreSQL content is byte-identical
(`diff pass-a/measure-run2.txt pass-b/measure-run2.txt` empty; identical sourceCounts) — the
route's PostgreSQL arm returned a different tie order under `orderBy: { invoiceDate: "desc" }`
(no tiebreak), while the Mongo arm's reported order is byte-equal across passes. A different
tie order across the skip/take boundary is a different page 1, so 40 declared classes moved and
8 new pointer families appeared. **A declaration set can pin at most one order mode, and the
judge reds on any other mode either as moved classes or as stale ones — no declaration can make
a multi-modal route pass twice from nothing.** Ticket 57 holds the route out of COVERED
(`scripts/held-routes.json`, the admin mirror of the manager hold); tickets 57/58 own the fix.

## The read-back check (readback-deferred.json)

`readback-deferred-financial-admin.mjs`, both ends from the databases: every source Company
holding a `currentMembershipId` vs the landed row, each landed value resolved to the
CompanyMembership row whose `legacy_id` is the source's ObjectId, spot sha256 over the sorted
match lines. Command and exit code recorded next to the output.

## Money

A money lane: `assert-money-verdicts` ran in every boot/retake's lane step (exit 0, command in
`08-money-verdicts-command.txt`), and the `moneytables` step's exact command is recorded in
`money-tables-command.txt` next to `money-tables.json`.

## Coverage gate (`coverage-gate-final.txt`)

`node scripts/coverage-across-refs.mjs` from this worktree at `be5fdb14`, gate exit 0:

> COVERED (identical + owner-ruled - held):      441  <- the coverage number

Attribution (keyed on each report's own lane field, in the file's tail note): no PASS report on
any ref served the 8 target routes status-clean before this branch — the Nov-26 hygiene PASS
report answers each with a [200,500]/[200,400] request — and this branch's pass-d/pass-e PASS
reports serve all 8 clean. `/api/v1/admin/financial/invoices` was already covered at baseline
and the new ticket-57 hold subtracts it. **Net: 434 → 441 = +8 newly covered − 1 newly held.**

## Hygiene

- dbpaths under `C:/dev/fa-dbs` removed after every run (each run log's last line).
- `fa_unpark_*` PostgreSQL databases dropped at the end: `pg-databases-dropped.txt`.
