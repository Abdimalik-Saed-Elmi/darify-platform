# A partial unique index cannot back a foreign key — one of the 18 is untranslatable as written

**25 November 2026, M1b.** Found by **running `0002_raw_ddl_prisma_cannot_express.sql` against a real
PostgreSQL 16.16 for the first time.** The file had been generated, reviewed and committed; it had
never been executed. This is what executing it said.

**Nothing has been changed. The decision below is the owner's.**

---

## What happened

`0001_prisma_baseline.sql` applied **exit 0, zero errors, 149 tables** — the first time the
translated schema has ever reached a database.

`0002_raw_ddl_prisma_cannot_express.sql` **failed, and not in a way that can be worked around:**

```
DROP INDEX "subscription_feature_definition_feature_key_key";
ERROR:  cannot drop index "subscription_feature_definition_feature_key_key"
        because other objects depend on it
DETAIL:  constraint subscription_plan_feature_feature_key_fkey
         on table subscription_plan_feature depends on index ...
```

**The rule behind it:** a foreign key needs a *total* unique index on the referenced column.
PostgreSQL will not accept a **partial** one — `WHERE is_deleted = false` — as the thing a foreign
key points at. So the soft-delete pattern and the foreign key are in direct conflict on this column.

**The reference is not through `id`:** `SubscriptionPlanFeature.featureKey` →
`SubscriptionFeatureDefinition.featureKey`. That is the same non-`_id` reference that produced 45
false orphans in the orphan count until the aggregation was corrected — **the one relation in 225
that does not point at a primary key keeps costing us, and both costs were only visible on a real
run.**

## The decision, and it is one of two

1. **The `@unique` on `featureKey` stays total**, and that column is excluded from the 18 partial
   unique indexes. Uniqueness is then enforced across deleted rows too, so a deleted
   `SubscriptionFeatureDefinition` keeps its key reserved — which is exactly the class of bug the
   partial index was adopted to remove, accepted here in one place.
2. **The foreign key goes**, and `SubscriptionPlanFeature.featureKey` becomes an unenforced
   reference. That trades a real constraint for the soft-delete pattern, and it removes one of the
   225 foreign keys that P3's whole value rests on.

**Neither is free, and the count changes either way: 18 partial unique indexes becomes 17, or 225
foreign keys becomes 224.** Whichever is taken, the number in `ADR-055` and ticket 17 moves with it,
and the ticket that records it should say which of the two was chosen and why.

## Two further findings from the same run, and both are gate-shaped

**1. The file is one `BEGIN … COMMIT`, so one bad statement reverts all 230 lines.** The failing
`DROP INDEX` rolled back everything: **0 of 18 partial unique indexes and 0 of 6 CHECK constraints
landed**, and 22 of the 23 error lines were collateral. With only those two lines commented out in a
*copy* — the committed file untouched — it applies **exit 0: 17/18 partial indexes, 6/6 CHECKs, 4/4
`UNIQUE (id, company_id)` parents, 8/8 composite scope keys.** So the generated DDL is 99% sound and
reads as 0% sound, which is the worst way for a file to be wrong.

**2. `psql -f <file>` exits 0 while printing `ROLLBACK`, unless `ON_ERROR_STOP=1` is passed.**
A CI step applying SQL that way **reports success on a total no-op**. This is the same fault family
as `turbo run type-check` exiting 0 with both applications skipped: *a step that is green because it
did nothing*. CI's existing smoke step already passes `-v ON_ERROR_STOP=1` and is correct; any new
one must.

## And one correction to `0002`'s own comment

Section 4 of the file claims each `company_id` carries *"a real foreign key to `company(id)`"*.
Measured on the applied schema: **139 `company_id` columns and 77 such foreign keys.**
`building.company_id` and `unit.company_id` have none — **correctly**, because those two reach scope
through their parent and ADR-054 makes that deliberate. The comment overstates what the file does;
the file is right.
