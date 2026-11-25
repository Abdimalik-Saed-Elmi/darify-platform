# 20 — Partial unique indexes on live rows, and the undelete refusal

**What to build:** Uniqueness that applies among live rows only, so a deleted row keeps its old value and a name becomes reusable - which removes a bug class hit twice. 48 models carry a soft-delete flag and 19 uniqueness rules sit on 18 of them. The date-partitioned index that protects imported duplicates has nothing to partition yet and goes full until real data arrives. See ADR-055.

**Blocked by:** 17 - Translate the schema to PostgreSQL.

**OPEN QUESTION, 25 November 2026 - one of the 19 may not be expressible at all, and this is NOT settled.**
Found by Lane 2 by RUNNING the DDL rather than reading it (commit `634e74bb`): **PostgreSQL will not
let a partial unique index back a foreign key.** `0002_raw_ddl_prisma_cannot_express.sql` fails on
`DROP INDEX "subscription_feature_definition_feature_key_key"` because
`subscription_plan_feature_feature_key_fkey` depends on it. So for that one rule the choice is: the
foreign key goes, or that `@unique` stays TOTAL. **Both options change behaviour and neither is
taken here** - it is the owner's, and it is why the first done-when below says 19 and the honest
number may be 18 plus one declared exception. Nothing in this ticket should be read as having
decided it.

- [ ] All 19 uniqueness rules become partial unique indexes over live rows only
- [ ] The date-partitioned cutoff index is created full, with a note recording that the partial form returns at the first real-data import
- [ ] Undelete is refused when restoring would collide with a live row, and the refusal names the row it would collide with
- [ ] A red test exists for the collision refusal before it is built
- [ ] Soft-deleted rows are still included in backfills
