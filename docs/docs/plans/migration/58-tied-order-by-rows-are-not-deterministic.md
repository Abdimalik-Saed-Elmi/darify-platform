# 58 — Tied ORDER BY rows change order between from-nothing builds

**What to measure, then fix:** on the merged tree, two byte-identical from-nothing PostgreSQL
builds returned tied rows in different orders: three `(order)` classes moved (two on
`manager/owners`, one on `property-owner/units`) — the first build matched the recorded
classes exactly, the second found 4 members where 2 were recorded, and three further runs on
the second build failed identically. **Stable within a build, different between builds**
(`M2-core-manager-merged-1202`, and the same finding in hygiene-1126 before it). A lane whose
PASS depends on which build it ran against is not reproducible, and every `(order)` class
pinned by membersSha is exposed.

The cause class: an `ORDER BY` whose key admits ties has no total order; PostgreSQL's
tie order falls out of physical row layout, which differs between loads. MongoDB has the same
freedom but happened to be stable per load too — so the comparator sees moving `(order)`
classes, not a product defect either side would show a user twice the same way.

**Blocked by:** None — can start immediately.

## Acceptance criteria

- [x] The reach is measured first: every `ORDER BY`/`orderBy` site whose key is not unique on
      its table, found by named searches with per-file counts and an N+1 plant; the three
      known routes must be on the list or the sweep is wrong
- [x] A decision taken and written down, one of:
      **(a)** the harness/comparator compares tied groups with set semantics (fix the
      measurement — product untouched), or
      **(b)** a deterministic tiebreaker (id ascending) is added to the port's queries where
      ties are possible — only if (a) is shown insufficient, because (b) changes response
      order and therefore needs the comparator to prove Mongo agrees or a declared class with
      an owner ruling
- [x] Two from-nothing builds, compared twice each, all four runs agreeing — the
      reproducibility that failed on `M2-core-manager-merged-1202` now passes
- [x] The three moved `(order)` classes end the ticket either deleted (set semantics) or
      re-recorded with the ruling that re-shaped them

> **Amendment (2 Dec, from PR #37 review):** the sweep must also catch JS SORTS OVER UNORDERED READS — `getSupplierProfile` sorts in JS on a shared `billDate` after a findMany with no orderBy (`supplier-bill.service.ts` ~:595), and its `statement` and `payments` arrays sit downstream of the same unordered reads. An orderBy-only sweep misses this whole shape.

> **Amendment (2 Dec, from PR #38 review):** `staffAssignmentListSelect` (CompanyUsers.Controller.ts:134-146) is another unordered read whose tie order is pinned inside declared classes on three routes; the sweep lists it.

> **Amendment (2 Dec, from PR #36 verification):** `resolveStaffBuildingIdsForUser` (staff-assignment.ts:7-15) has NO orderBy and flakes WITHIN one PostgreSQL database (measured 11-vs-1 in 12 reads; Mongo stable 12/12, `M2-auth-audit-1202/buildingids-flake/`). The comparator now compares that array by identity — correct, but it HIDES a user-visible effect: login uses the same read (AuthController.ts:316/:349/:494) and the web session takes buildingIds[0] as the manager's default building (AuthOptions.ts:368-369), so a manager's default building can differ between logins on PostgreSQL. This read is the strongest candidate for the deterministic orderBy; the web consumer is the acceptance test.

**Done (2 Dec):** see `docs/docs/findings/M2-core-manager-tie58-1202/README.md` for the sweep (`scripts/m2/sweep-tied-order.mjs`), the decision per site class ((a) `tiesBy` for the three classes, now deleted; (b) for resolveStaffBuildingIdsForUser, which reproduces Mongo's measured order), the four-run proof and its control.
