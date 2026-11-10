# Brief 13: progress

| When | What | Notes |
|---|---|---|
| Tue 06:48 | **Opening grilling closed** | Eight decisions agreed with the owner: `b13/RUN-DECISIONS.md`. ADR-008 amended (hidden, not shown locked). Web line `phase-0/screens` @ `9349fe3` pushed |
| Tue 06:48 | **Section 1 started** (pattern catalogue), alone (Sonnet, cartographer) | And the owner's check of the Brief 12 `monthlyRent: null` drift on a real database (Haiku, by the owner's instruction) |
| Tue 07:02 | **`monthlyRent` drift verified on a real database** (Haiku) | Both assignment routes, before step 9 (`cf3f13d`) and after (`fcf7f55`), on the seeded demo: 47 responses byte-identical, 66 records, 0 differences. **The PM-route claim is 430/430.** The integrator's explanation was wrong in its detail (real values, not null, before step 9; the difference lived only in the test fake). Corrected in `b12/INTEGRATION-report.md` |
| Tue 07:31 | **Section 1 catalogue drafted** (Sonnet) | `docs/ui/PATTERN-CATALOGUE.md`: 25 patterns, 40 mapping rows, 7 marked NONE, 3 partial. Round-9 candidates: 13 real, 3 blocking outright (R9-1 building-less units break PM pages; R9-3 levy run has no preview; R9-5 no owner-portal association endpoint). Allowlist: `SidebarRoutes.tsx`, `UnitDetailView.tsx`. **Opus review dispatched;** nothing else starts until it is in |
| Tue 07:52 | **Catalogue review in: ACCEPTED WITH CORRECTIONS** (Opus) | 24 findings: 2 Blocking, 6 High, 8 Medium, 8 Low. 212 citations opened, 3 wrong. Blocking: four rows marked NONE have real analogues (17, 23, 30, 35); R9-1 is bigger (plots also crash New lease, unit-type assign and plot edit, and there is no error page). The refusal wording was confirmed word for word. Corrections sent back to the author with the orchestrator's round-9 defaults; a narrow Opus re-check follows. The harness waits for the corrections |
| Tue 07:58 | **Catalogue corrected 24/24, nothing disputed** (Sonnet) | NONE rows 7 -> 3 (7, 29, 32). R9-1 grew to about 25 PM files (null guards). **Round 9 opened: 17 entries, each with the default applied this run** (`questions/PHASE-0-questions-round-9.md`). Dispatched in parallel: the narrow Opus re-check, and **phase 2 on Fable** (diff guard, DOM-snapshot harness, baseline from `9349fe3`, R9-1 null guards, merge to `phase-0/screens`) |
| Tue 09:41 | **The 5-hour limit hit both pools at once** (Opus and Fable) | Both agents stopped at the start: the re-check while verifying citations, the harness while still reading. Both resumed with their saved context once the limit reset; nothing had been written |
| Tue 09:48 | **Narrow re-check: NOT YET** (Opus) | 22 of 24 fixes landed correctly. Four items must change: **N1** (Blocking) the fixed lease form would offer plots, and a leased plot breaks about 30 PM files the seed cannot reach; ruling: building-less units are left out of the lease and assign options. **N2** no `sonner` toaster is mounted, so platform screens use `adminToast`. **N3** the sidebar markers go on the section wrapper via an optional `dataModule`. **N4** R9-1 is labelled as an exception for the owner to confirm. Sent back to the author; the harness agent was told the two rule changes |
| Tue 09:58 | **The catalogue is CONFIRMED** (Opus re-check 2, then the orchestrator) | Re-check 2 confirmed N1 for leases and N2 to N4. Its two remaining additions are applied: the owner portal's my-unit page crashes today for every plot owner, and `OwnerLedgerTab` is reachable by editing an existing assignment, so both are now display guards. **Section 1 is closed. The screen sections may branch;** none lands before the harness. Common section brief: `b13/SECTION-BRIEF.md` |

## The order for this run (the owner, unattended five hours)
1. Section 1 alone, then its Opus review. Nothing else starts until the review is in.
2. One Fable slot: the diff guard and the DOM-snapshot harness, baseline from `spike/b12-demo-web`. No screen lands before it.
3. Screens, mostly Sonnet: association (register and quotas; budget and levy run; payments, arrears, statements, reconciliation), then real estate (listings; deal pipeline and deposits; title and holds; handover), then the switch screens and the locked-state sweep. Fable only for the unit History section and PM-file edits.
4. If time remains: section 10, the click-through.

## Resume list
(filled if a pool runs out)
