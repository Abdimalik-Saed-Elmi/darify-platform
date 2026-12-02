# Ticket 60: lane 48 (m2-owner-tenant-financials) re-run on the merged tree, 2 December 2026, and its hold removed

**Verdict: exit 0, first contact.** Merged tree `origin/main` `8f8a8b50`. Comparator run 1 and run 2 each give PASS and exit 0, and the report and exit code agree on both. The runs are stable: 124 comparisons each, **0 differences**, and every request's URLs and statuses are identical. The reads wrote nothing. The money tables PASS: 32 models, 5,141 numeric values compared exactly, with the 1 known value declared and verified. Result: **11 of 11 routes, 124 requests, 0 status disagreements, 0 5xx** (`route-summary.txt`).

## The declarations

Main's `expected-differences-owner-tenant-financials.json` holds **0 classes**. Ticket 57 (PR #39) deleted lane 48's enum-order class on `utilityCharges`, so nothing was retired here and nothing was added. This run is ticket 57's fix proven on lane 48's own fixture: the route that carried the class answers identically.

## The hold removed (same PR, per the #39 protocol)

`scripts/held-routes.json`: the entry for **`/api/v1/tenant/invoices/:invoiceId`** (ticket 57, enum order on utilityCharges, lane 48) is deleted. In both PASS reports the route answers identically: 15 requests, 200/200 and 404/404, 0 differences.

## Resources

mongod 27449 (replica set `rrwotf`), dbpath `C:/dev/m2-rrw-otf-a1-mongo`, PostgreSQL `rrw_otf_a1_pg`, harness 4849/4850. The as-run script is in `as-run/`, with only the resource lines renamed.
