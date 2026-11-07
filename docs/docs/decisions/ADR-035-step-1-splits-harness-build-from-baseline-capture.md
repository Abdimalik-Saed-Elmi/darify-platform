# ADR-035 — Step 1 splits in two: build the harness now, capture the baseline after Tier 1

**Date:** 2026-11-06
**Status:** accepted
**Amends:** ADR-016 and ADR-017, and gate items 3, 5 and 8 of `docs/plans/PHASE-0-plan.md`.

**Question.** Plan revision 2 gated all of step 1 on Tier 1 being deployed and running for three working days. Writing the harness is the critical path. Should it sit idle for up to three weeks?

**Answer.** No. Step 1 becomes two steps.

- **Step 1a, not gated on Tier 1.** Build the harness and prove it on the demo seed: two runs on unchanged code give byte-identical output, proven by a recorded run and not just claimed. Draft the mask register (`docs/plans/PHASE-0-mask-register.md`, at most ten fields), and write the pinning tests for `docs/known-bugs-phase0.md`. This work runs on a spike branch against a local, disposable replica set. It touches no production data.
- **Step 1b, gated.** Capture the baseline on the anonymised production snapshot. It waits for all of these:
  - Tier 1 is deployed and has run for three working days (ADR-017).
  - Tier 2 has landed and baked too, if it is approved (ADR-034).
  - The mask register has been reviewed by the human (ADR-016).
  - The anonymisation procedure has been approved (ADR-013).

The architecture test (step 2) may also be built and proven on a spike branch before the gate. It is merged into `phase-0/boundaries` only after that branch is cut.

**Considered options.**
- Keeping the whole of step 1 gated was rejected. It idles the critical path, and nothing in building a harness on demo data touches production or depends on the security fixes.

**What changed because of it.** No baseline taken before Tier 1 and Tier 2 have baked is valid as the gate. Demo-seed runs prove the harness, not the cutover.

**Amendment (2026-11-07, ADR-049).** Step 1a is done and is the gate. **Step 1b is void as a gate** (ADR-049 V10): there is no production snapshot to capture, and the golden master's baseline is the demo-seed run. The ability to run the harness on a copy of real data is dormant (ADR-049 D7).
