# Ticket 78 — a missing field and an explicit null are the same thing: the backfill, its reverse, and what it broke

**The ruling this answers** (owner, 5 December 2026, `RUN.md` §4): fix this in the **DATA**, once,
not in 28 queries. One idempotent, reversible backfill writes an explicit `null` into every ragged
optional field, so all 28 `: null` filter sites agree on both engines without editing any of them.

**THE SHARED FIXTURE `sukaan_b23_test` WAS NOT WRITTEN TO.** Everything below ran on lane copies
on this ticket's own mongods (ports 27451–27457, dbpaths under `C:/dev/t78-dbs`) and its own
PostgreSQL databases (`t78_*`). The shared fixture was READ, to take those copies, and nothing
else: a sibling lane was copying it for ticket 64 at the same time, and a half-normalised copy
would have poisoned that lane's measurements silently. The ticket's own order — dry-run, then a
lane copy, then the shared fixture, **never the shared fixture first** — is also what caught F16.

Every figure here is a command's own exit code or a committed JSON reporter's own field. Nothing is
grepped from prose.

## 1. The scope, and where it comes from

Not from a document sample, and **not hand-copied**. `scripts/m2/audit-optional-scalars.mjs`
(already on main, criterion 1 of the ticket, read-only) takes every optional scalar out of
`schema.prisma` and asks MongoDB per field how many documents lack it; the backfill reads **that
script's own output** — its `ragged` and `absentEverywhere` arrays and nothing else. The audit is
re-run against the same database immediately before every backfill, so the thing that measures the
defect and the thing that fixes it cannot drift.

| on `sukaan_b23_test` | sites | documents |
|---|---|---|
| optional scalars in `schema.prisma` (126 models) | 754 | |
| measured (collection exists and holds documents) | 487 | |
| fully present | 240 | |
| **RAGGED** — some documents lack it | **78** | 1738 |
| **ABSENT FROM EVERY DOCUMENT** | **169** | 6700 |
| in a collection with 0 documents | 267 | |
| **backfill scope** | **247** | **8438** |

The lane copy reproduces the committed audit's 247 sites **exactly**
(`standalone-proof/01-audit-before.json`). The one difference is the copy mechanism and not the
data: `copy-source-collections.mjs` does not create a collection that was empty at the source, so
its 267 sites move from `emptyCollection` to `noCollection` — 267 either way.

**Two corrections to the ticket's own numbers, both measured.** The ticket records "explicit nulls
across the whole fixture: 3". Over the 247 sites alone there are **16**
(`standalone-proof/03-dry-run.json`, summing `explicitNullBefore`). That is not a quibble: it is
the entire reason the down script is a **journal** and not a rule. And the ticket's
`absentFromEveryDocumentDocuments` is **6700**, so the scope is 8438 field-writes, not 1738.

## 2. The round trip, with every exit code on its own line

`bash apps/api/scripts/m2/prove-backfill-roundtrip.sh <out> mongodb://127.0.0.1:27451 t78_copy`
→ **`PROVE-BACKFILL-ROUNDTRIP PASS`, 17 steps, every one exit 0**
(`standalone-proof/exit-codes.txt`), and `judge-backfill-roundtrip.mjs` — a pure function of the
committed reports — **exit 0 with all twelve of its claims holding**
(`standalone-proof/16-judge.json`):

- the backfill's scope **IS** the audit's own two arrays (247 sites)
- the dry run names the audited document count (**8438**) and **WROTE NOTHING** — the sha256 of all
  **85** collections unmoved, judged by `compare-collection-sha256.mjs` against a journal that
  claims nothing
- the apply wrote exactly 8438, and **every site's write count equalled its own absent count**
- **a second apply wrote 0**
- after the backfill, **487 of 487** measured sites are fully present: 0 ragged, 0 absent-everywhere
- **51 of 51** claimed collections changed and **0 of 34** unclaimed collections changed
- the down run unset **8438** and **the round trip is byte-identical across all 85 collections**
- the post-down audit is the pre-backfill audit, **site for site**

