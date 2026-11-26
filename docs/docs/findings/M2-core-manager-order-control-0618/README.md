# The order control, run — and the three moved classes have an explanation that is not the format

**26 Nov 2026, 06:18 cycle.** Branch `m2-cm-order-control-lane3`, base `e6d5ec87`.

The 05:18 cycle ended on a gate failure and **named a control it did not run**:

> *A tie-break read off a heap is stable within one database and need not survive building a new
> one — and a second run against the same two databases cannot see that by construction. The
> control is a second migration into a FRESH PostgreSQL database and the comparator again.*

**It was run. It refutes the hypothesis it was designed to test, and the two probes it led to
answer the lane's open question outright.** Two things the 05:18 cycle wrote are corrected below.

## The resources, none of them anybody else's

| resource | the lane's default | the 05:18 retake | **this control** |
|---|---|---|---|
| mongod | 27202, rs `m2cm` | 27231, rs `m2cmrt` | **27241**, rs **`m2cmfr`**, dbpath `C:/dev/m2-cm-fresh-mongo` |
| Mongo database | `m2_core_manager_mongo` | `…_retake` | **`m2_core_manager_mongo_fresh0618`** |
| PostgreSQL database | `m2_core_manager_pg` | `…_pg_retake0518` | **`m2_core_manager_pg_fresh0618`**, created, dropped and **recreated empty** before the measured run |
| harness ports | 4621 / 4622 | 4771 / 4772 | **4781 / 4782** |

Both sides' identity is read out of the **live connection** and committed: MongoDB 8.2.5 on
`127.0.0.1:27241`, database `m2_core_manager_mongo_fresh0618`; PostgreSQL 16.16, database
`m2_core_manager_pg_fresh0618`. The `m2-core-manager` worktree and branch were never entered, and
neither was the other session's: its ports 27195 / 27212 / 27213 / 4601 / 4602 / 4623 / 4631 /
4632 / 4641 / 4642 and its database `m2_core_manager_pg` were not touched.

**Both databases were torn down and rebuilt from empty before the measured run**, because an
earlier attempt had already written rows (it failed on a path, after the migration) and a control
whose whole claim is *"a database built fresh"* cannot be run on one that was not.

## Step by step, each verdict its own exit code

| step | verdict |
|---|---|
| `0001_prisma_baseline.sql` into the empty database | exit 0, 149 tables |
| `apply-raw-ddl.js` | **PASS exit 0**, 1 declared skip, 0 failures, 0 stale exceptions |
| `run-core-manager.sh` (the migration, twice) | **PASS exit 0** — run 1 and run 2 identical row counts and identical sha256 checksums computed inside PostgreSQL, `legacy_id IS NOT NULL` = source count for all 27 tables (the two join tables read `-1`, the declared exemption) |
| `run-comparator-core-manager.sh` | **FAIL exit 1**, the report's own `verdict` field FAIL, the two channels agreeing |
| `coverage-all-groups.mjs --prove` | 9 of 9, exit 0 |
| `check-lane-report-committed.mjs --prove` | 14 of 14, exit 0 |
| `check-lane-report-committed --ref main --require-all` | **FAIL exit 1** |
| `coverage-all-groups.mjs --report <this run>` | **FAIL exit 1**, report-not-pass |

## 1. The migration is deterministic in content: the two databases are byte-identical

`05-measure2.txt` from this run, sorted, against `measure-run2.txt` from the 05:18 retake, sorted:
**`checksums-vs-retake.diff` is zero bytes.** All 29 tables, identical row counts and identical
sha256 over `to_jsonb(row)::text`, computed inside PostgreSQL, across **two independently created
PostgreSQL databases built an hour apart.**

So nothing about the migration's *content* varies. That is worth having on its own.

## 2. The control's hypothesis is REFUTED

The three `(order)` classes came back with **byte-identical `foundSha`** to the 05:18 retake's —
`face428b…`, `325ec71c…`, `7e846bbb…`, the same three values, against a database that did not
exist when they were first measured.

> **The moved membership is not an artifact of the physical database that was built. It reproduces
> across two independently built ones.** The 05:18 hypothesis — *a tie-break read off a heap need
> not survive building a new database* — is out, and it is out by measurement rather than by
> argument.

That leaves the question sharper than it was: the found set is stable at 4, 4 and 2, and the
recorded set is 2, 2 and 1. Something recorded a smaller set, and it was not noise.

## 3. CORRECTION: the recorded membership WAS recoverable from the committed artifacts

The 05:18 cycle wrote that the question *"which members were recorded?"* is **"not answerable from
any committed artifact, by construction."** **That is wrong, and this is the correction.**

`membersSha` is `sha256` over the members' sorted `key|contentSha` lines. If the recorded members
are a **subset** of the ones found and their content has not changed, the recorded set can be
recovered by enumerating subsets of the recorded size and re-hashing against the recorded sha.
`scripts/m2/recover-recorded-members.mjs` does exactly that, mirroring the judge's own
`keyMatches` and `sha256OfLines`.

**All three classes recovered. 5, 5 and 2 candidate subsets searched.** (`recover-recorded-members.json`)

| class | recorded | recovered members | the ones that arrived since |
|---|---|---|---|
| `/manager/owners/:ownerId …/(order)` | 2 of 4 | both **khadija.owner** requests | both **abdirahman.owner** requests |
| `/manager/owners/:ownerId/ledger …/(order)` | 2 of 4 | both **khadija.owner** requests | both **abdirahman.owner** requests |
| `/property-owner/units /data/(order)` | 1 of 2 | the **khadija.owner** request | the **abdirahman.owner** request |

