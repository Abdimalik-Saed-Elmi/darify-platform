# Known bugs pinned by the Phase 0 golden master

**Rule (ADR-016):** the golden master reproduces existing behaviour, bugs included. Every bug it pins is listed here, with the test that pins its current behaviour, and is scheduled for Phase 1. A bug that is pinned and then forgotten becomes a specification.

**Status:** started 2026-11-06, before step 1. The tests don't exist yet, and the "Pinning test" column is filled in by step 1. If Tier 2 (ADR-034) is approved, rows 1 and 2 are fixed before the baseline and taken off this list.

| # | Bug | Defect ref | How the harness handles it | Pinning test | Fixed in |
|---|---|---|---|---|---|
| 1 | Invoice numbers are random 4-digit values, checked outside the transaction | M3 | Masked (mask register) | step 1 | Phase 1, or Tier 2 |
| 2 | Receipt numbers are count+1 with no unique index, and one deposit settlement gives every invoice it covers the same number | M2 | Masked (mask register) | step 1 | Phase 1, or Tier 2 |
| 3 | Some statuses are computed from the current clock, so the same data gives a different answer on a different day | — | The clock is fixed in the harness | step 1 | Phase 1 |
| 4 | Unstable key generation in generated documents | — | Masked (mask register) | step 1 | Phase 1 |
| 5 | Unstable row order where queries have no explicit sort | — | Sorted before the comparison, with the sort key recorded | step 1 | Phase 1 |

Rows 3 to 5 come from Q0.1 and get exact code references when the harness is written.
