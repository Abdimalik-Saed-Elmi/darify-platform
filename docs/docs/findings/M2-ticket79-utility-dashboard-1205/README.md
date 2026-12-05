# Ticket 79 — `/api/v1/utility/dashboard`: a real actor, planted bills, and the 500 nobody had seen

**The ruling this answers** (owner, 5 December 2026, `RUN.md` §4): this hold is released by
**exercising** the route, not by a green comparison of two empty lists.

It was two empty lists. `lane-m2-utility-billing.ts` carried a declared reduction — the fixture holds
no `UTILITY_ADMIN` user and none with a `utilityCompanyId`, so `resolveUtilityContext` refused every
utility-portal request and what the lane compared was the **403**, on both sides — and a declared
premise: the fixture holds **0 `UtilityBill`** rows. Behind both, `utilityBillPeriodWhere` held an
inline `{ billingPeriodStart: { isSet: false } }`, a **MongoDB-only** operator, and a real
`UTILITY_ADMIN` asking for `periodMode=month` got **500** from PostgreSQL.

Every figure below is a command's own output or a committed JSON reporter's own field. Nothing is
grepped from prose.

## 1. The red control, taken FIRST, before any code changed

`red/` — the planted actor, the planted bills, and `curl` against the two harness sides
(`red/harness-identities.txt`: MongoDB 8.2.5 `m2_utb_mongo` on 27441, PostgreSQL 16.16
`t79_utility_pg`, each read back from its own live connection).

| request | MongoDB | PostgreSQL |
| --- | --- | --- |
| `?periodMode=all` | **200** | **200** |
| `?periodMode=month` | **200** | **500** |
| `?periodMode=month&month=2026-12` | **200** | **500** |

`periodMode=all` passing on both sides is not luck and it is the control: `allTime` makes
`billPeriodFilter` the empty object, so `utilityBillPeriodWhere` is **not called** on that path. The
defect is exactly the period filter.

The PostgreSQL body is `{"success":false,"error":"Failed to load dashboard"}`; the error itself is in
`red/postgres-harness-error-findMany.txt` and `red/postgres-harness-error-groupBy.txt`:

```
PrismaClientValidationError:
Invalid `prisma.utilityBill.findMany()` invocation in
  .../src/controller/utility/UtilityPortalController.ts:227:26
  ...
                        isSet: false
  ...
Unknown argument `isSet`. Available options are marked with ?.
```

and the same again at `:236` for `prisma.utilityBill.groupBy()`. **Two of the three reads that use
the filter throw**; the third is the per-provider `groupBy` in the same handler.

**And the comparator said it itself** (`red-comparator/comparator-report-run1.json`), which is the
control that matters, because the comparator is the channel this programme takes verdicts from:
verdict **FAIL**, exit **1**, **54 undeclared differences**, and **six status disagreements, every
one of them `200 vs 500` on `GET /api/v1/utility/dashboard`** — `periodMode=month`,
`month=2026-12`, `month=2026-11`, `month=2026-09`, `year=2026` and the custom window.

## 2. The actor: how it is provisioned and scoped

`plant.json`, written by `scripts/m2/plant-utility-actor-and-bills.mjs`, run as the retake's new
`plant` step **between `source` and `pgdb`**, so `fixture-lane.ts` carries it into **both** compared
sides like every other fixture row. It writes `M2_LANE_MONGO_SRC_DB` on `M2_LANE_MONGO_URI` — **the
lane's own copy only**. It reads no `M2_SOURCE_*` variable, so it cannot reach `sukaan_b23_test`.

> **A programme-wide note, not this ticket's to fix** (PR #63's review): "cannot reach the shared
> fixture" currently rests on **not reading** `M2_SOURCE_MONGO_URI` / `M2_SOURCE_MONGO_DB`, and the
> retake **exports both into this process's environment**. The plant's own guards — 0 `UtilityBill`,
> 0 `UtilityCustomer`, 0 `UTILITY_ADMIN` — are all true of `sukaan_b23_test` as well, so they would
> not stop it either. **Ticket 68's plant has exactly the same property.** What is missing is a
> positive refusal: a plant should refuse to write port **27017** or a database named
> `sukaan_b23_test`, whatever URI it is handed. That belongs in one programme-wide change across every
> plant, not in this PR, and it is recorded here so it is not discovered a third time.