**The split is perfectly clean and it is by principal.** And the class's own recorded reason names
khadija by name — *"khadija.owner's eight ownerships share start dates, so four of the eight swap
places"* — and never mentions abdirahman at all. **The class grew to cover a request its own
stated reason does not describe.**

So `removed: []` was TRUE here after all, for a reason the 05:18 report could not see: nothing was
removed, two arrived.

## 4. And the remaining two explanations are separated — without re-running anything

`source-ownership-ties.txt`, read from the live source: **abdirahman.owner has SIXTEEN ownerships
and all sixteen share one `startDate`** — a bigger tie than khadija's eight across two dates. He
was created `2026-11-18T07:52:21.808Z`, twenty-four milliseconds before her. **The data did not
move**, which the 05:18 cycle had already established and which holds here.

Two explanations were left:

1. **the request plan grew** — abdirahman was not in it when the class was recorded;
2. **the order agreed then** — he was in it, and his sixteen tied rows happened to come back in the
   same order on both sides at recording time.

`scripts/m2/was-the-plan-smaller.mjs` separates them from the committed declaration alone. Of the
lane's **47 classes, 44 still match their recorded `membersSha` exactly**, and **5 of those 44
have abdirahman among their members** — including on the three routes in question:

| a class that still matches | abdirahman's members | of total |
|---|---|---|
| `/manager/owners/:ownerId /data/ownerships/[]/legacyId` | 32 | 96 |
| `/manager/owners/:ownerId/ledger /data/transactions/[]/legacyId` | 100 | 270 |
| `/property-owner/units /data/[]/legacyId` | 16 | 42 |
| `/property-owner/units /data/[]/unit/legacyId` | 16 | 42 |
| `/property-owner/units/:unitId /data/unit/legacyId` | 16 | 44 |

> **Explanation 1 is out. Abdirahman was in the request plan when the file was recorded** — his
> requests are members of classes on those same three routes whose recorded hashes still match
> byte for byte. His requests reach the same rows with the same content. **Only the `(order)`
> pointer moved.**

**What is left is explanation 2, and it is the finding:**

> At recording time abdirahman's sixteen fully-tied rows came back in the same order on both
> sides. They do not now, and they did not in either of the two databases built since. **An
> `(order)` difference on a list with no total order is not a stable property of the two systems —
> it is a property of one particular pair of databases.** Declaring it pins an observation that a
> correctly built database is free to contradict, and two of them did, while every other
> declaration on the same routes held.

## 5. What this does to question H

H asked whether a declared class must record its MEMBERS and not only their hash and their count.
**The answer this cycle produces is narrower than the 05:18 recommendation and points elsewhere:**

- **The hash is not blind.** It is invertible by subset search in exactly the case this lane is in
  — recorded ⊂ found, content unchanged. Recording the keys would have saved an inference, not
  enabled one.
- **It IS blind in the case that matters more**, and this cycle cannot show otherwise: when a
  member's own `contentSha` has also changed, no subset of today's lines hashes to the recorded
  value, and a removal cannot be told apart from a content change. The search degrades to nothing
  precisely where the stakes are highest.
- **And recording the keys would not have made these three declarations sound.** Their membership
  is unstable by construction. **A declaration format cannot fix a declaration whose subject is
  not a fact.**

## 6. What was NOT done, and why

**The three classes were not re-recorded and nothing was edited to make any gate green.** Their own
reason says **NEEDS A REVIEWER** in those words, one of the three routes is the owner **ledger**,
and the two honest readings the reason itself names — add a deterministic tie-break, or record that
the order of tied rows was never part of the contract — are both decisions about what the system
promises. **The lane's FAIL stands.**

## 7. `main` moved during this cycle, and the gate has something to say about it

`main` is no longer `8e969a20`. At **`136eb886`** (pushed, `git ls-remote`) it carries
`9ec9808c` — *"M2 across five lanes: 144 read routes compared, 0 unreached, 32 reviewer-free"*.

**That commit adds one file: a 147-line markdown finding.** `check-lane-report-committed --ref main`:

- **0 tracked comparator reports on `main`. 0 well-formed.**
- **1 published claim** (`expected-differences-core-manager.json`), **unbacked** —
  `--require-all` **FAIL exit 1**; the default path reads PASS only because of the exemption row,
  which is decision **D** with its cost now in the open.
- **The five-lane claim is invisible to the gate by construction.** The gate recognises a claim by
  the presence of `expected-differences-<slug>.json` in git. Four of those five lanes have none on
  `main`, so their 144-route claim is not refused — **it is not seen.** A claim made in prose is
  not a claim the gate can pair.

`coverage-all-groups.mjs` over `main` as it stands: **452 of 452 UNREACHED, 100 of 100 groups
UNTOUCHED** — *"which is what M2 looked like before it started"*, in the gate's own words.

**Creditable coverage is unchanged at 28 of 452.** This run's 27 routes are not countable: its
report carries verdict FAIL and the coverage gate refuses to read coverage off a run that did not
pass (`coverage-with-fresh-report.txt`, FAIL exit 1, report-not-pass). What it compared is in
`coverage-with-fresh-report.json`: 27 compared, 3 reviewer-free, 1 matched error, 23 declared,
8 groups finished, 400 comparisons, 1049 declared differences.

## Every number here has a file behind it

`HOW-THIS-WAS-RUN.sh` is the transcript. `.gitattributes` pins `* -text`.
