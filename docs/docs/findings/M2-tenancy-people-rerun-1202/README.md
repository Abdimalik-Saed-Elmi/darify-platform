# Ticket 60: the m2-tenancy-people lane (as committed on main) re-run on the merged tree, 2 December 2026

**Verdict: exit 0, on first contact.** Merged tree `origin/main` `8f8a8b50`. Comparator run 1 and run 2 each give PASS and exit 0, and the report and exit code agree on both. The two runs are stable: 418 comparisons each, and all 546 differences are identical by key and content sha. The reads wrote nothing to either database (`route-summary.txt`).

## Why this lane was in the wave, and what it shows

Ticket 60's first amendment called main's tenancy lane **self-stale**: ten legacyId/companyId classes matched nothing once the shim landed. **PR #38 (ticket 61) has since merged** with corrected declarations. Main now holds 22 classes. All 22 are the five owner-ruled manager routes under ruling #25(a) (`scripts/owner-ruled-differences.json`), and nothing in them is stale. This run confirms that the declarations main holds are not stale on the tree where tickets 54 and 59 also landed. **0 stale classes, 0 undeclared, nothing retired, nothing added.**

**24 routes, 418 requests.** 19 routes are status-clean. The 5 owner-ruled manager routes (`manager/tenants`, `…/:tenantId`, `…/:tenantId/leases`, `manager/users`, `manager/users/:userId`) still answer 500 on **MongoDB** and 200/403/404 on PostgreSQL. That is the live MongoDB `$size`/`OR some+none` crash, and it is declared and ruled. These routes count as owner-ruled with a committed PASS report, as they did before. This run adds no new route to COVERED. It re-proves the standing ones on the merged tree.

**Ticket 58 watch:** the `staffAssignmentListSelect` tie (CompanyUsers.Controller.ts:134-146, which feeds the manager-users declared class) did not move. Its pinned class matched on both runs.

## Resources

mongod 27451 (replica set `rrwten`), dbpath `C:/dev/m2-rrw-ten-a1-mongo`, PostgreSQL `rrw_ten_a1_pg`, harness 4851/4852. The as-run script is in `as-run/`, with only the resource lines renamed.
