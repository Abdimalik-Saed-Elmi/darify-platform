# ADR-016 — The golden master compares the data behind each output, with a governed mask register

**Date:** 2026-11-06
**Status:** accepted
**Answers:** Q0.1 (`docs/questions/PHASE-0-answers-round-1.md`). Amends ADR-013.

**Question.** ADR-013 asked for "JSON and PDF bytes". PDFs are drawn in the browser and stamp their own creation time, so their bytes can never match between two runs. What does the gate compare?

**Answer.**
- **CI, every commit:** the JSON data each screen and PDF is drawn from (invoice generation, payment allocation, the owner statement, the trial balance), on the demo seed.
- **Once, at the cutover rehearsal:** the same comparison on the anonymised production snapshot (ADR-013).
- **Mask register.** Every field masked out of the comparison is listed in one file, `docs/plans/PHASE-0-mask-register.md`, with a one-line reason. The human reviews it **before the first baseline is taken**. If it grows past ten fields, work stops and the human is asked. A gate with many holes is not a gate.
- **Pinned bugs are written down.** The harness reproduces existing defects (random invoice numbers, status computed from the current clock, unstable key generation, unstable row order). Each one is listed in `docs/known-bugs-phase0.md` with the test that pins its current behaviour, and is scheduled for Phase 1. A bug that is pinned and then forgotten becomes a specification.

**Considered options.**
- Byte comparison of PDFs was rejected. Getting there would mean changing how PDFs are made, which is itself a change of behaviour.

**What changed because of it.** ADR-013's "PDF bytes" now means the data each PDF is drawn from. Fixing M2 and M3 before the baseline (ADR-034) would remove two masks.

**Amendment (2026-11-07, ADR-049).** "Once, at the cutover rehearsal" is void: there is no production to rehearse against. The CI comparison on every commit, the ten-field cap and the mask register are unchanged (ADR-049 U1, U2). Only R2's "at the rehearsal" clause is dormant (ADR-049 V11).
