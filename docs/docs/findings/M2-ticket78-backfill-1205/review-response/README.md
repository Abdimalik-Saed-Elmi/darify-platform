# PR #67's review, answered — what it found, and what each answer measured

Two blocking items, four should-fixes, housekeeping, and the owner's ruling that the normalised
fixture must be a **gate**. Every answer below is a command's own exit code or a committed JSON
reporter's own field.

## 1 (BLOCKING) The F16 gate was not a gate — now wired exactly as the precedent wires one

`src/utils/isset-null-arm-sweep.test.ts`, copying `inline-isset-sweep.test.ts:27`'s shape:
`spawnSync`, the report asserted, the exit code asserted, and **both channels required to agree**.

**No change to `scripts/gate-tasks.json` was needed and none was made** — `test` is already in its
`gateTasks`, `apps/api/vitest.config.ts` includes `src/**/*.test.ts`, and CI runs
`turbo run test --force` (`.github/workflows/ci.yml:272`). That is exactly how ticket 59's sweep
rides into CI, and padding the gate list would have implied a turbo task that does not exist — the
vacuity this repo keeps exemptions for.

The test has **two** arms, because the precedent's one arm is what let finding 2 happen:
`exit 0` on the real tree, and **`exit 1` on a planted offender in both arm forms**.

## 2 (BLOCKING) The sweep was blind to the form written ten lines above the site it protects

`node.elements.filter(ts.isObjectLiteralExpression)` **discards** an array element that is an
`as`-cast — and `nullOrUnsetArms` (`mongo-filters.ts:141`) returns exactly that. The review planted
both forms and only the plain literal was flagged.

Fixed with an `unwrap` over `AsExpression`, `SatisfiesExpression`, `ParenthesizedExpression` and
the legacy `TypeAssertionExpression`, applied at the array element **and** inside both predicates
(an arm can be cast at the element while its value is cast inside it). **And the roots widened**:
the review's own sweep of `apps/api/scripts` found 8 more absence arms there — the comparator's
lane and rules files and two backfills — all with null siblings, no live defect, ungated.

| | before | after |
|---|---|---|
| census | 21 arms, `src` only | **30 arms**, `src` + `scripts` (1157 files) |
| `mongo-filters.ts:141`, the `as`-cast form | **absent** | **present**, null sibling TRUE |
| planted plain literal | flagged | flagged |
| planted `as`-cast | **invisible** | **flagged** |
| real tree | exit 0 | exit 0 |
| planted tree | exit 0 — a false green | **exit 1**, both fields named |

## 3 (should-fix) Which code each arm ran, pinned in the arm's own file

`retake-with-backfill.sh` now writes `HEAD`, its subject, whether the tree was dirty, and for three
files the **sha256, the working blob id and the HEAD blob id** — `git hash-object` on the working
file, never a timestamp and never `git status`, because an mtime moves without content changing and
a same-length edit leaves status silent. Plus one derived line that answers the question a reader
actually has:

```
arm C:  working-blob=2f0a9ccd  HEAD-blob=35630887  notTrue carries a null arm ... : NO
arm D:  working-blob=35630887  HEAD-blob=35630887  notTrue carries a null arm ... : YES
```

**All four arms were re-run** to produce it, the control arms against the pre-fix helper restored
into the tree (which is why arm C's working blob differs from HEAD's).

**And the re-run moved the arms, because the declarations were deleted in between.** This is the
reviewer's finding 7 turned into a measurement:

| arm | plant | backfill | F16 fix | verdict | undeclared |
|---|---|---|---|---|---|
| A | — | — | — | **FAIL** exit 1 | **5**, all `sms-by-building` |
| B | yes | — | — | **FAIL** exit 1 | **25** = 5 `sms` + 20 `occupancy` |
| C | yes | yes | — | **FAIL** exit 1 | **157**, three money routes |
| D | yes | yes | yes | **PASS** exit 0 **twice** | **0**, 224 comparisons, 0 classes |

Arm A is the point: an **unplanted** lane, no backfill, **5 undeclared differences**. An empty
declaration set is simply false on a ragged fixture, which is precisely why it needed a gate and
not a comment.

