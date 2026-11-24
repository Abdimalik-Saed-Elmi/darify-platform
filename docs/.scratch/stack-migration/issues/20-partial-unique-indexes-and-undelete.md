# 20 — Partial unique indexes on live rows, and the undelete refusal

**What to build:** Uniqueness that applies among live rows only, so a deleted row keeps its old value and a name becomes reusable - which removes a bug class hit twice. 48 models carry a soft-delete flag and 19 uniqueness rules sit on 18 of them. The date-partitioned index that protects imported duplicates has nothing to partition yet and goes full until real data arrives. See ADR-055.

**Blocked by:** 17 - Translate the schema to PostgreSQL.

**Status:** ready-for-agent

- [ ] All 19 uniqueness rules become partial unique indexes over live rows only
- [ ] The date-partitioned cutoff index is created full, with a note recording that the partial form returns at the first real-data import
- [ ] Undelete is refused when restoring would collide with a live row, and the refusal names the row it would collide with
- [ ] A red test exists for the collision refusal before it is built
- [ ] Soft-deleted rows are still included in backfills
