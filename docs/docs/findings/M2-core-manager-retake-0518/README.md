# M2 `m2-core-manager` re-taken on its own committed commit — 26 Nov 2026, 05:18 cycle

**Reports in git (ruling J):** the comparator reports behind this claim are committed beside this
README - `m2-core-manager-retake-run1-comparator-report.json` and `m2-core-manager-retake-run2-comparator-report.json`.

**What was re-taken.** The `m2-core-manager` lane's claim, whose report was one of the four lost to
an untracked `.m2out`. Its commit `1f2dd4de` says *"27 of 27 read routes compared, PASS, 0
unreached"* and nothing in git backed it. This is the same route the 04:18 cycle proved for
`m2-accounting`: **a new branch at the lane's OWN commit, in a new worktree, on resources belonging
to nobody.** The `m2-core-manager` worktree and branch were not entered.

| resource | the lane's default | what this cycle used |
|---|---|---|
| mongod | 27202, replica set `m2cm` | **27231**, replica set **`m2cmrt`**, dbpath `C:/dev/m2-cm-retake-mongo`, started and shut down by this cycle |
| Mongo database | `m2_core_manager_mongo` | `m2_core_manager_mongo_retake` |
| PostgreSQL database | `m2_core_manager_pg` | `m2_core_manager_pg_retake0518` (created and dropped here) |
| harness ports | 4621 / 4622 | **4771 / 4772** |

Both identities are read out of the **live connection** and are committed beside this file:
`identity-mongo-side.json` and `identity-postgres-side.json`.

## The migration crossed the line

`run-core-manager.sh`, the lane's own committed runner, **exit 0**: run 1 and run 2 gave identical
per-table row counts and identical sha256 checksums **computed inside PostgreSQL**, and
`legacy_id IS NOT NULL` equals the source document count for every table that carries one (the two
join tables read `-1`, the declared exemption in `model-set-core-manager.json`). 27 tables + 2
derived. `measure-run1.txt` and `measure-run2.txt` are byte-identical.

## The comparator answered FAIL, twice, and it is NOT an undeclared difference

`run-comparator-core-manager.sh` **exit 1** on both runs, and the report's own `verdict` field says
`FAIL` on both — the two channels agreeing. 27 GET routes enumerated, `coverage.ok` **true**,
**0 uncompared routes, 0 foreign plans**, 1049 differences all matched to declarations.

The whole of the FAIL is **three declared classes whose membership moved**:

| class | recorded members | found | added | removed |
|---|---|---|---|---|
| `GET /api/v1/manager/owners/:ownerId /data/ownerships/(order)` | 2 | **4** | 4 | 0 |
| `GET /api/v1/manager/owners/:ownerId/ledger /data/ownerships/(order)` | 2 | **4** | 4 | 0 |
| `GET /api/v1/property-owner/units /data/(order)` | 1 | **2** | 2 | 0 |

0 undeclared · 0 stale · 0 changed · 0 unhashed · 0 stale normalisation rules · 0 stale classes.

## Two candidate explanations ruled out by measurement, not by argument

1. **Nondeterminism is out.** A second comparator run against the SAME two databases returned
   **byte-identical `foundSha` for all three classes** (`face428b…`, `325ec71c…`, `7e846bbb…`).
   Nothing here is flaky, and "the box is quieter now" cannot be the cause.
2. **The source database moving is out.** The members are per principal, and the obvious reading of
   2 -> 4 was a second manager appearing in the live source since the lane ran. It did not:
   `hassan.manager@hamarhomes.test` and `sahra.manager@hamarhomes.test` were both created
   **2026-11-18T07:52:25Z**, a week before the lane's own run, and all the owners on 2026-11-18T07:52:21Z.
   The source holds 48 `Ownership` documents. **The data did not move.**

**And this is NOT the 04:18 cause either.** `m2-accounting`'s four classes moved because their
content embedded the day they were recorded. **Nothing in these three carries a date.** The judge
built last cycle is the right tool and it answers about a different fault; applying it here would be
reading a verdict out of a question it was not asked.

## Why the third explanation cannot be reached from the artifacts, and that is the finding

A class entry in `expected-differences-core-manager.json` has exactly four fields:
`reason`, `keyPattern`, `membersSha`, `members`. **It records a HASH and a COUNT. It never records
the member strings.**

So when the set moves, the report can name every member it **found** and nothing it **recorded** —
which is why all three rows above read `added: <all of them>` and `removed: 0`.
**`removed: []` is not evidence that nothing was removed. It is evidence that nothing was kept to
remove from.** The one question that would settle this lane — *which two of these four requests
showed an order difference when the lane recorded, and which two are new?* — **is not answerable
from any committed artifact, by construction.**

That is a defect in the declaration FORMAT, not in this run. A declaration that cannot say what it
declared is the blind form of a declaration, one step up from the `unhashed` class the comparator
already refuses: `unhashed` is declared by name with no content; this is declared by content with
no names.

## The control that would separate what is left, named and not run here

The three classes are all `(order)` classes, and their own recorded `reason` says the order
difference is the tie-break of a list whose `ORDER BY startDate desc` does not totally order it —
*"the tie is broken by the database's own row order and the migration wrote the rows in a different
one."* **A tie-break read off a heap is stable within one database and need not survive building a
new one** — and a second run against the same two databases, the control that closed 04:18, cannot
see that by construction. **The control is a second migration into a FRESH PostgreSQL database and
the comparator again.** It was not run in this box; it is cheap and it is named so the next cycle
can take it without re-deriving it.

**The lane's FAIL stands, unedited.** Nothing was changed to make any gate green.