Arm D's bodies: `/admin/reports/occupancy` `totals {total 49, occupied 33, vacant 16,
occupancyRate 0.6735}` and **5** building rows on both sides; `occupancy-vacancy` **49 rows on
both**; `sms-by-building` **200/200**.

## 4 (should-fix) The arms probe modelled the pre-fix helper — now the helper is imported

`probe-helper-arms-live.ts` imports `notTrue`, `nullOrUnset` and `nullOrUnsetArms` from
`@/utils/mongo-filters` and hands their where-clause to the **real generated Prisma client**. No arm
shape is restated. The judge gained the claim *"the LIVE HELPER matches the SAME rows after the
backfill as before, at every site"*.

**Proved in both directions, which is what makes it a channel and not a formality:**

- with the **pre-fix** helper in the tree (`../standalone-proof-prefix-red-control/`): the claim
  **DOES NOT** hold, the probe reports `FinancialPayment.fromHoldingDeposit 90->0`, **judge exit 1**;
- with the **fixed** helper (`../standalone-proof/`): the claim **HOLDS**, *"THE LIVE HELPER moved
  at: (nowhere — every site matches the same rows)"*, **judge exit 0**, 15 of 15 claims.

The old `.mjs` probe is kept and relabelled as the **historical red control** that models the arms
as they were; the judge's fields are renamed `legacyArmsTheBackfillBROKE_beforeTheF16Fix` so a
reader cannot mistake it for a statement about the helper as it stands.

## 5 (should-fix, before the backup) The backup's index arm was an unrun control

Both proof collections carried `"indexes": []`, so `indexesMade` was 0 while the tool's own comment
claimed a restore without the unique indexes hands back a different database.

`plant-bson-shapes.mjs` now plants **four** indexes, each able to fail differently: a **compound**
(key order and direction must survive), a **unique** (documents are inserted *before* the index is
replayed, so a duplicate would throw), a **partial-filter unique** (its `partialFilterExpression`
is BSON that has to round-trip — and F14 is the live defect that comes from a partial filter nobody
checked), and one on the **empty collection**, the case the first restore dropped entirely.

`prove-ejson-backup.sh` gained step 08, judged separately because `sha256-collections.mjs` hashes
**documents** and an index is not a document. **`INDEXES RESTORED IDENTICALLY`: 4 indexes, 0
collections differing, exit 0** — and the judge exits **2**, never 0, if no index was planted.

## 6 (should-fix) "The audit re-runs first" was true of the driver and of nothing else

`backfill-optional-nulls.mjs:68-75` checked only the verdict and the database name, so a hand-run
against main's committed audit would have passed — and that audit was taken **before a plant**,
which is the ordering defect this ticket's own correction 3 discovered.

Now the audit carries `takenAt`, and **the backfill shells the audit itself** into the path it is
given, so the scope is measured by the process that writes, against the database it writes, after
whatever else has already touched it. `--audit-already-taken` reuses a file and is not a free pass.
Both refusals are run arms of the round trip:

```
07b a STALE audit is REFUSED                 exit 2 (expected 2)
07c an audit with NO takenAt is REFUSED      exit 2 (expected 2)
```

## 7 (housekeeping)

- `C:/dev/t78-evidence` is now **named and released** by `cleanup-ticket-78-resources.sh` (its own
  section, with the megabytes before and the directory asked afterwards). A resource a cleanup does
  not name is a resource a cleanup does not release.
- `held-routes.json` is back to **2-space** indent: the edit is textual now, not a JSON round-trip,
  so the diff against `origin/main` is **1 line added, 6 removed** instead of touching every line.

## The ruling: the normalised fixture is a GATE

`gate-fixture-normalised.mjs`, enforced in `retake-port66-lane.sh`'s `source` step, proved in four
directions, and the shared fixture **normalised**. See `../fixture-gate/` and `../fixture-write/`.

## Not fixed, and not mine: a flaky gate in the precedent I was told to copy

`mongo-filters.test.ts:243` ("NOT_VOIDED_SALE … byte-identical on MongoDB") **times out at 5000 ms**
under CPU contention. It is **not an assertion failure** and **not caused by this branch** —
measured:

| run | result |
|---|---|
| that file alone, twice | **41 of 41 pass**; the test itself takes **967 ms** |
| with `inline-isset-sweep.test.ts` beside it (18.8 s of spawned CPU), 4 attempts | **times out every time** |

Its first dynamic `import("@/services/shop/shop-account.service")` compiles a large module graph;
the very next test does the same import in 913 ms once it is warm. So a **spawn-based sweep test
starves a sibling's cold import** — and the precedent for carrying a sweep into CI is exactly a
spawn-based sweep test. This branch's own gate costs **2.5 s**, not 18.8, so it adds little; but the
shape is a random redding of `main` waiting to happen, and somebody else's test is not this
ticket's to re-time. **Reported, not silently bumped.**
