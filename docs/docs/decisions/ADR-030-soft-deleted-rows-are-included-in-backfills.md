# ADR-030 — Soft-deleted rows are included in every backfill

**Date:** 2026-11-06
**Status:** accepted
**Answers:** held-back item 15.

**Question.** Do soft-deleted Ownerships, Tenants and Leases get Persons, Mandates and Unit Events in the backfills?

**Answer.** Yes. Every backfill includes soft-deleted rows, and each record it creates **carries the source row's deleted flag**. If they were skipped, restoring a record from the recycle bin would produce, for example, a Tenant with no Person: a live defect caused by a gap in a migration. The recycle bin is an existing feature and must keep working.

Each backfill reports its reconciliation counts twice, once for live rows and once for deleted rows.