**The down script's first version was wrong, and its own guard is what said so.** It read the
journal with `JSON.parse`, which turns an `ObjectId` into `{}`, so `_id: { $in: ids }` matched
nothing. It did not unset the wrong documents — it refused: *"4 of 4 journalled documents no longer
hold null; refusing to unset them blind"*, 247 times, **0 documents unset, exit 1**. Both scripts
now use `EJSON`. A down script that had derived its inverse from a rule instead would have unset
every null it found, including the 16 that were there before.

## 3. Response neutrality — 166 of 166 bodies byte-identical

The claim is that Prisma already returns `null` for a field a document never held, so normalising
the DATA cannot change a RESPONSE unless a `: null` filter or an `isSet` clause is involved. That
is a claim about bodies, so it is judged on bodies.

`m2-hrm-branches` is the unaffected lane: **none** of its controllers
(`controller/admin/hrm/*`, `controller/admin/branch/*`) appears in the set of files that call
`notTrue`, `nullOrUnset`, `notCancelled` or an inline `isSet`, and the backfill **does** change its
data — 220 sites, **8349 field-writes** across the collections it reads. Two from-nothing runs,
identical but for the backfill, each dumping every compared body with `--dump-bodies`:

| | arm E, no backfill | arm F, backfill |
|---|---|---|
| retake | `RETAKE-HRM-BRANCHES-PASS`, exit 0 | `RETAKE-HRM-BRANCHES-PASS`, exit 0 |
| comparator, twice | PASS / exit 0 both runs | PASS / exit 0 both runs |
| comparisons | 166, 0 differences | 166, 0 differences |
| audit before | 70 ragged, 150 absent-everywhere | the same |
| audit after | — | 408 of 408 fully present |

`compare-dumped-bodies.mjs` → **`EVERY BODY BYTE-IDENTICAL`: 166 of 166, exit 0**
(`unaffected-lane/00-byte-identical-verdict.json`). It compares the files, not a summary of them:
same names, same length, same sha256, and it would name the first differing byte offset.

## 4. The affected lane — four arms, and the third one is why this ticket needed a third arm

`m2-admin-reports`, rebuilt FROM NOTHING each time on its own mongod and its own PostgreSQL
database. **The plant runs BEFORE the audit, and that order is load-bearing**: ticket 69's plant is
a Unit whose `buildingId` KEY IS ABSENT, `sukaan_b23_test` holds no such Unit, so
`Unit.buildingId` is **fully present** in an unplanted audit and would not be in the backfill's
scope at all. Audit first and the one document the whole F11 proof turns on stays ragged.

| arm | plant | backfill | F16 fix | comparator | undeclared |
|---|---|---|---|---|---|
| **A** | — | — | — | **PASS**, exit 0 | 0 |
| **B** (red control) | yes | — | — | **FAIL**, exit 1 | **20**, all on `GET /admin/reports/occupancy` |
| **C** | yes | yes | — | **FAIL**, exit 1 | **157**, on three money routes |
| **D** (the release) | yes | yes | yes | **PASS**, exit 0, **twice** | **0** |

**Arm B reproduces F11 exactly as `held-routes.json` recorded it**: `/data/snapshot/totals/total`
**48 on MongoDB against 49 on PostgreSQL**, `vacant` 15 against 16, `occupancyRate` 0.6875 against
0.6735, four building rows against five, on all four of that route's requests.

**Arm C fixed that and broke four money paths** — cause **F16**,
`docs/docs/findings/BROKEN-81-CAUSES.md` §9. The occupancy differences are gone and **157**
appear on `dashboard-financials` (88), `building-performance` (38) and `monthly-income` (31), with
MongoDB answering **0** where PostgreSQL answers the whole rent roll: `/data/rentCollectedMTD`
**0 vs 60882.3**, `/data/rentPortionCollected` **0 vs 38902**, `/data/depositPortionCollected`
**0 vs 14600**, `/data/collectionRateMTD` **0 vs 0.9267**. `notTrue`'s MongoDB arms were
`{ f: false }` and `{ f: { isSet: false } }`; an explicit null matches **neither**, and all 90
`FinancialPayment` rows lacked `fromHoldingDeposit`. Measured at the engine level first
(`probe-filter-arms-under-backfill.mjs`): the two engines' arms agreed at **90 and 90** before, and
answered **0 and 90** after.