- **One `User`**, cloned from the fixture's own `ADMIN` row (`ahmed@gmail.com`) so every required
  column is a value the fixture already holds, then changed to: `_id 6b79000000000000000079a1`,
  `email t79-utility-admin@sukaan.invalid`, `role UTILITY_ADMIN`, `isActive true`,
  `isDeleted false` — the four things `resolveUtilityContext` requires.
- **Scoped to ONE provider**: `utilityCompanyId` = `6afd5936cb73743928a01e21`
  (*Hamar Homes Electricity*, in-house, `parentCompanyId 6afd5935cb73743928a01de2`), asserted to be
  the clone source ADMIN's own `companyId` — the dashboard reads
  `countOccupiedUnits(ctx.parentCompanyId)`, so an actor in another Company would scope the whole
  answer to nothing.
- **`utilityCompanyIds` HOLDS THAT SAME ID**, and that is load-bearing, not tidiness.
  `resolveUtilityContext` backfills the array with a `prisma.user.update` when the primary id is
  missing from it — **a write on a GET**. The plant asserts the array already contains it, so the
  branch is never entered and the retake's `drift` step can mean something. (This is how F15 was
  found; see §6.)
- **ONE provider, not all three, on purpose**: the dashboard's `companies` read is
  `orderBy: [{ type: "asc" }, { name: "asc" }]` — an enum order and a text collation over the
  assigned set, which is the declared-sort-semantics class held under tickets 57/63/64. With one
  assigned provider that read has nothing to order, so this ticket proves the period filter and does
  not re-open a sort question held elsewhere.
