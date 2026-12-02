# M2 `m2-financial-admin` re-taken on resources that did not exist — **28 of 28 compared, 0 unreached, FAIL, and the FAIL is a defect in the declaration mechanism**

**26 November 2026, 08:18–08:4x.** The money lane. Every one of its 28 read routes was reached and
compared, no route went uncompared, no plan reached a route the inventory does not own, and
**`money.comparedExactly: true` with `epsilonUsed: false`** — no money value was compared to a
tolerance. The run's verdict is **FAIL**, and **nothing was edited to make it anything else.**

> **Routes compared this cycle: 28 here and 28 in the sibling lane `m2-financial-manager`, 56
> together. Neither is creditable coverage: the coverage tool refuses to read coverage off a run
> whose own verdict is not PASS, and both verdicts are FAIL.**

## Why it was taken

`m2-financial-admin` was **free** by ruling **F**. Its branch `237c4e9a` (25 Nov 18:27) carries the
claim *"the money lane, 28 of 28 read routes compared, PASS, 0 unreached"* and a tracked
`expected-differences-financial-admin.json` — **and git holds no comparator report for it on any
ref.** By ruling **J** that is not a claim, and by **F** a lane with no committed report is free
whoever says they are working on it. No process held it: no mongod, no PostgreSQL database and no
port of that lane's was alive when this started.

**Nothing of anybody's was entered.** A new branch at the lane's own commit, a new worktree, and
every resource new:

| | the 25 Nov run | **this re-take** |
|---|---|---|
| mongod | — | **port 27261, replica set `m2faR`, a `--dbpath` that did not exist** |
| MongoDB side | `m2_financial_admin_mongo` on another port | **`m2_financial_admin_mongo` on 27261, loaded from `sukaan_b23_test` again** |
| PostgreSQL | `m2_financial_admin_pg` | **`m2_financial_admin_retake_pg0818`, DROPped and CREATEd from empty** |
| harness ports | 4631/4632 | **4661 / 4662** |

Both sides stated their own identity **out of their live connection** before a single request was
put (`harness-identities.txt`) — the one form of this that cannot be faked from configuration.

## The verdicts, each one an exit code or a JSON field, never grepped out of prose

| step | verdict | how it was read |
|---|---|---|
| the baseline `0001` + `apply-raw-ddl.js` | **PASS** | `07-raw-ddl.json`, exit 0 |
| **load 1 vs load 2** | **byte-identical** | `cmp` over `10-measure1.txt`/`10-measure2.txt` — row counts **and** sha256 over `to_jsonb(row)::text` **computed inside PostgreSQL**. A zero-byte diff over 52 tables |
| `legacy_id` coverage | **PASS** | `assert-legacy-id-coverage.mjs`, exit 0: 52 declared models, 3 declared exempt, every table's `legacy_id IS NOT NULL` equal to its source document count |
| MONEY | **PASS** | the migration refuses a `Float` with no verdict in `verdicts.json`; every scale is 1 and nothing was transformed |
| **the comparator, run 1** | **FAIL, exit 1, and the report's own `verdict` field agrees** | the two channels read separately and compared by the runner |
| **the comparator, run 2** | **FAIL, exit 1** | a second pass against the **same two databases**, two minutes later |
| `judge-moved-classes --prove` | **13 of 13 as wanted, exit 0** | its own JSON report, `judge-moved-classes-prove.json` |

**345 comparisons over 28 read routes. `coverage.unplanned` and `coverage.foreign` both empty.**

## What the FAIL is, and what it is not

```
FAIL (0 undeclared, 0 stale, 0 changed, 0 unhashed, 40 class(es) moved, 1 stale class(es),
      0 uncompared route(s), 0 stale rule(s))
```

**It is not an undeclared difference.** Zero. It is not a route that went uncompared. Zero. **The
whole of it is forty declared classes whose recorded membership no longer matches what was found,
and every one of the forty is on ONE route: `GET /api/v1/admin/financial/invoices`.**

### Three explanations ruled out by measurement, not by argument

1. **Not nondeterminism.** A second comparator pass against the same two databases reproduced
   **all forty** `foundSha` values byte-identically — `reproducedAcrossRuns: 40`,
   `notReproduced: []`.
