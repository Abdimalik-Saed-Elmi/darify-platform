# M2 wave 1 — 61 read routes compared, **10 reviewer-free**, 47 for a reviewer

> **NOT A CLAIM — withdrawn under the owner's ruling J, 26 November 2026.** The reports behind
> these 61 routes were written to an untracked `.m2out/` and are not in git, so the counts cannot
> be recomputed or disputed. The declaration files are committed on the lane branches; the reports
> are not. The findings below stand on their own evidence where they cite a file and a line; the
> route counts are withdrawn until the lanes are re-run with their reports committed.

**25 November 2026.** Two workers, 61 of the 452 read routes, **0 unreached**. The headline the
comparator prints is PASS; **the headline that matters under the owner's own unlock is 10.**

> **A declared difference is not a pass.** Somebody decided that difference was acceptable, and that
> is a human verdict again — it goes to a reviewer.

| | `m2-core-admin` | `m2-core-manager` | **total** |
|---|---|---|---|
| routes compared | 34 | 27 | **61** |
| **unreached** | **0** | **0** | **0** |
| **reviewer-free** — identical, 200, records on both sides | 7 | 3 | **10** |
| identical **only because both sides error or are empty** | 3 | 1 | **4** |
| **declared — each needs a reviewer** | 24 | 23 | **47** |
| comparisons made | 503 | 400 | 903 |
| declared differences | 1,834 | 1,044 | 2,878 |

**The four that are identical and prove nothing, named because a count of 14 "identical" would be a
lie:** `global/company/analytics` and `/analytics/:id` answer **501 on both sides**;
`/units/:unitId/reservations` is **empty on both**; `manager/units/:unitId/fee-settings` is a
**matched 500** in 38 of its 42 comparisons, because `ManagementMandate` sits outside the declared
table set. **A fixture reduction, not a port result.**

---

## The two findings that outrank the rest

### 1. A GET route writes, and it makes the comparator non-repeatable

**Verified by the orchestrator, independently of the worker that found it.** In `m2_core_admin_pg`:

```
core_unit_events:  202 rows total,  109 with legacy_id,  93 appended by reads
```

The write sites are real application code — `src/areas/core/unit-history.service.ts:117` and `:242`,
both `db.unitEvent.create(...)`. **On MongoDB the same reads leave the table at 109; on PostgreSQL it
grows to 202.** So a read route mutates unit history, and the rows it appends carry a fresh `cuid()`
and a wall-clock date, which is why that lane had to assert the drift **by row count** rather than
pin its content.

**Two separate problems in one:** a GET that writes is a product defect whatever the database; and a
GET that writes **differently on the two databases** makes every comparison downstream of it depend
on how many times it has been run.

### 2. A route's own `orderBy` sorts on an id column — and the same handler pages

**Found independently by both workers, on different routes.** Under `cuid()` the ids are not the
ObjectIds, so a sort on an id column yields the same members in a different order. Quantified across
one lane's 16 handler files: **2 primary-id-ordered reads, 8 id tie-breaks, 8 paged files, 1 severe
intersection.**

The severe one is `listCompanyUnits`: it orders by `[buildingId, …]` **and takes `skip`/`take`**, so
**page 2 is a different page.** Same 30 members, Hodan first on MongoDB and Waberi first on
PostgreSQL. **Unfixable by data** — it needs a product ruling on what a paged read promises.

## What the plants caught, which is the point of having them

Both lanes planted a value **in a database**, not in the comparator, and asserted it landed by
reading it back **and** by the table's checksum moving:

- `unit.monthly_rent` 350 → 350.01: reddened **6 pointers across 6 routes**, money-tagged; the
  revert returned the checksum to `aa205780…` exactly.
- `lease.rent_amount` 350 → 350.01: reddened **4 pointers across 3 routes** — **and only 1 of the 4
  was tagged MONEY.** The money map was hand-typed and short. It is now **derived from the response
  bodies** (29 pointers, both sides, 0 one-sided). *A rule's reach is a measurement*, and a plant is
  what measured it.

## Three gate defects found by running the gates

1. **A ts-node compile failure was reported as `exit 1`** — indistinguishable from FAIL. The verdict
   is now the report's JSON `verdict` field, and **a missing report is CANNOT ANSWER (2)**, proved by
   pointing a side at a dead port. *It then caught the orchestrator's own error within the hour:* a
   Git-Bash path reached Node as `C:\c\Users\…`, the comparator completed its whole comparison and
   threw writing the report, and **said CANNOT ANSWER instead of claiming a verdict.**
2. **A readiness check asked only whether *something* answered on the port.** A surviving process of
   the worker's own produced a false `M1c FAIL: 28 uncompared, 232 undeclared`. It now asserts each
   side's **database and route count** before comparing.
3. **`keyMatches`'s `*` spanned `/`**, so a class for an array index also claimed every nested id and
   reported **29 classes MOVED on unchanged data**. One lane fixed it; the other **took that fix
   verbatim** and narrowed `#` from one segment to one array *index*, because a one-segment token
   still claimed the synthesised `length`. Proved both ways, and proved it orphans nothing — 155
   classes across both lanes still claim their own names.

## Where the reconciliation stands, and why it stopped half-done

**`m2-core-manager` is merged into `main` (`99ed1456`) and M1c was re-proved on the merged tree:**
exit 0, verdict PASS, lane `m1c`, **6 read routes, 0 uncompared, 142 differences** — its baseline
exactly.

**`m2-core-admin` (`56cb9943`) is NOT merged.** It conflicts with the manager lane on **5 files, 12
hunks** — `run.ts`, `expected-differences-judge.ts`, `serve-aggregate.ts`, `prove-key-matches.ts`,
`prove-m1c-unmoved.sh` — because both lanes edited the shared comparator. **The merge was aborted
rather than resolved blind:** a resolved merge is unverified until both lanes are re-run, and an
unverified merge of two gate implementations is the thing this project refuses.

**What that merge needs, as its own author specified it:** the admin lane's `lane-m2-core-admin.ts`
plan moved into the manager lane's `Lane` record (admin needs no `Principal`), and the admin lane's
`HARNESS_MOUNTS` branch folded into `lane-mounts.ts`. They already agree on `AB_LANE`. **And one
baseline question to settle first: the manager branch also changes `schema.postgres.prisma` and
`0002_raw_ddl…sql`, while the admin lane applied the committed `0002` with the one declared
exception — so the two lanes may not share a schema baseline, and Q3 has since changed `0002` again
on `main`.**

`backup/pre-m2-merge` is tagged at `756a2f63`.

## M2 against its own "done when"

**452 read routes across 100 groups. 61 compared, 391 untouched.** Unreached is 0 **within the 61**,
which is the honest reading of the coverage rule; it is not 0 across the inventory and was never
going to be in one evening on a machine that holds 2–3 workers.
