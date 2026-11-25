# 22 — The seed and the golden master green on PostgreSQL

**What to build:** The system runs on PostgreSQL and its own oracle says so. There is no data to migrate - this system has no production, and the golden master's baseline is the demo seed run - so the whole of the data work is re-running the seed. See ADR-055.

**Blocked by:** 18 - Join tables (an array of ObjectIds has no PostgreSQL form, so without them the seed cannot write those three relations); 21 - The A/B route comparator (this ticket's fourth criterion is the comparator being clean). The edges on 19 and 20 were deleted on 25 November 2026: the seed writes rows and does not read what the scope column is **called**, and the seed is one clean dataset with no soft-deleted rows, so it has nothing for a partial unique index to refuse. Landing 19 after this means re-running it, which is sequencing and not a block (`DEPENDENCIES.md`).

- [ ] The demo seed runs against PostgreSQL and reports its row counts per collection
- [ ] The seed is idempotent and re-runnable
- [ ] The golden master passes against PostgreSQL with every difference declared by name and content
- [ ] The comparator is clean across the route table
- [ ] The orphan count, the historical surveys and the anonymiser are recorded as waiting for the first real-data import, not performed here
