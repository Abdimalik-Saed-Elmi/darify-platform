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

> **Amendment (5 Dec, from ticket 64's F13 — A `membersSha`-PINNED TIE DECLARATION ROTS IN BOTH
> DIRECTIONS, AND NOBODY HAD WRITTEN THE SECOND ONE DOWN):** this ticket's own class note on
> `GET /api/v1/admin/supplier-accounts/:supplierId /data/bills/(order)` says a tie order "may move
> between from-nothing builds, so if this class moves on a rebuild that is ticket 58's subject, not
> a new difference." That covers a tie that moves to a DIFFERENT order. It does not cover the other
> direction, which is what happened: **the tie stopped differing at all.** The two engines returned
> the bills in the same order, the declaration claimed nothing, the comparator called the class
> STALE — and a stale declared class is a FAIL. So `m2-maintenance-suppliers` could not pass from
> nothing on main, independently of ticket 64, until ticket 64 deleted the class
> (`docs/docs/findings/M2-text-collation-1203/`, F13 in `BROKEN-81-CAUSES.md`).
>
> Measured twice before anything was deleted, because the class belonged to this ticket and not to
> ticket 64: `control-tie-class/` (ticket 64's fix in, fixture UNPLANTED, class still declared →
> exit 1, that class STALE with 0 members, 0 undeclared / 0 moved / 0 differences) rules out the
> plant, and `control-main-code/` (`origin/main`'s code in its own worktree, no column collating
> `"C"` anywhere → **the three text-collation classes still claim 2 members each** while the tie
> class is STALE there too, the only failure) rules out the fix. It is this ticket's own
> build-to-build instability.
>
> **Two things this ticket now owes:**
>
> - [ ] **A RULE for a tie declaration, in both directions.** A class pinned by `membersSha` over an
>       order that *neither engine promises* is a declaration that can rot either way — the members
>       change (caught today, as "moved") or the members vanish (caught today only as a lane
>       failure, with no guidance on who may delete it). The rule should say who may delete a stale
>       tie class, what evidence that deletion needs, and whether a tie class should be pinned by
>       membership at all rather than by "these routes have a tie here, of unspecified order".
> - [ ] **RESTORE AN EXERCISED TIE on this lane.** `getSupplierProfile` still reads those bills with
>       no `orderBy` and still sorts them in JS over a shared `billDate`, so the shape is unchanged —
>       the lane simply no longer *differs* on it, which means it no longer *tests* it either. Either
>       the fixture gains bills that make the tie differ again (and the class returns, declared), or
>       this site takes the deterministic `orderBy` that this ticket's option (b) already applied to
>       `resolveStaffBuildingIdsForUser`, and then there is nothing to tie. The second is the better
>       end state and would close the site for good; until one of them happens, no run of this lane
>       says anything about this tie.
