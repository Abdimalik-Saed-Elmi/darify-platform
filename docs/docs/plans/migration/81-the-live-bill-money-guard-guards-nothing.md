# 81 — `one_live_bill_per_unit_period` guards nothing, and its own checker cannot see that

**This is a production defect on the REFERENCE engine, not a port difference.** It was found by
ticket 79's plant and is recorded as **F14** in `BROKEN-81-CAUSES.md` §8 (that row lands with
PR #63; this ticket owns the fix).

**What is wrong.** `bill-index.ts:52` declares the unique index with
`partialFilterExpression` requiring `isDeleted: false`. **`UtilityBill` has no `isDeleted` field** —
not in `schema.prisma`, not in `schema.postgres.prisma`, and nothing in `apps/api/src` reads or
writes one (the model's own soft-delete marker is `isVoided`). A partial filter that names an
absent field matches **no document**, so the unique index is built over an empty set and enforces
nothing. Measured three ways, each exit 0:

- as declared, a second identical live bill is **ACCEPTED**;
- with the `isDeleted` clause removed, MongoDB refuses it with **E11000**;
- `countLiveBillDuplicates` — which repeats the same `$match` — reports **0 duplicate groups
  where there is 1**.

So two live utility bills can exist for the same unit and period, and the application's own
duplicate check cannot see them. **Duplicate live bills may already exist in production.**

**The second half, which is worse at cutover.** PostgreSQL has **no equivalent guard at all**:
`0001_prisma_baseline.sql` and the Postgres `UtilityBill` model carry only non-unique indexes. So
fixing the MongoDB filter alone leaves the guard absent on the engine the system is migrating to.

## Why its own test never caught it — the root cause (measured 5 Dec, coordinator)

The index has a MongoDB test suite, `src/areas/utility/bill-index.mongo.test.ts`, and it passes. It
can only pass because of **line 53**: the suite's `bill()` helper **writes `isDeleted: false` by
hand onto every planted document**. Prisma can never write that field — `UtilityBill` has no
`isDeleted` in `schema.prisma` or `schema.postgres.prisma`. So the test is green precisely because
it supplies the one field production lacks. **A test fixture that plants a field real data cannot
carry proves nothing about real data**, and here it hid a money guard that guards nothing.

`isVoided` is NOT the same trap, and it matters to say so: it is **required with `@default(false)`
in both schemas**, so every document Prisma writes carries it, and `utility-bill-index-up.ts`
backfills it on legacy documents. `isVoided: false` is therefore the correct live predicate. Only
`isDeleted` is wrong.

**This also means the 28 MongoDB suites matter.** `bill-index.mongo.test.ts` is one of the 28 that
ticket 64's runs skipped under `--no-mongo`. The suites that would expose this class are the ones a
`--no-mongo` run never executes.

### What that changes about the fix

- **The test's `bill()` helper must plant documents shaped the way Prisma writes them** — no
  `isDeleted`. The moment it does, the index's uniqueness test goes RED, because the index guards
  nothing for realistically-shaped documents. **That red is the truth and must not be suppressed**;
  it is the proof this ticket was written for.
- **The counter and the index definition are fixed together in code**, dropping `isDeleted` and
  keeping `isVoided: false`, which turns that red test green honestly. Step 2's production ordering
  is not lost by doing so: `utility-bill-index-up.ts` already **counts first and refuses over an
  existing duplicate** (test at line 181). The danger was never the index definition — it was that
  the counter answered 0, so the up-script's refusal could never fire. Fixing the counter is what
  makes that refusal real.
- **Prove it both ways:** a duplicate planted the way Prisma writes it (no `isDeleted`) gives the
  OLD counter 0 and the NEW counter 1 — that pair of exit codes is the ticket's headline evidence.

## What to build, in this order — the order is the point

1. **Fix the counter first.** `countLiveBillDuplicates` must stop filtering on `isDeleted`, so it
   reports what the collection actually holds. Until this is done every "are there duplicates?"
   answer is 0 by construction, and a count taken before a migration would clear a change it
   should block.
2. **Count production with the corrected counter**, and record the number. A non-zero count is a
   money finding in its own right and needs an owner ruling on what to do with the existing rows
   before any index changes.
3. **Then** drop and rebuild the MongoDB index with a filter over fields that exist (`isVoided`,
   per the model's real soft-delete marker — measure which value the live predicate should use
   rather than assuming).
4. **Then** add the matching partial unique index to PostgreSQL, so the guard survives cutover.
5. A regression test that a second live bill for the same unit and period is refused **on both
   engines**, and a check that no `partialFilterExpression` anywhere names a field absent from its
   model — this defect's whole class.

**Blocked by:** PR #63 (which carries F14's measurement). **Needs an owner ruling** at step 2 if
production holds duplicates.

## Acceptance criteria

- [x] The counter no longer filters on a non-existent field; proven by the three-arm measurement
      re-run, with the clause-free count differing from the old one on planted data - DONE 6 Dec:
      on a duplicate written through `prisma.utilityBill.create`, OLD counter exit **0**, NEW exit
      **1**; the counter now `$match`es the index's own filter. Evidence:
      `docs/docs/findings/T81-live-bill-guard-1206/`
- [ ] Production duplicate count recorded, with the owner's ruling if it is non-zero - OWNER'S
      STEP, not run by the fix. The count is now SAFE to run against production: since F19's fix
      (`BROKEN-81-CAUSES.md` §11) `utility-bill-index-up.ts --count-only` is a pure read (collection
      sha256 identical, proven both ways), it judges bills with no `isVoided` key by their status,
      and it reports how many such legacy bills there are (`withoutIsVoided`) - unmeasured so far
- [ ] MongoDB index rebuilt over fields that exist; a second live bill refused (E11000) - the
      DEFINITION is fixed in code and refuses on a real mongod (suite exit 0, 11/11, including a
      case written through Prisma); the production REBUILD waits on the count above. A database
      already holding the old index makes the up script stop with CONFLICT (86 IndexKeySpecsConflict,
      exit 5), so the old index must be dropped first, deliberately, with
      `utility-bill-index-down.ts --to none`; `--to previous` is the way back (round trip proven)
- [ ] PostgreSQL partial unique index added; a second live bill refused there too - NOT in the
      fix's PR by decision: a schema change on the target engine, to land as its own reviewed change.
      Until it does, PostgreSQL has NO equivalent guard
- [x] A sweep proving no other `partialFilterExpression` names a field its model lacks - DONE
      5 Dec: `apps/api/scripts/m2/prove-partial-filters-name-real-fields.mjs`, proven three ways
      (red on main, green when the registration names a field that exists, red on an unregistered
      site). **The class is narrow: 5 sites, 6 fields checked, exactly 1 absent** - this one. The
      mandate index, which has the same `isActive/isDeleted` shape, is sound. Evidence:
      `docs/docs/findings/M2-partial-filter-gate-1205/`
- [x] That gate flips to GREEN as part of this ticket's fix, and is wired into CI only then - exit
      1 -> **0** on 6 Dec; the `ci.yml` step is added but UNVERIFIED, because GitHub Actions cannot
      start a job on this account (billing)
      (a gate red before its fix is evidence; a red gate in CI teaches people to ignore it)