- The `_id`s are **fixed**, not fresh `ObjectId`s (ticket 69's measured lesson): two from-nothing
  builds must be comparable by `compare-two-reports.mjs`, which compares every request's URL pair.
  The `6b79` prefix sorts after every fixture id (`6afd59…`).

**What the actor changes about which code paths are reached, which is the whole point of it.** With
the 403 the request died inside `resolveUtilityContext` and **nothing below it ran**. With the actor
the handler runs `utilityDashboardQuerySchema`, `companyTimeZone`,
`resolveRentCollectionDateRange`, **`utilityBillPeriodWhere` and its three reads** (`findMany` with
`orderBy createdAt desc take 10`, the aggregate `groupBy` on status, and a second `groupBy` per
provider card), `listAssignedUtilityCompanies`, `resolveAllAssignedBuildingIds`,
`countOccupiedUnits`, `providerUsage` and `foldBillStats` — and compares the money each of them
folds. The 403-only comparison is precisely what hid the defect, and it is kept as a second arm,
unchanged, so the refusal is still proven too.

## 3. The planted bills, and why they make the filter decide something

Six `UtilityBill` rows on the assigned provider, plus the one `UtilityCustomer` that
`UtilityBill.utilityCustomerId` requires (it is **not** nullable). `tenantId` is left **absent**, so
the planted bills belong to no Tenant and the two `tenant/utility-bills` routes keep comparing the
empty answer they compared before.

| bill | `billingPeriodStart` | `issueDate` | status | in the 2026-12 window? |
| --- | --- | --- | --- | --- |
| T79-0001 | 2026-12-05 | 2026-12-06 | DRAFT | **yes** — arm 1 |
| T79-0002 | 2026-12-20 | 2026-12-21 | SENT | **yes** — arm 1 |
| T79-0003 | 2026-11-10 | 2026-12-10 | DRAFT | **no** — period outside, and arm 2 needs the period unset |
| T79-0004 | **KEY ABSENT** | 2026-12-15 | PAID | **yes** — arm 2 |
| T79-0005 | **KEY ABSENT** | 2026-10-15 | PAID | **no** — arm 2 is an AND, and `issueDate` is outside |
| T79-0006 | **EXPLICIT `null`** | 2026-12-18 | SENT | **yes** — arm 2 |

T79-0004 and T79-0005 carry the **pre-backfill missing-field shape** — the key absent, which is what
the legacy Mongoose writers left and what ticket 78's backfill will normalise. T79-0006 carries an
**explicit `null`** beside them, so the fixture holds **both** states of the one field and the run
tells them apart instead of assuming they behave alike. Asserted with the raw driver, which is the
only thing that can tell them apart (a Prisma read returns `null` for both):
`billingPeriodStartStates: { absentKey: 2, explicitNull: 1, dated: 3, total: 6 }`.

`createdAt` is **distinct on every row**. `recentBills` is `orderBy: { createdAt: "desc" }, take: 10`
— a paged read, and ticket 72's lesson is that a paged read with a tied key returns different rows in
the same slot on the two engines. Distinct timestamps make it a **total** order, and six rows under a
take of 10 means **no planted row can be paged out** of the compared body.

Money: every `Float` is a whole number, so no figure depends on a float round-trip. The money gate
(`assert-money-verdicts.mjs`) passed in every run: every `Float` this lane carries has a verdict and
none is transformed.

### MongoDB's own answer, measured — and why deleting the clause would have been wrong

> **Read §12 for the figure that counts.** The table immediately below was taken with **raw-driver**
> predicates (`$or`/`$exists`, `$eq: null`) standing in for the Prisma forms, which measures MongoDB's
> query language and **not** Prisma's compilation of `{ field: null }` — and Prisma's compilation is
> what the claim is about. PR #63's review caught that. §12 measures the real exported function
> through the real client on both engines; it agrees, and it is the citable one. This table is kept
> because the plant computes it as a self-check, and a figure that was quoted should stay visible
> beside the measurement that replaced it.

The plant asks MongoDB the two arms directly and records what it says
(`plant.json`, `mongoOwnAnswerForTheWindow`, window `2026-12-01T00:00:00Z … 2026-12-31T23:59:59.999Z`):

| arm | MongoDB answers |
| --- | --- |
| `billingPeriodStart` in the window | `[T79-0001, T79-0002]` |
| unset-or-null **with** the `isSet` arm | `[T79-0004, T79-0006]` |
| **explicit `null` only** (no `isSet`) | `[T79-0006]` |

So on MongoDB the window holds **four** bills with the clause and **three** without it: **T79-0004,
the row whose key is absent, falls out.** Ticket 79's own text proposed deleting the clause; **the
measurement refuses that until ticket 78's backfill lands.** See §5.

## 4. The fix: the clause moved behind the measured seam, it was not deleted

`utils/mongo-filters.ts` already exists for exactly this and is the convention ticket 59 established:
`nullOrUnsetArms(field, model)` returns **both** arms on MongoDB — `isSet` included, so MongoDB's
answer is byte-for-byte what it was — and on PostgreSQL the **one arm measured** to mean the same
thing for that **column**. An unmeasured column makes the helper **throw** rather than guess.

So `UtilityBill.billingPeriodStart` had to be measured first, and it is the one column in that table
that **cannot** be measured on the shared fixture, because `sukaan_b23_test` holds 0 `UtilityBill`
rows. It was measured on the lane copy **with the plant in it** —
`scripts/m2/measure-isset-fields.mjs --only=UtilityBill.billingPeriodStart`, exit **0**:

```
CLEAN  UtilityBill.billingPeriodStart (null)
       source={"documents":6,"set":3,"ABSENT":2,"NULL":1}
       t79_utility_pg={"set -> set":3,"ABSENT -> NULL":2,"NULL -> NULL":1}
```

(`measure/isset-utilitybill-billing-period-start.json`.) So on PostgreSQL
`{ billingPeriodStart: null }` alone is exactly "null or missing" for this column, and the four
places the convention requires were all updated: the measured table
(`ABSENT_BECAME_ON_POSTGRES`), the call-site pin (`NULL_COLUMNS` in `mongo-filters.test.ts`), the
measurement script's own field list, and the inline-`isSet` sweep count — `sweep-inline-isset.mjs`
agreed on **7** sites before and **6** after, all three search shapes agreeing, exit 0 both times,
with `controller/utility/UtilityPortalController.ts:162` the site that left the list.

## 5. This release does NOT wait on ticket 78, and does not pre-empt it

Ticket 78's backfill is **not built** — PR #60 landed the two ticket *documents* and nothing else
(`git show --stat 8e8ec8ad`: two `.md` files, 116 insertions). F11's row in `BROKEN-81-CAUSES.md`
says ticket 78 "landed on main in PR #60", and that wording is about the ticket, not the backfill;
worth correcting when 78 is actually built.

The brief for this ticket said to stop at the plant if the clause could not be deleted safely. It
did not need deleting: the seam makes the route correct on **both** engines **now**, while keeping
MongoDB's answer unchanged — which is strictly what ticket 78 will later make unnecessary. When 78's
backfill writes an explicit `null` into every absent optional field, no document is in the absent
state, `{ billingPeriodStart: null }` alone is right on both engines, and this becomes the one-line
deletion ticket 79 described. Nothing here blocks that, and nothing here assumes it.

## 6. Two defects the plant found that are NOT this route's

Recorded in `docs/docs/findings/BROKEN-81-CAUSES.md` §8 as **F14** and **F15**, each with its own
measurement — and **each now owned by a ticket on main**, because a second defect needs an owner and
not a row in a causes file (coordinator, 5 December 2026):

- **F14 → ticket 81**, `docs/docs/plans/migration/81-the-live-bill-money-guard-guards-nothing.md`
- **F15's open half → ticket 82**,
  `docs/docs/plans/migration/82-a-get-wrote-a-join-row-the-drift-gate-cannot-see.md` — the loader
  half is this PR's, and it is done

- **F14** — `one_live_bill_per_unit_period`, the unique index meant to refuse a second live bill for
  the same unit and period, **refuses nothing**: its `partialFilterExpression` requires
  `isDeleted: false` and `UtilityBill` **has no `isDeleted` field**, so on MongoDB the filter matches
  no document. The duplicate-detection aggregation beside it carries the same clause and so reports
  no duplicates whatever the data. Three arms, agreeing, exit 0:
  `measure/f14-live-bill-index.json`. **Open, owned by ticket 81**, which carries the remediation
  order that is the substance of it: repair `countLiveBillDuplicates` **first** (it repeats the same
  absent-field `$match`, so a pre-migration duplicate count taken through it would clear a change it
  should block), then count production — a non-zero count needs an owner ruling — then rebuild the
  MongoDB index over fields that exist, then add the PostgreSQL partial unique index, because that
  engine has **no equivalent guard at all** today (verified here: `0001_prisma_baseline.sql` gives
  `utility_bill` one unique index, `utility_bill_legacy_id_key`, plus six non-unique ones), so
  repairing the MongoDB filter alone leaves the guard absent on the target engine.
- **F15** — `fixture-lane.ts` silently **dropped every MongoDB scalar list that became a join
  table** (`LINK_LISTS`: `User.utilityCompanyIds`, `UtilityCompany.assignedBuildingIds`,
  `PromoCode.companyIds`), because its field list comes from the **PostgreSQL** DMMF's scalars and
  those fields are relations there. No fixture had ever held a row that used one — the lane's
  opaque-ids note records the very measurement that hid it. The first lane run with the plant
  reported `utilityCompanyIds` as **length 1 on MongoDB against length 0 on PostgreSQL** on three
  admin routes, and a rebuild from nothing left the join table at **0 rows** after the load and
  before any request. Then **one `GET /api/v1/utility/dashboard` wrote the missing row**
  (`measure/f15-a-get-wrote-a-row.txt`: 0 → 200 → 1, with `user.updated_at` unchanged), which is a
  read route writing in the one place the drift gate is blind: the write lands in a join table
  outside the lane's model set and never stamps `@updatedAt`. **The loader half is FIXED here** and
  had to be — without it this lane's green would have been bought by the previous failing run's own
  write. The application's translation extension was measured separately and is **not** at fault
  (`measure/f15-postgres.json`). **The read-that-writes half and the gate blindness are open and
  owned by ticket 82** — the drift probe covering the lane models' join tables (derived from the
  DMMF, proven with a planted join-table write), whether `resolveUtilityContext` may heal on a GET at
  all, and the sweep for every other scalar-list-became-a-relation field.

