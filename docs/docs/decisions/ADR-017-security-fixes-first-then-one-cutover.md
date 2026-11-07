# ADR-017 — Security fixes ship first and bake; Phase 0 reaches production in one cutover

**Date:** 2026-11-06
**Status:** accepted
**Answers:** Q0.2.

**Question.** Mandate §2.5 says Phase 0 is one pass with nothing else in flight, but live security defects exist. How do hot-fixes and the Phase 0 cutover relate?

**Answer.**
1. The Tier 1 security fixes (ADR-034) are deployed on `main` before the Phase 0 branch is cut.
2. They run in production for **at least three working days** before the baseline is captured. Nothing is baselined on the day of a deploy, so a follow-on problem shows up against the old code and not inside the Phase 0 comparison.
3. After the baseline, only emergency fixes are allowed. Each one is deployed and merged straight into `phase-0/boundaries`, and the baseline is recaptured before and after it. Each one is logged with its date and reason in `docs/plans/PHASE-0-emergency-log.md`, so the gate's history can be audited.
4. Phase 0 reaches production as **one cutover** after the ADR-013 rehearsal. The commits stay separately revertible, but they deploy together.

**Considered options.**
- Freezing everything for the whole phase, security fixes included, was rejected (see ADR-034 on S1).
- Deploying Phase 0 step by step was rejected. Every partial deploy would need its own rehearsal.

**Amendment (2026-11-07, ADR-049).** §1–4 are **void**: there is no production to deploy to, no bake clock and no cutover. The Tier 1 fixes stay as code (ADR-049 U7) and land on `phase-0/boundaries` like everything else. The principle "one cutover, rehearsed first, with an emergency log and a month-end blackout" is **dormant** and returns on the first deploy to a machine with existing records (ADR-049 D12).
