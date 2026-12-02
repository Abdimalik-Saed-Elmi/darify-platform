# 66 — Port the Nov-26 lane harnesses onto main, then re-run them

**What to build:** Ticket 60's wave hit the wall it could not cross without code: **eight
lanes exist only on their Nov-26 branches** — accounting, financial-admin, financial-manager,
admin-reports, reports-manager, hrm-branches, core-admin, POS — and main's `lane-mounts.ts`
mounts none of them. Their routes stay outside COVERED no matter how repaired the code is:
all 28 C1 routes, 11 of 16 C2, A1's 3, A3's 6, the 4 POS product routes, the `:299`-fixed
accounting expenses route and the 5 admin owner-invoice routes. Also missing on main: any
lane carrying `buildings/:buildingId/businesses` or `units/:unitId/reservations/links`, and
a from-nothing driver for m1c (whose 5 stale location classes wait for a measuring run).

**The work, per lane:** port the lane definition, mounts, model set, retake driver and
declarations from its Nov-26 branch onto main's current harness conventions (the
retake-*.sh shape, HARNESS_LANE, exit-code verdicts, `moneytables` step where the lane loads
money) — evidence is copied forward, never rewritten; then re-run from nothing, two PASS
runs, reports committed. **Retire stale declarations only when the comparator itself names
them stale.** The core-manager lane is already on main and now unblocked (PR #43's `tiesBy`
landed): it runs in this wave too, as ticket 60 intended.

**Attribute evidence to its own identity** (the standing memory rule): the Nov-26 branches
stack and carry siblings' reports — key every port on the lane's own files, never on what a
branch happens to hold.

**Blocked by:** None — can start immediately. (PR #45's facts feed this ticket; its review
verifies them first.)

## Acceptance criteria

- [ ] Each ported lane boots the harness on both sides with its route table logged, and its
      from-nothing retake exits 0 twice with reporter/exit-code agreement
- [ ] Stale declarations retired only on the comparator's own classesStale naming, per lane
- [ ] Money lanes (accounting, financial-*, POS) run `assert-money-verdicts` and the
      money-tables step with the exact command recorded
- [ ] `node scripts/coverage-across-refs.mjs` quoted with ref after each lane; the final
      number in the PR body measured, not inferred
- [ ] Any second defect appended to BROKEN-81-CAUSES.md, dated — never silently declared
- [ ] Fresh-context review before landing