## 7. The two from-nothing runs

`run1/` and `run2/`. Each is the WHOLE driver on a dbpath that did not exist, with the new `plant`
step in the default sequence:

```
bash apps/api/scripts/m2/retake-utility-billing.sh <out>
# steps: mongod replset dropdbs source plant pgdb ddl lane serve compare compare2 drift stop
```

on ticket 79's own resources, set through the retake's new environment overrides (unset, every value
is the lane's committed one and the run is the run it was):

```
T79_MONGO_PORT=27441  T79_REPLSET=t79utb  T79_DBPATH=C:/dev/t79-dbs/mongo
T79_PG_DB=t79_utility_pg  T79_HARNESS_MONGO_PORT=4861  T79_HARNESS_PG_PORT=4862
```

| | run 1 | run 2 |
| --- | --- | --- |
| `RETAKE-UTILITY-BILLING` exit code | **0** | **0** |
| comparator run 1: report `verdict` / exit code | **PASS / 0** | **PASS / 0** |
| comparator run 2: report `verdict` / exit code | **PASS / 0** | **PASS / 0** |
| comparisons | 89 | 89 |
| undeclared / stale / changed / classes moved | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |
| stale normalisation rules | 0 | 0 |
| coverage | PASS (0 route with no comparison, 0 plan for a route not served) | same |
| load 1 vs load 2, in PostgreSQL | row counts AND sha256 over `to_jsonb(row)` byte-identical | same |
| drift (did the reads write?) | PostgreSQL `cmp` exit 0; **MongoDB 0 of 15 collections moved** | same |
| money | `comparedExactly: true`, `epsilonUsed: false` | same |

`run?/retake-stdout.txt` is the driver's own stdout; `run?/comparator-report-run?.json` are the
reports; `run?/11-stability.txt` is `compare-two-reports.mjs`; `run?/reads-wrote-nothing.txt` is the
drift step. The verdict is the **exit code and the report's own `verdict` field, asserted to agree**
by the driver — a disagreement is `CANNOT-ANSWER`, exit 2, not a question.

**The drift step passing is itself part of the F15 story.** Before the loader fix, the first dashboard
GET wrote a join row; now it writes nothing, and the probe says so for all 15 collections and for
every PostgreSQL table of the model set.

### The dashboard's seven requests, and the 403 arm kept beside them

From `run1/comparator-report-run1.json` (`perRequest`), 0 differences on every one:

| request | statuses |
| --- | --- |
| `utility (ADMIN user as UTILITY_ADMIN): dashboard` — the refusal arm, unchanged | **403 / 403** |
| `periodMode=all` (the control: the filter is not reached) | **200 / 200** |
| `periodMode=month` (the frozen clock's business month) — **the defect's own request** | **200 / 200** |
| `periodMode=month&month=2026-12` | **200 / 200** |
| `periodMode=month&month=2026-11` | **200 / 200** |
| `periodMode=month&month=2026-09` | **200 / 200** |
| `periodMode=year&year=2026` | **200 / 200** |
| `periodMode=custom&dateFrom=2026-12-01&dateTo=2026-12-16` | **200 / 200** |

### The planted bills IN the compared bodies, on both engines

`bodies/planted-bills-in-the-compared-bodies.txt`, captured from the live run-2 harness before its
stop step, with the full JSON of all fourteen responses beside it. Each cell is **mongo / postgres**:

| request | status | `aggregate.totalBills` | `recentBills` (body order) |
| --- | --- | --- | --- |
| `periodMode=all` | 200/200 | **6 / 6** | T79-0006, -0005, -0004, -0003, -0002, -0001 |
| `periodMode=month` | 200/200 | **4 / 4** | T79-0006, -0004, -0002, -0001 |
| `month=2026-12` | 200/200 | **4 / 4** | T79-0006, -0004, -0002, -0001 |
| `month=2026-11` | 200/200 | **1 / 1** | T79-0003 |
| `month=2026-09` | 200/200 | **0 / 0** | (none) |
| `year=2026` | 200/200 | **6 / 6** | all six |
| custom `2026-12-01…16` | 200/200 | **2 / 2** | T79-0004, -0001 |

The membership **moves with the window**, identically on both engines, and each row is a different
thing proven:

- `all` — the whole handler over all six rows, with the filter out of the way;
- `month` — **four**, and the four are the two whose period is inside, the one whose
  `billingPeriodStart` **key is absent**, and the one whose value is an **explicit null**. A
  missing-field arm that matched nothing on one engine would make this read **3 against 4**. It reads
  the same on both;
- `month=2026-11` — T79-0003 **alone**: the row that was out of 2026-12 is in here, so the filter is
  not a constant;
- `month=2026-09` — **nothing**, with the actor and the rows both present: the empty fold a
  403-only comparison could never tell apart from a refusal;
- custom `2026-12-01…16` — **two**: the cut falls between the planted rows, keeping the absent-key
  bill issued on the 15th and dropping the explicit-null one issued on the 18th and the one whose
  period starts on the 20th. The sharpest test of the second arm.

**And the ids prove they are the SAME bills, not merely the same count.** The 20 `resolve-id` rules
this change adds were **derived** by `scripts/m2/derive-resolve-id-rules.mjs` from the undeclared run
(this lane's rule: a `resolve-id` rule is never written by hand), and the derivation reports **0
(route, pointer) groups that are NOT id spellings**. `/data/recentBills/[]/id` resolves on **all 23**
of its ids — every PostgreSQL id's `legacy_id` IS the MongoDB id beside it — so the planted rows are
in the compared body on both engines, in the same slots, and a route answering with the wrong
record's id would still be a difference. `derived-rules.txt` is the derivation's own output.

## 8. The unit gates

`unit-tests-vitest.json` — `vitest run` over the three suites this change touches, exit **0**,
reporter `"success": true`, **70 of 70**:

- `mongo-filters.test.ts` — the new `UtilityBill.billingPeriodStart` row in `NULL_COLUMNS` (one arm
  on PostgreSQL, `isSet` nowhere), and the **call-site pin**: the set of
  `nullOrUnset*`/`notTrue`/`notCancelled` calls in `src` is now exactly 41, with
  `controller/utility/UtilityPortalController.ts nullOrUnsetArms("billingPeriodStart", "UtilityBill")`
  among them — so this site cannot silently go back to naming no model;
- `inline-isset-sweep.test.ts` — `EXPECTED_SITES` **7 → 6**, all three search shapes agreeing;
- `postgres-translated-fields.test.ts` — unchanged and still green beside the loader's new use of
  `LINK_LISTS`.

## 9. What this change does NOT prove, stated plainly

- **It predates ticket 64's collation DDL — and that was checked, not assumed.** PR #61 adds
  `0003_text_collation_is_code_unit.sql` (`COLLATE "C"` on 1280 text columns), applied by
  `apply-raw-ddl.js`, which is the retake's own `ddl` step; both runs here were taken before that
  migration exists. PR #63's review was asked whether this evidence survives it, and **it does**:
  this lane's two declared `sort-array` rules are over `orderBy [type asc, name asc]`, and the
  fixture's three `UtilityCompany` rows have **distinct `type`s**, so `name` never decides the order
  and the declared difference is **pure enum-declaration order**, which `0003` does not touch.
  Nothing in this ticket's route depends on text comparison either — the period filter is dates, and
  the actor is scoped to **one** provider precisely so that read has nothing to order.
  **Decision (coordinator, 5 December 2026): this lane is NOT re-run before the merge; it goes into
  the ordinary post-#61 regression wave.** The dependency is recorded here so the wave knows why.
- **It does not prove ticket 78.** The seam makes the route right on both engines today; the
  backfill is still unbuilt and still the thing that will make the clause a one-line deletion.
- **It does not fix F14, or F15's read-that-writes half.** Both are recorded with their measurements
  and left open on purpose; see §6.

## 10. The plant runs by default — the ruling, and a precedent this deliberately does NOT follow

**Ruled correct by the coordinator, 5 December 2026**, and agreed by PR #63's fresh-context review:
`UtilityBill` is empty in `sukaan_b23_test`, so **without the plant this route is unprovable and this
release is unreproducible from the committed lane**. The plant is therefore in the driver's
**default** step list, not behind an opt-in.

**And it is a divergence from ticket 68/69's precedent, stated rather than implied.** Those plants
are **not** retake steps — `plant-building-less-unit.mjs` is invoked by a wrapper, outside the
driver's step sequence, with its ticket-69 arm behind the `T69_PLANT_OWNERSHIP=1` environment
variable. This ticket does the opposite on purpose: an opt-in plant is exactly how a route gets
compared without being exercised.

What makes default-on safe is that the plant is **loud in five independent places**, so no run can
carry it without saying so: `plant` appears in `STEPS`; the driver prints a `say` line naming the
planted actor, the bill count and the customer; `04b-plant.json` is written per run; every planted
row carries a `T79-` identifier or a `6b79…` id; and the comparator's own report records
`startingPoint` `UtilityBill: 6`.

**But loud is not the same as required**, and the first version of this change confused the two —
see §11.

## 11. The answer arm was silently OPTIONAL, and that was the ticket's own defect, latent

Found by PR #63's fresh-context review, and it is the most important correction to this change.

`lane-m2-utility-billing.ts` gated the whole answer arm on `if (utilityAdmin) { … }`. The driver takes
a **step list**, so

```
bash apps/api/scripts/m2/retake-utility-billing.sh out \
  mongod replset dropdbs source pgdb ddl lane serve compare compare2 drift stop
```

— the default sequence **with `plant` left out** — produced a complete, green report: **verdict PASS,
exit 0, 82 comparisons, and `/api/v1/utility/dashboard` compared as a 403 on both sides over an empty
`UtilityBill` collection.** That report counts toward COVERED, **for the very route whose hold this
change removes** on the ground that a 403-only comparison is not proof of it. It is the **F9 failure
shape**: coverage claimed on proof that never exercised the route. A latent path to the defect a
ticket exists to kill is that defect.

So the plan now **fails loud**, in three places, each naming what is missing and what to run:

1. no active, undeleted `UTILITY_ADMIN` carrying a `utilityCompanyId` → **throw**, naming the `plant`
   step and the owner's ruling;
2. no `UtilityBill` rows → **throw**, because a green comparison would then be two empty lists;
3. the answer arm's size is **pinned** (`ANSWER_ARM_REQUESTS = 7`, counted from what was actually
   planned), and at least one of its requests must be one that **reaches the filter** —
   `periodMode=all` does not, so an arm reduced to that request alone is refused by name. (1) and (2)
   stop a *build* with no plant; (3) stops an *edit* that drops the requests.

### Proved both ways

`fail-loud/` and `run3/` — the same driver, the same resources, two builds each from a dbpath that
did not exist:

| build | step list | `RETAKE-UTILITY-BILLING` exit | comparator | report written |
| --- | --- | --- | --- | --- |
| **plant-less** | `mongod replset dropdbs source pgdb ddl lane serve compare` | **2** (`CANNOT-ANSWER`) | exit **2**, and its own JSON says `"verdict": "CANNOT ANSWER"` | **none** |
| **default, with `plant`** | the driver's whole default sequence | **0** (`RETAKE_EXIT_RUN3=0`) | **PASS / 0 twice**, 89 comparisons | both |

The green half is `run3/`, a third from-nothing build taken with the fail-loud guard in place:
`RETAKE-UTILITY-BILLING-PASS`, exit **0**, both comparator runs **PASS with exit 0**, 89 comparisons,
`stable: both runs verdict=PASS ... every request's URLs and statuses identical`, drift clean. All
**eight** dashboard comparisons report **0 differences** — the one 403/403 refusal and the seven
200/200 answers — and the report's own `startingPoint` records `"UtilityBill": 6` on **both** sides,
which is the plant visible in the verdict artefact itself.

**The plant-less build before this fix:** `RETAKE-UTILITY-BILLING-PASS`, exit **0**, a committed
report with verdict **PASS** and **82 comparisons**, the dashboard 403/403. **After:** it cannot
produce a report at all. The message it stops on is the whole point of the fix, so it is quoted
rather than summarised (`fail-loud/plant-less-retake-stdout.txt`):

```
AB-COMPARATOR CANNOT ANSWER: the comparator itself threw: Error: m2-utility-billing: THE PLANTED
UTILITY_ADMIN IS MISSING, so /api/v1/utility/dashboard would be compared as a 403 on both sides and
this lane would report PASS on a build that never exercised the route - which is exactly what ticket
79 exists to stop (RUN.md section 4, the owner's ruling of 5 December 2026). Run the retake's `plant`
step (scripts/m2/plant-utility-actor-and-bills.mjs) before `lane`: it is in the driver's DEFAULT step
list, so this means a step list was given WITHOUT `plant`. ...
    at Object.plan (.../lane-m2-utility-billing.ts:188:13)
RETAKE-UTILITY-BILLING-CANNOT-ANSWER: comparator run 1 produced NO report, so exit 2 is not a verdict
```

**Exit 2, not 1, and that is the right code**: the lane cannot *answer* about this route, which is a
different thing from answering FAIL — and `RETAKE_EXIT_NOPLANT=2` was captured by the shell that ran
it, not read from the prose. The driver's own rule does the rest: no report means exit 2 is not a
verdict, so there is nothing for COVERED to count.

## 12. The 4-vs-3 figure, measured through PRISMA — the last asserted premise closed

PR #63's review was right that the figure the fix rests on had been taken the wrong way. The claim is
about **Prisma's compilation**, not about MongoDB's query language: *a Prisma filter
`{ billingPeriodStart: null }` compiles to `$eq: null` on MongoDB and does NOT match a document whose
field is ABSENT.* The plant computed its self-check with hand-written raw-driver predicates
(`$or: [{f: null}, {f: {$exists: false}}]`, `{$eq: null, $type: "null"}`), and the Prisma premise
itself was asserted in a code comment and measured only in ticket 69's evidence **for a different
column**.

`scripts/m2/measure-utility-bill-period-where.ts` closes it. It **imports the real exported
`utilityBillPeriodWhere`** — the function is exported for this and nothing in `src` imports it — and
counts through `prisma.utilityBill.count` on the application's own client. Arm **B** is not retyped
either: it is the object arm A returned with **exactly one element spliced out** of the inner `OR`
(the script refuses to continue unless it removes exactly one), which is precisely the surgical
deletion ticket 79's own text proposed. Both arms exit **0** and report `"verdict": "AS CLAIMED"`.

| through Prisma, over the plant's 6 bills, window `2026-11-30T21:00Z … 2026-12-31T20:59:59.999Z` | MongoDB | PostgreSQL |
| --- | --- | --- |
| **A** — `utilityBillPeriodWhere` exactly as shipped | **4** | **4** |
| **B** — the same object with the one `isSet` arm spliced out | **3** | n/a: the seam emits one arm here, which *is* the fix |
| **C** — bare `{ billingPeriodStart: null }` | **1** (the explicit null **only**) | **3** (all three NULL rows) |
| **C** — bare `{ billingPeriodStart: { isSet: false } }` | **2** (the two **absent** keys) | not asked: the operator does not exist there, which is the defect |

`measure/prisma-period-where-mongo.json`, `measure/prisma-period-where-postgres.json`.

**Three things are now measured rather than asserted**, and the symmetry is the whole argument:

1. **A is 4 on both engines.** That equality is the fix.
2. **B is 3 on MongoDB.** Deleting the arm before ticket 78's backfill would silently drop T79-0004 —
   a real bill — from the dashboard's own counts and from `recentBills`.
3. **C is the premise itself, on this column, through Prisma**: `{ null }` matches **1** on MongoDB
   and **3** on PostgreSQL, while `{ isSet: false }` matches **2** on MongoDB. One arm is right on
   PostgreSQL *because* absent became NULL there; two are right on MongoDB *because* `{ null }` does
   not reach an absent key. That is exactly what the measured
   `ABSENT_BECAME_ON_POSTGRES` entry asserts, now confirmed from the other direction.
