# ADR-039 — Anonymisation defaults are approved, and Phase 0 gets exactly one snapshot

**Date:** 2026-11-06
**Status:** accepted. Taking the snapshot still waits for Q4 (access and operator) and Q5 (law and contracts).
**Answers:** round 2 Q7, approved with one consequence stated.
**Procedure:** `docs/plans/ANONYMISATION-procedure.md` §8.

**Question.** Are the procedure's defaults (§7) approved? And what follows from destroying the key?

**Answer.** All approved:
- The HMAC key is destroyed at the end of the run, with no escrow.
- The encrypted archive is kept until the cutover plus 30 days, and is restored only to a cloud replica set, never to a laptop.
- AuditLog and the messaging collections are scrubbed and kept.
- HR and payroll are included, pseudonymised.
- Client Companies are pseudonymised.
- Collections that aren't in the schema are excluded.

**The consequence, stated plainly.** With the key destroyed, a second snapshot can't be made consistent with the first. The same person gets a different pseudonym, so nothing can be compared across snapshots. So:
- **Phase 0 gets one snapshot.** It is taken once and kept for the whole phase, and it serves both the rehearsal and the cutover check.
- It is taken **after the ADR-037 cutover bake**, late enough to hold Book postings and a month-end, and early enough that steps 3 to 13 can still use it.
- If a second snapshot is ever genuinely needed, it uses a new key and is a clean break, not a continuation. Every comparison made against the first snapshot is redone.

**Considered options.**
- Keeping the key in escrow so that snapshots stay linkable was rejected. The re-identification risk outweighs what is lost.

**Amendment (2026-11-07, ADR-049).** There is no production snapshot to take, so Q4 and Q5 no longer gate anything (ADR-049 V5, V6) and "one snapshot for Phase 0" has nothing to apply to. The defaults stay approved and the procedure stays written; both are **dormant** until a copy of real data is first made for testing (ADR-049 D7). Q5 (which law, which contracts) returns as a real question at that import, about the import itself.
