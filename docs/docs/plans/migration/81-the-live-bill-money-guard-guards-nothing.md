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

- [ ] The counter no longer filters on a non-existent field; proven by the three-arm measurement
      re-run, with the clause-free count differing from the old one on planted data
- [ ] Production duplicate count recorded, with the owner's ruling if it is non-zero
- [ ] MongoDB index rebuilt over fields that exist; a second live bill refused (E11000)
- [ ] PostgreSQL partial unique index added; a second live bill refused there too
- [x] A sweep proving no other `partialFilterExpression` names a field its model lacks - DONE
      5 Dec: `apps/api/scripts/m2/prove-partial-filters-name-real-fields.mjs`, proven three ways
      (red on main, green when the registration names a field that exists, red on an unregistered
      site). **The class is narrow: 5 sites, 6 fields checked, exactly 1 absent** - this one. The
      mandate index, which has the same `isActive/isDeleted` shape, is sound. Evidence:
      `docs/docs/findings/M2-partial-filter-gate-1205/`
- [ ] That gate flips to GREEN as part of this ticket's fix, and is wired into CI only then
      (a gate red before its fix is evidence; a red gate in CI teaches people to ignore it)
