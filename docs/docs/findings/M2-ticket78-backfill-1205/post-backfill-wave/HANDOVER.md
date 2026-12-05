# The wave, as handed over — what is done, what is running, what remains

**Twenty lanes have a retake wrapper** (`apps/api/scripts/m2/retake-*.sh`, excluding
`retake-port66-lane.sh`, `retake-with-backfill.sh` and `retake-m1c.sh`).

## Done, post-backfill, committed

| lane | how | verdict |
|---|---|---|
| **admin-reports** | `retake-with-backfill.sh` arm D — planted, backfilled, F16 fix | **PASS twice**, 0 undeclared, 0 stale, **0 classes of any kind**, 0 differences across **224** comparisons, drift 0 of 69. Bodies: `occupancy` 49/49 with 5 building rows both sides; `occupancy-vacancy` 49 rows both sides; `sms-by-building` 200/200 |
| **hrm-branches** | `retake-with-backfill.sh` arm F — backfilled | **PASS twice**, 0 differences across **166** comparisons, and **166 of 166 bodies byte-identical** against arm E (no backfill) |

Both ran the backfill against their own lane copy, which is the same world the shared fixture is in
now. Evidence: `../affected-lane/arm-d-backfill-and-fix/`, `../unaffected-lane/`.

## RUNNING WHEN THIS WAS WRITTEN — four lanes, not yet committed

Started on each driver's own resources, all four reporting the fixture gate **NORMALISED** before
they loaded (two through `copy-source-collections.mjs`, two through the port-66 `source` step —
both wiring points exercised against the real fixture):

| lane | mongod | PostgreSQL | output |
|---|---|---|---|
| maintenance-suppliers | 27391 | `m2_maintenance_pg` | `C:/dev/t78-wave/maintenance-suppliers/` |
| owner-tenant-financials | 27361 | `m2_otf_pg` | `C:/dev/t78-wave/owner-tenant-financials/` |
| reports-manager | 27452 | `t78_w_rm_pg` | `C:/dev/t78-wave/reports-manager/` |
| financial-admin | 27453 | `t78_w_fa_pg` | `C:/dev/t78-wave/financial-admin/` |

**To finish them, nothing needs to be re-run.** Each writes `00-wave-summary.txt` and its
comparator reports itself; the wrapper's exit code lands as `RC=` in `C:/dev/t78-wave/<short>.out`
(`mnt`, `otf`, `rm`, `fa`). Then:

```
node apps/api/scripts/m2/wave-results.mjs C:/dev/t78-wave  docs/.../post-backfill-wave/results.json
```

and commit each lane's `comparator-report-run*.json`, `driver.log`, `harness-identities.txt`,
`11-stability.txt` and `00-wave-summary.txt` under `post-backfill-wave/<lane>/`.

**Resources these four leave behind** and that a cleanup must release: mongods on 27391, 27361,
27452, 27453; dbpaths `C:/dev/m2-mnt-mongo`, `C:/dev/m2-otf-mongo`, `C:/dev/t78-dbs/w-rm`,
`C:/dev/t78-dbs/w-fa`; PostgreSQL `m2_maintenance_pg`, `m2_otf_pg`, `t78_w_rm_pg`, `t78_w_fa_pg`.

**Why these four first:** suppliers because PR #68 had just merged releasing its three routes and
any movement there changes Phase 1's figure; owner-tenant-financials and financial-admin because
they are money lanes within `notTrue`'s reach, which is the F16 shape; reports-manager because the
issue-#32 **twin** lives under the manager mount and what it answers is worth recording (but the
ruling must **not** be touched — see `RUNBOOK.md`).

## Remaining — fourteen lanes

`accounting`, `associations`, `auth-audit`, `core-admin`, `core-manager`, `financial-manager`,
`global-platform`, `inventory`, `leases`, `messaging-webhooks`, `pos`, `settings`,
`tenancy-people`, `utility-billing`.

Resources, concurrency limit, the four drivers that do not drop their own databases, what to watch
for and the one rule — **report a failure, never re-declare it** — are all in `RUNBOOK.md`.

## The three things a successor should not have to rediscover

1. **The fixture is normalised and the gate enforces it.** A lane reusing an `m2_*_src` database
   taken before 5 December is **refused** (`THIS COPY IS NOT NORMALISED`). That is the gate working.
   Clear the dbpath, drop the stale source database, take the copy again.
2. **A `classesStale` naming is the good outcome**, not a failure to paper over: the difference
   stopped happening. Retire the class in that lane's own change, citing the run that named it —
   admin-reports' five went exactly that way.
3. **The `isSet` work is finished and it was almost nothing.** Measured: 5 of the 6 remaining inline
   sites sit on collections with **0 documents**; the 6th was never in scope; and the 29
   helper-mediated arms **must stay**, because they are what keeps the code correct on a database
   that is not normalised — and **production is not**. Do not "finish the deletions". There are none
   to do, and F16 is what deleting one costs.
