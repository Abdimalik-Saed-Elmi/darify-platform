# ADR-045 — Runtime money rules are enforced by four controls, not by the database

**Date:** 2026-11-06
**Status:** accepted. The controls are **built in Phase 2**, with association money.
**Answers:** round 2 Q10(d), with the controls the human named. **Resolves:** SPEC-RECONCILIATION L1.
**Amends:** ADR-001 (its reading of "enforced in the database"). **Builds on:** ADR-009 (the posting service).

**Question.** The spec requires a ring-fenced bank account per building "with restricted spending enforced in the database" (Plan:1354-1356), and says money moves from an association account to a Sukaan account only against "an approved fee line, an approved reimbursement, or a resolution" (Plan:456-457). On MongoDB, an index can't block a payment and a build-time test can't see one. What enforces the rule?

**Answer.** Defence in depth: four controls, each catching what the one before it can miss.

1. **One writer.** A single posting service is the only code that may write to an association's accounts. The architecture test forbids any other module from importing its internals or calling the account and journal delegates for association books. Every other path is a build failure.
2. **The invariant, inside the transaction.** Every posting that moves association money checks, in the same transaction as the write, that the movement is matched to an approved fee line, an approved reimbursement or a resolution. If it isn't, the transaction rolls back. The match is recorded on the posting.
3. **A post-write check that raises an alarm.** An out-of-band job re-checks the invariant over every posting since its last run and raises an alarm on any violation. A bug in control 2 is invisible to control 2, so control 3 shares no code with it.
4. **The three-way reconciliation.** For each association and each period: **the bank balance equals the sum of the fund balances, which equals the sum of the owner balances and liabilities.** A difference blocks the period close and raises an alarm. This is the control that catches what the other three miss.

One of these is a rule; the four together are a system. All four must exist before any association money is live.

**Considered options.** "Enforced in the posting service", as a single sentence, was rejected. It names control 2 alone, and a defect there would move money silently.

**What changed because of it.** ADR-001's last sentence is amended. For **structural** rules, "enforced in the database" means a native Mongo index where one exists, otherwise the architecture test. For **runtime money** rules, it means these four controls.

**Amendment (Brief 9, 2026-11-07; round 6 R6-E-1). A named gap.**
- PM's Cash & Bank pickers and Transfers now filter out every money Account in an association's Book (by `bookRef`). The books posting refusal of an entry that mixes Books stays as the second line.
- **There is no posting today that moves money between the Company and an association.** That needs this ADR's control 2 posting, which is not built. Until it exists, such a movement cannot be recorded, and it must not be worked around with two unrelated entries.
