# M2 `m2-core-admin` re-taken on resources that did not exist — **34 of 34 compared, 0 unreached, and the report is in git**

**26 November 2026, 07:35–08:0x.** The lane answered the same thing twice, a day apart, against two
PostgreSQL databases and two mongods that have nothing physical in common. **This time the
evidence is a tracked file.**

> **Routes compared this cycle: 34.** Coverage over the whole inventory moves **28 → 62 of 452**,
> and finished groups **1 → 7 of 100**. The two numbers are computed, not asserted: the coverage
> run is `coverage-all-groups-with-this-retake.json` in this directory.

## Why it was re-taken, and why that is not a re-run for its own sake

The lane passed on 25 November — `56cb9943`, *"34 of 34 read routes compared, PASS, 0 unreached"*.
Its `comparator-report.json` went into an untracked `.m2out/` and **that directory was later
deleted during a disk reclaim by the same session that wrote it.** Under ruling **J** the 34 was
withdrawn: *a coverage claim is an `expected-differences` file and a committed report, or it is not
a claim.*

**Nothing about the lane was ever shown to be wrong. Its evidence was not in git.** Under ruling
**F** a lane with no claim file and no committed report is **free**, and this one was: no process
held it, and the interactive session's own page of 07:0x says it *"chose not to re-run the five lost
lanes at all this cycle."* So it was taken.

## Every resource is new, and the report says so out of the live connections

`retake-core-admin.sh` is in `apps/api/scripts/m2/` and builds the lane from nothing:

| | the 25 Nov run | **this re-take** |
|---|---|---|
| mongod | port 27201, replica set `m2core` | **port 27251, replica set `m2caR`, a `--dbpath` that did not exist** |
| source | copied from `sukaan_b23_test` | **copied again, 33 collections, each count read back from the target** |
| PostgreSQL database | `m2_core_admin_pg` | **`m2_core_admin_retake_pg`, DROPped and CREATEd from empty** |
| harness ports | 4611 / 4612 | **4651 / 4652** |

and both sides stated their own identity **out of the live connection** before a single request was
put (`harness-identities.txt`), which is the one form of this that cannot be faked from
configuration:

```
mongo    on 4651: {"provider":"mongodb","database":"m2_core_admin_mongo","endpoint":"127.0.0.1:27251",...}
postgres on 4652: {"provider":"postgresql","database":"m2_core_admin_retake_pg","endpoint":"port 5432",...}
```

## The verdicts, each one an exit code or a JSON field and never grepped out of prose

| step | verdict | how it was read |
|---|---|---|
| `copy-source-collections.mjs` | **33 of 33 landed** | a count read back from the target per collection, exit 0 |
| the baseline `0001` + `apply-raw-ddl.js` | **PASS** | `raw-ddl.json`, exit 0 |
| the money gate (`assert-money-verdicts.mjs`) | **PASS** | exit 0 — every `Float` this lane carries has a `MONEY-VERDICTS.md` verdict and none is transformed |
| **load 1 vs load 2** | **byte-identical** | `cmp` over `measure1.txt`/`measure2.txt` — row counts **and** sha256 over `to_jsonb(row)` **computed inside PostgreSQL**. A zero-byte diff |
| **the comparator** | **PASS, exit 0, and the report's own `verdict` field agrees** | the two channels read separately and compared |

**503 comparisons over 34 read routes. `coverage.unplanned` and `coverage.foreign` are both
empty** — no route went unreached and no request reached a path the inventory does not own.
`money.comparedExactly: true`, `epsilonUsed: false`.

## What moved between the two runs, said rather than smoothed over

The 25 November table read **34 compared · 7 reviewer-free · 3 identical-but-unproved · 24
declared.** This re-take reads **34 compared · 8 reviewer-free · 2 identical-but-unproved · 24
declared.** **One route crossed from "identical but proves nothing" to reviewer-free.** The
declared count and the compared count are unchanged, and the difference is in the split, not in the
comparison: a route whose bodies were a matched error on 25 November answered 2xx on both sides
here, which the rule counts as reviewer-free. The figure to carry forward is this one, because this
is the run whose report a reader can open.

## What this does NOT claim

**The 34 are read routes.** Writes are not in M2 and none was exercised. **24 of the 34 carry a
declared difference**, so by the owner's 14:30 unlock those 24 go to a reviewer — a declared
difference is somebody's decision that the difference is acceptable, and that is a human verdict
again. **Only 8 are reviewer-free**, and that is the number that means "the comparator reviewed
this and it is harsher than we are."

## Reproducing it

```
bash apps/api/scripts/m2/retake-core-admin.sh <outdir>
```

The report committed here is `m2-core-admin-comparator-report.json`, beside this README. Its blob has sha256
`fbf454842aa15b8df7069c1722200bb0a8db96ed4c07ed927184c357afc0d527`, and this directory's
`.gitattributes` carries `* -text` so that stays the sha256 of the blob git holds.
