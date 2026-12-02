# 64 — Text sorts match MongoDB: collation is code-unit, not locale

**What to build:** PostgreSQL sorts text by the database collation (`en_US.utf8`); MongoDB
sorts by code unit. Lane 51 measured the difference live: an explicit `orderBy name` places
"BECO" differently on the two providers — 3 declared classes on the supplier lists
(`M2-maintenance-suppliers-1202`). The behaviour to preserve is MongoDB's, so sorted text
columns compare in code-unit order on PostgreSQL: `COLLATE "C"` on the translated `orderBy`
(the translation extension already walks every `orderBy` — ticket 63 uses the same seam for
NULL ordering), or per-column `C` collation in the schema where that is cleaner. Measure
which, then take one.

**Distinct from its siblings, one site can suffer several:** ticket 57 owns enum order,
ticket 58 tie instability, ticket 63 NULL ordering, this one text collation.

**The reach is a measurement:** every `orderBy` on a text column, named searches, per-file
counts, ref, N+1 plant. The supplier lists must be on the list or the sweep is wrong.
**Case sensitivity is part of the measurement**: Mongo's code-unit order is case-sensitive
(uppercase before lowercase) — the gate must prove the chosen fix reproduces that, not just
accent handling.

**Blocked by:** None — can start immediately.

## Acceptance criteria

- [ ] MongoDB's text ordering measured and committed (case, accents, digits — on the lane
      copy, both directions), not assumed
- [ ] The fix applied at one seam; Mongo arm untouched, pinned; `tsc` clean; harness boots
- [ ] The sweep committed with its N+1 plant
- [ ] Lane 51 re-run with its 3 collation classes **deleted**, status- and content-clean
- [ ] A planted locale-order regression on the Postgres arm is caught by a test the gate runs

> **Amendment (2 Dec, from PR #37 review):** pagination makes collation a MEMBERSHIP question, not only an order question — `listSuppliers` has `take: 500`, so above 500 rows the two providers return different RECORDS. The sweep must flag every sorted-and-limited text read, and the gate must prove a page boundary case.