**Arm D is the release.** PASS and exit 0 **twice**, `compare-two-reports.mjs` stable, **0
undeclared, 0 stale, 0 classes of any kind, 0 differences across 224 comparisons**, and `drift`
naming **0 of 69** MongoDB collections moved by the comparator's reads. Quoted from the dumped
bodies (`arm-d-backfill-and-fix/bodies-occupancy/`), not from a summary:

| route | MongoDB | PostgreSQL |
|---|---|---|
| `GET /admin/reports/occupancy` `totals` | `total 49, occupied 33, vacant 16, occupancyRate 0.6735` | **identical** |
| … `snapshot.buildings` | **5** rows | **5** rows |
| `GET /admin/reports/occupancy-vacancy` | **49** rows | **49** rows |

**49 of 49, with the building-less Unit counted on both engines.** Ticket 77's hold is released in
`scripts/held-routes.json` in this change.

## 5. The lane now declares NOTHING, and that was a missing field too

`expected-differences-admin-reports.json` held exactly five classes, all on
`GET /admin/reports/communication/sms-by-building` — the reverse case, live MongoDB **500** against
the port's **200**, owner-ruled under issue #32 (a) on 2 Dec. **Its cause is this ticket's
subject.** `communication-report.service.ts` runs
`prisma.smsMessage.groupBy({ by: ["buildingId", "status"] })`, and the fixture's single
`SmsMessage` document **lacks `buildingId`** (audit: absent from 1 of 1, with six sibling fields).
With an explicit null there the `groupBy` stops panicking:

| arm | `sms-by-building`, whole fixture |
|---|---|
| A, B (no backfill) | **500** on MongoDB, 200 on PostgreSQL, 5 differences |
| C, D (backfill) | **200 on both**, 0 differences |

The comparator named all five classes `classesStale` itself — the only channel this programme
retires a class from — and they come out in the same change, per `held-routes.json`'s own rule.
**The OWNER RULING is not retired here**: `scripts/owner-ruled-differences.json` still registers
this route and its manager twin under issue #32, because only the owner retires an owner ruling.
Ticket 85 carries the measurement and asks. **The manager mount was not run** and is very likely
fixed the same way — that is ticket 89's, not this change's.

## 6. The fixture is untouched, and that is MEASURED

`cleanup/` carries the proof rather than the promise: the audit re-run against `sukaan_b23_test`
read-only, after everything above, is **identical to main's committed audit on every field and on
all 247 sites, site for site** — 78 ragged (1738 documents) and 169 absent-from-every-document
(6700). Had the backfill run there, those would read **0 and 0** with `fullyPresent` at **487**,
which is exactly what the lane copies report after it. They do not. Every resource this ticket took
is released and each release proved by asking the thing itself: eight ports FREE, nine dbpaths
GONE, `t78_*` databases **6 → 0** read back from `pg_database`.

The backup the shared-fixture step takes first is built and **proved by restore**:
`ejson-backup/` — `BACKUP FAITHFUL`, 2 collections, 0 differing, and two defects found in this
ticket's own tooling on the way (a pass about a run that never happened, and a restore that
silently dropped an empty collection).

## 7. What is NOT done here

- **The shared fixture has not been backfilled.** That waits on the owner's word that
  `sukaan_b23_test` has no readers. The EJSON backup it needs first is **built and proved**
  (`ejson-backup/`) but **not taken**: a backup of the fixture is only worth the minute before the
  write, not an hour earlier.
- **No `isSet` clause has been deleted.** The ticket proposes deleting the 29 that the backfill
  makes redundant; F16 is the measured argument for doing that only after the backfill has landed
  where the clause's data lives, and for **replacing** rather than deleting an arm wherever the
  sibling arm is `false` instead of `null`. `sweep-isset-without-null-arm.mjs` is the gate that
  keeps the two honest.
- **Only two of the sixteen lanes were run.** Response neutrality is proven on one unaffected lane
  and the intended change on one affected lane, which is what the ticket asks; every other lane's
  re-run belongs to the shared-fixture step.
