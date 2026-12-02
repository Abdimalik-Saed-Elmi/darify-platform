# 60 — Re-run the 44 already-repaired routes, no code change

**What to run:** Causes C1 and C2 of `docs/docs/findings/BROKEN-81-CAUSES.md`: 28 routes the
isSet translation (`5b5c8043`) already fixed and 16 routes ticket 53 (PR #28) already fixed —
none has a committed PASS run since its fix, so the coverage gate rightly refuses to count
them. The repair is a **re-run with the reports committed**, nothing else. 17 of the 28
already answer status-clean inside committed FAIL reports; the re-run converts evidence into
coverage.

**Watch for the second defect:** a route with no run since its fix may hide a further defect
behind the fixed one (admin dashboard-financials did exactly that). The re-run is the probe;
commit the PostgreSQL harness log beside each report.

**Blocked by:**
- **54** for the accounting family — `AccountingController.ts:299` silently drops the
  `buildingId` filter on a cuid, so the accounting lane cannot PASS honestly before 54 fixes
  it (a 200/200 with the whole company's money under one building's name is the comparator
  passing a lie).
- **58** for the core-manager lane — its merged-tree re-run FAILs only on the moving tie
  classes.
- The POS/inventory routes also sit behind **59** (their 500s are A2/A3 inline isSet).

## Acceptance criteria

- [ ] Each affected lane re-run from nothing on the merged tree, two PASS runs, verdicts from
      exit codes, reports committed under fresh `M2-<lane>-rerun-<MMDD>/` dirs
- [ ] `node scripts/coverage-across-refs.mjs` counts every re-run route in the COVERED union,
      quoted with the ref
- [ ] Any second defect found is named with its own cause entry in BROKEN-81-CAUSES.md
      (appended, dated), not silently declared

> **Amendment (2 Dec, from PR #38 review):** main's m2-tenancy-people lane is now SELF-STALE — its ten legacyId/companyId classes match nothing since the shim, so a re-run of the lane as committed on main would FAIL on classesStale. PR #38 carries the corrected declarations; after it lands, the main lane's re-run belongs to this wave. Also from #38: the unordered staffAssignmentListSelect (CompanyUsers.Controller.ts:134-146) feeds admin /users, /users/:userId and the manager-users declared class - a tie-flip there moves a pinned class (red, never false-green); it is on ticket 58's list too.

> **Amendment (2 Dec, from ticket 58):** the core-manager lane is no longer blocked by 58 - its two from-nothing builds PASS four times out of four (`docs/docs/findings/M2-core-manager-tie58-1202/`). This wave inherits: (1) `tiesBy` on `sort-array` (normalisation.ts `tiedOrder`) for any lane's `(order)` class pinned on a tie-admitting ORDER BY - add it where the fixture ties (the run marks a tiesBy that absorbed no tie as a stale rule); (2) lane 51's getSupplierProfile: `tiesBy: ["billDate"]` on bills and `["paidAt"]` on payments, and a DETERMINISTIC TIEBREAK in the statement's JS sort - set semantics cannot work there because each line's running `balance` (money) depends on tie order, and the fixture has 3 same-paidAt payments of different amounts for one supplier; the comparator must prove the tiebreak agrees with Mongo; (3) lane m2-tenancy-people: a `sort-array` (no reportOrder) on the staffAssignments arrays fed by staffAssignmentListSelect; (4) lane 52: its `/auth/profile` buildingIds rule now reports order, because resolveStaffBuildingIdsForUser is ordered (createdAt, id) - re-run against that rule.

> **Amendment (2 Dec, from PR #43 review):** `groupBy` is a sweep shape nobody covers — 33 call sites, almost none with orderBy, e.g. `occupancy.service.ts:150` pushes unordered groups straight into a response array. Lanes re-running under this ticket treat an (order) flake on a groupBy-fed route as this shape, and the sweep gains it when ticket 58's machinery next runs.
