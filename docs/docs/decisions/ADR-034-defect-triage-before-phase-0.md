# ADR-034 — Defect triage before Phase 0

**Date:** 2026-11-06
**Status:** all three tiers **accepted**. Tier 2 was accepted on 2026-11-06 (round 2 Q3) and lands in the separate baseline cutover after a data-remediation operation (ADR-037). Its scope gains F1, S2 R2 and R3 (ADR-047).
**Answers:** gate item 3 of `docs/plans/PHASE-0-plan.md`, decided in `docs/plans/PHASE-0-plan-review.md` §3.
**Defect references:** `docs/findings/EXISTING-DEFECTS.md`.

**Tier 1: hot-fix on `main` this week, before the branch is cut (accepted).**
- **S1:** a Company ADMIN can run automation jobs for another Company.
- **S2:** `/api/proxy-image` needs no login and matches hosts by substring.
- **S4:** `optionalAuth` skips the blacklist, so revoked tokens still work.
- **S6:** a CANCELLED membership stays writable.

All four are small, self-contained, and outside the structures Phase 0 moves. After they are deployed, they run for at least three working days before the baseline (ADR-017).

**Tier 2: a remediation sprint of two to three weeks before the baseline (proposed).**
- **M1:** duplicate or missing WaafiPay payments, and unchecked webhook amounts.
- **M2:** duplicate receipt numbers.
- **M3:** random invoice numbers.
- **M9:** removing the invoice hard-delete path. The client is told it is going.
- **M4, in part:** a swallowed posting failure must raise an alarm loudly. Posting itself isn't rebuilt.

Fixing M2 and M3 also removes two masks from the golden master (ADR-016), so the Phase 0 gate gets stronger.

**Tier 3: Phase 1, on purpose (accepted).**
- **S3:** about 14 controllers don't limit a building manager to their own buildings. This **isn't** a hot-fix. Fixing it changes behaviour, because a manager who can see everything today suddenly can't, and that must not slip in before a baseline. It is done in Phase 1, alongside step 10's move of role checks into the service layer, and the client is told that manager scope is tightening. Phase 0 step 10 keeps manager access exactly as it is today. In the meantime, the client is told what manager accounts can currently reach, so they can restrict who holds them.
- S5, M5 to M8, M10, M11, O2 to O6 and the hygiene items go to the Phase 1 backlog. M5 (the owner ledger rewrites history) is the period-lock and immutable-statement work that Phase 1 already contains.
- **O1** (the scheduler is off) is a question for the human about production, not a build item.

**Amendment (2026-11-07, ADR-049).** There is no production. The three tiers and every fix in them stand as **code** (ADR-049 U7). What is void is the shipping: "hot-fix on `main`, deployed, three working days in production" (ADR-049 V1) and "lands in the separate baseline cutover" (V12). Where Tier 2 lands on `phase-0/boundaries` is the open point at the end of ADR-049. The O1 scheduler question is no longer a question about production; it is a Phase 1 decision about this code.
