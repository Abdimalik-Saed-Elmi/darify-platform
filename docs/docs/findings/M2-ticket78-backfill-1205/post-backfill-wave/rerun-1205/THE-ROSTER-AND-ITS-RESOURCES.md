# The wave's roster, and the resources each lane holds

**Twenty lanes have a retake wrapper.** Two were verified and committed before this run
(`admin-reports` arm D, `hrm-branches` arm F — `../../affected-lane/arm-d-backfill-and-fix/` and
`../../unaffected-lane/arm-f-backfill/`). **Eighteen are this wave's.**

## How a lane is run

```
bash apps/api/scripts/m2/run-post-backfill-wave.sh \
     apps/api/scripts/m2/retake-<lane>.sh  <outdir>  <dbpath-to-clear>
```

from a worktree **of `origin/main`** — `C:/dev/t78-rerun`, nothing else checked out in it and no
other session editing it — with the tree recorded before and after (see
`HOW-THIS-WAVE-RECORDS-ITS-OWN-TREE.md`). The verdict is the wrapper's exit code; the table is read
back out of the lanes' own reports by `apps/api/scripts/m2/wave-results.mjs`, never transcribed.

## Concurrency, and why the batches are shaped the way they are

**Three at a time**, which is what this machine carries. Six of the twenty drivers are port-66
lanes — `accounting`, `core-admin`, `financial-admin`, `financial-manager`, `pos`,
`reports-manager` — and all six default to the **same** mongod port 27451, replica set `m2p66` and
harness ports 4851/4852. So the batches carry **exactly one port-66 lane each**, which means every
lane in this wave runs on **its own documented resources with nothing parameterised**. That is
deliberate: the runbook says not to parameterise them, and a lane measured on a port nobody has
written down is a lane whose resources cannot be checked afterwards.

| batch | lanes | port-66 lane |
|---|---|---|
| A | maintenance-suppliers, financial-admin, owner-tenant-financials | financial-admin |
| B | accounting, inventory, leases | accounting |
| C | financial-manager, settings, messaging-webhooks | financial-manager |
| D | pos, tenancy-people, global-platform | pos |
| E | reports-manager, core-manager, auth-audit | reports-manager |
| F | core-admin, utility-billing | core-admin |
| G | associations | — |

`associations` runs alone because its driver's default `STEPS` **omit `mongod replset`**: it expects
a mongod already listening on 27301. Its mongod and replica set are started first, by the driver's
own steps, and the judged part still goes through the wave wrapper, so the verdict is still the
wrapper's exit code.

## The four drivers that do not drop their own lane databases

`accounting`, `core-admin`, `financial-manager` and `pos`. **The dbpath is cleared before each
run**, which settles it more strongly than dropping by hand would: a mongod started on a dbpath
that did not exist has **no** `m2_*_src` to be stale. And every one of these drivers' `pgdb` step
runs `DROP DATABASE IF EXISTS <db> WITH (FORCE)` followed by `CREATE DATABASE`, so the PostgreSQL
side is built from empty too. Both halves are structural, not remembered.

## Disk, measured rather than assumed

The volume these lanes run on was at **99% (4.3 GiB free)** when the wave started, and a single
lane's mongod dbpath measures **~225 MiB**. Eighteen of those would not fit. So each lane's
evidence is staged into this repository **and its dbpath and PostgreSQL database are then
released** — the evidence is what has to survive, not the database. Peak live footprint is three
lanes, about 700 MiB.

## One rule, restated because it is the whole point

**Report a failure; never re-declare it.** A declaration written to make a post-backfill lane pass
is what F16 nearly cost. A class the comparator names `classesStale` is the **good** outcome and is
retired only on that naming. `scripts/held-routes.json` and `scripts/owner-ruled-differences.json`
are **not touched by this wave** — re-holding a route is the owner's call now that the figure is
published, and it needs its own evidence and ticket.
