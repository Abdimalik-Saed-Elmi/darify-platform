# ADR-048: Work goes ahead on spike branches before `phase-0/boundaries` is cut

**Date:** 2026-11-06
**Status:** accepted (the human's amendment to gate item 8, brief 5)
**Amends:** gate item 8 of `docs/plans/PHASE-0-plan.md`, and ADR-017 as far as timing goes. The baseline, the bake and the single cutover are unchanged.

**Question.** Gate item 8 cuts `phase-0/boundaries` only after Tier 1 has been deployed (ADR-036). That deploy waits on infrastructure the human doesn't control (Q1), possibly for weeks. Does all the build work wait too?

**Answer.** No. Work may go ahead on **spike branches** before the branch is cut. These conditions are **not optional**:

1. **`spike/*` branches only, one per unit of work, and nothing is merged anywhere.** That includes `main`, `phase-0/boundaries` and every other spike branch.
2. **The golden master runs green on the demo seed on every commit.** For a Tier 2 fix, "green" means the compare shows **exactly the reviewed delta and nothing else** (see below).
3. **Each piece can be reverted on its own.**
4. **Assumptions are redone, not patched.** If the production baseline later contradicts an assumption the work rests on, that work is **redone**, not patched. This risk is accepted knowingly.

**How the conditions are applied (2026-11-06):**
- Every spike branch starts from `spike/golden-master-harness` (`676528b`), which carries the gate. A unit of work that needs an earlier unit is **stacked** on that unit's branch tip. It isn't merged into it. Stacked branches revert from the top down, one commit at a time.
- **The architecture test is checked without merging anything.** It lives on `spike/architecture-test`. Each step branch is checked against it in a throwaway worktree with `git merge --no-commit --no-ff`, the test is run, and then `git merge --abort`. The result goes in the step's commit message. Nothing is committed.
- **Every golden-master run uses its own `mongod`** (`GM_MONGO_PORT`, `GM_MONGO_DBPATH`), so parallel work never shares a database. No database is written except the harness's own local ones.
- **A Tier 2 fix must change the golden master,** because the golden master pins today's behaviour, defects included. Each fix ships with a **reviewed delta** that says:
  - which output files changed;
  - which lines changed;
  - why each change is the fix and not a regression.

  A Tier 2 commit that leaves the golden master unchanged has fixed nothing. One that changes more than its delta describes is a regression. The ledger agent reviews every delta.
- **A Phase 0 step (3 to 7) must leave the golden master unchanged.** Its backfill runs through `GM_BEFORE_EXERCISE` on the seed saved with the base commit's code.

**Considered options.**
- **Waiting for Tier 1 to deploy** was rejected. It would block the critical path on infrastructure for an unknown time. Tier 2 → cutover → baseline → everything.
- **Merging the harness and architecture-test spikes into one base branch** was rejected. It breaks condition 1. The check-without-merge above gives the same assurance.
- **Starting steps 8 and 9 now** was rejected. They move the rental fields, and that is where production data matters most. They wait for the baseline.

**What changed because of it.** Tier 2 (M4, M1, M3, M2, M9) and Phase 0 steps 3 to 7 are built now as `spike/*` branches. Gate item 8 still governs when `phase-0/boundaries` is cut. When it is cut, the spike work is replayed onto it, and redone wherever the baseline contradicts it.

**Round 4 answers recorded against this ADR (2026-11-06).** `docs/questions/PHASE-0-answers-round-4.md` answered the 15 round-4 defaults:
- **Contradicted, so the work is redone under condition 4:**
  - **Q4-4.** The M1 piece is **re-cut**, not patched. A mismatched-amount refusal on the signed webhook is terminal (`AMOUNT_REFUSED`), and the legacy callback refuses terminal states. M1 doesn't ship without it. The re-cut M1 and the stack above it are new `-r2` branches; the old branches stay unmoved.
  - **Q4-14.** Measured before anything is built. The threshold was pre-registered in `PHASE-0-questions-round-5.md` R5-0 before the count.
- **Accepted with additions:**
  - Q4-3: a sanity bound on the counter floor that blocks release.
  - Q4-7: all three items close before release, and condition 5 can't be waived.
  - Q4-9: ADR-029 amended.
  - Q4-10: ADR-032 amended.
  - Q4-11: ADR-004 amended.
- **Accepted as defaulted:**
  - Q4-1: the deletion is the human's action, in the runbook.
  - Q4-2, Q4-5, Q4-6.
  - Q4-8: one shim, the Prisma global `omit`.
  - Q4-12: ADR-012 amended.
  - Q4-13, Q4-15.

**Amendment to condition 1 (Brief 9, 2026-11-07; round 6 R6-0e).** Condition 1 forbids merges so that nothing reaches a branch that ships before the gate opens. **A merge onto a `spike/*` branch that ships nothing is permitted.** That covers a common base for parallel sections (`spike/three-lines-base`) and an integration pass (`spike/three-lines-integration`).
- Source branches are never moved by such a merge.
- Nothing on a `spike/*` branch reaches `phase-0/boundaries` or `main` except through the cut and replay this ADR describes.
- No `assoc` code reaches either branch until P2-1 closes (ADR-041(h), R6-0d).

**Amendment (2026-11-07, ADR-049). The gate this ADR worked around is void.** There is no production, so gate item 8's deploy can never happen and the "production baseline" that steps 8 and 9 waited for does not exist. Therefore: `phase-0/boundaries` **may be cut now** and the rehearsal (`spike/p0-boundaries-rehearsal` `628cf7d`) replayed onto it (ADR-049 V2, V4); **steps 8 and 9 may start now** (V3); **condition 4** (redo where the baseline contradicts) is void; **conditions 1–3** stand until the cut (U3). Round 7's R7-G-1, which held G unstarted on the strength of the baseline, is superseded (V17). The merge amendment above still governs the spike branches that remain.
