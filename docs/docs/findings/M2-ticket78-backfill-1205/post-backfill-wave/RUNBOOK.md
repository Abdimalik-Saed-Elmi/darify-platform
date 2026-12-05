# The post-backfill wave — runbook for whoever finishes it

**Why the wave exists.** The backfill changed the data under **every** lane, and every other lane's
declarations were written against the **ragged** fixture. F16 is what that costs: the admin-reports
lane went from 20 undeclared differences to **157 on three money routes** because the DATA moved
under predicates that had not changed. A lane nobody re-ran is a lane nobody checked.

## The one rule that matters

**Report a failure; do not re-declare it.** A declaration written to make a post-backfill lane pass
is exactly what F16 nearly cost us. A declared class the comparator names `classesStale` is the
**good** outcome — the difference stopped happening — and retiring it is that lane's own
deletion-proof PR, in the same change, per `scripts/held-routes.json`'s own rule. Admin-reports'
five went that way.

## How to run one lane

```
bash apps/api/scripts/m2/run-post-backfill-wave.sh \
     apps/api/scripts/m2/retake-<lane>.sh  <outdir>  [stale-dbpath-to-clear]
```

It clears the stale dbpath (the drivers refuse an existing one), runs the lane's own driver from
nothing, and prints **one** line:

```
WAVE <lane> exit <rc> | verdict PASS|FAIL | undeclared <n> | staleClasses <n> | comparisons <n>
```

`node apps/api/scripts/m2/wave-results.mjs <waveDir> [out.json]` reads the table back out of the
lanes' own comparator reports — nothing transcribed.

**The fixture-state gate will fire in every lane**, and that is the point: a lane that reuses a
stale `m2_*_src` database taken before the backfill is **refused** (`THIS COPY IS NOT NORMALISED`).
Drop the stale source database, or clear the dbpath as above, and take the copy again. Lanes with
their own driver get the gate through `copy-source-collections.mjs`; port-66 lanes get it there
**and** in the driver's `source` step.

## Resources — each lane's own, as merged on main. Do NOT parameterise them in this wave.

A port-66 lane shares the defaults, so give it its own `P66_MONGO_PORT`, `P66_DBPATH`,
`P66_REPLSET`, `P66_PG_DB`, `P66_HARNESS_MONGO_PORT`, `P66_HARNESS_PG_PORT` to run more than one at
a time. A lane with its own driver already has a distinct port and can run concurrently as it is.
**Three to four concurrent is what this machine carries**; more and the harness boot waits start to
time out.

| lane | driver | mongod | dbpath | PostgreSQL |
|---|---|---|---|---|
| accounting | port66 | 27451 | `C:/dev/m2-p66-accounting-mongo` | `m2_p66_accounting_pg` |
| associations | own | 27301 | `C:/dev/m2-assoc-mongo` | `m2_associations_pg` |
| auth-audit | own | 27401 | `C:/dev/m2-aud-mongo` | `m2_authaudit_pg` |
| core-admin | own | 27451 | `C:/dev/m2-p66-core-admin-mongo` | `m2_p66_core_admin_pg` |
| core-manager | own | 27253 | `C:/dev/m2-cm53-mongo` | `m2_core_manager_pg_t53` |
| financial-manager | port66 | 27451 | `C:/dev/m2-p66-financial-manager-mongo` | `m2_p66_financial_manager_pg` |
| global-platform | own | 27371 | `C:/dev/m2-glp-mongo` | `m2_global_pg` |
| inventory | own | 27311 | `C:/dev/m2-inv-mongo` | `m2_inventory_pg` |
| leases | own | 27331 | `C:/dev/m2-lease-mongo` | `m2_leases_pg` |
| messaging-webhooks | own | 27381 | `C:/dev/m2-msg-mongo` | `m2_messaging_pg` |
| pos | port66 | 27451 | `C:/dev/m2-p66-pos-mongo` | `m2_p66_pos_pg` |
| settings | own | 27321 | `C:/dev/m2-set-mongo` | `m2_settings_pg` |
| tenancy-people | own | 27341 | `C:/dev/m2-ten-mongo` | `m2_tenancy_pg` |
| utility-billing | own | 27351 | `C:/dev/m2-utb-mongo` | `m2_utility_pg` |

`accounting`, `core-admin`, `financial-manager` and `pos` have **`drop=0`** — their drivers do not
drop the lane databases themselves, so clear the dbpath and drop `m2_*_src` by hand before the run
or the gate will refuse a stale copy.

## What to watch for, in order of likelihood

1. **`classesStale`** — a declared difference that stopped happening. Expected wherever a lane
   declared a `{ field: null }` or `groupBy`-on-an-optional difference. Retire it in the lane's own
   change, citing the run that named it.
2. **New undeclared differences on money routes** — the F16 shape in a filter the sweep cannot see
   (a raw `$exists`, a partial index filter, a `groupBy`). That is **ticket 89's** subject; report
   it there and do not patch it in the lane.
3. **A lane that will not boot** — `tsc` proves nothing here; the boot is the proof. The harness
   identity lines in `harness-identities.txt` name the live databases each side actually served.

## The twin that must NOT be touched

`/api/v1/manager/reports/communication/sms-by-building` — issue #32's ruling registers it
**together with** its admin twin. The admin mount now answers 200/200 on a normalised database, but
**production still has the absence**, so retiring the ruling on admin-only evidence would release a
registration covering a route nobody measured. **Record what the manager mount answers; leave
`scripts/owner-ruled-differences.json` alone.** Ticket 89 carries the conditional ask.