2. **Not the source moving.** `sukaan_b23_test` holds **no document created on or after 25
   November** in any collection; the newest `Invoice` and `UtilityCharge` were written 22 November.
   And the migration's own report sums its source documents to **3451**, which is *exactly* the
   figure this lane's committed `model-set-financial-admin.json` states.
3. **Not the migration.** Two loads, identical row counts and identical in-PostgreSQL checksums.

### What it is

**The member keys carry an ARRAY INDEX.** `39 of the 40` moved classes have members like

```
GET /api/v1/admin/financial/invoices | default paging | /data/14/balance
GET /api/v1/admin/financial/invoices | page 1 limit 5  | /data/0/charges/RENT
```

and `GET /invoices` **orders by `invoiceDate desc` alone** — this lane's own header says so, and
says why: *"NOT ONE of them orders by a total key … a page boundary that falls inside a tie makes
page 2 A DIFFERENT PAGE rather than the same rows rearranged."* Where the leading key ties, the
engine decides. **So the differing invoice is the same invoice at a different address, and a class
keyed by that address records an OBSERVATION of one pair of databases rather than a property of the
two systems.** 21 classes grew, 3 shrank, 16 kept their member count and changed content.

**The fortieth class is `/data/(order)` itself** — the case ruling **I** already covers.

`judge-moved-classes.mjs` is that reasoning as a tool: it reads every fact by field name out of the
two reports, refuses to answer if the lanes differ, and puts an undeclared difference or an
uncompared route **above** every aging declaration. On these two reports it answers **UNEXPLAINED,
exit 1** — because it requires *every* moved class to be index-keyed and one of the forty is the
`(order)` class. **That verdict was left as it came out. The judge was not loosened to make it say
INDEX_KEYED**, and the composition it reports (`indexKeyed: 39`, `notIndexKeyed: [the (order)
class]`) is the finding either way.

### And one stale class

`GET /invoices/kpis /data/amountOutstanding` **claims nothing now.** That is the float-sum
difference the `m2-financial-manager` lane saw once on 25 November and recorded as *"non-determinism,
which is worse than a stable difference"*: `2598.3` against `2598.2999999999997`, a sum whose last
bits depend on the row order it was added in. It is declared here and it did not appear. **A
declaration that matches nothing fails the run as loudly as an undeclared difference, and that is
right.**

## What this does NOT claim

- **It does not claim the lane is wrong.** 0 undeclared differences over 345 comparisons means
  every difference found was one somebody had already written down.
- **It does not claim coverage.** Both this run and the sibling lane's are FAIL, and
  `coverage-all-groups.mjs` refuses to read coverage off a FAIL. **The 28 are compared, not
  credited.**
- **It does not re-declare anything.** 40 classes on a money route is a money verdict, and it goes
  to a reviewer who did not write it.

## Reproducing it

```
M2_RETAKE_LANE=m2-financial-admin \
M2_RETAKE_MONGO_PORT=27261 M2_RETAKE_REPLSET=m2faR \
M2_RETAKE_DBPATH=C:/dev/m2-fa-retake-mongo \
M2_RETAKE_MONGO_DB=m2_financial_admin_mongo \
M2_RETAKE_PG_DB=m2_financial_admin_retake_pg0818 \
M2_RETAKE_HARNESS_MONGO_PORT=4661 M2_RETAKE_HARNESS_PG_PORT=4662 \
M2_RETAKE_MODEL_SET=…/scripts/m2/model-set-financial-admin.json \
M2_RETAKE_EXPECTED=…/scripts/m2/expected-differences-financial-admin.json \
bash apps/api/scripts/m2/retake-lane.sh <outdir>
```

`retake-lane.sh` takes **every** resource as a named variable and **refuses to run if one is
missing**, because a default port is how two workers come to share a mongod. Four controls were run
against the shipped file and all four exit **2**: a missing variable, a `--dbpath` that already
exists, a mongod port that already answers (tried against the live 27017), and a model set that
does not exist.

**This cycle's scratch is gone:** both mongods shut down and their ports confirmed free, both
dbpaths removed, both PostgreSQL databases dropped, all four harness listeners stopped **by port**
and the ports confirmed free. Nothing was added to the dbpath pile.
