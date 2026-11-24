# ADR-018 — Every existing API response is frozen; the old shape is rebuilt in one compatibility shim

**Date:** 2026-11-06
**Status:** accepted
**Answers:** Q0.3.

**Question.** Phase 0 moves fields such as rents, the Management Charge rate and identity details to new homes. Do existing endpoints change shape?

**Answer.** No. Every existing endpoint keeps the same shape, the same values and the same accepted input. The server reads and writes the moved fields in their new homes and rebuilds the old shape on the way out. With responses frozen, identical JSON is the proof that no screen changed. The frontend diff for existing screens is zero.

**Exit condition.** The rebuilding layer is deliberate, temporary debt:
- It lives in **one named place** in `sukaan-api`, not spread through the services.
- It is labelled as a compatibility shim, with a comment pointing at this ADR.
- At the end of Phase 1, the human decides explicitly whether to move the frontend onto the new shapes or keep the shim permanently, and that decision is written down.

**Considered options.**
- Changing the responses and updating the frontend in the same step was rejected. It breaks mandate §2.4, and it removes the strongest evidence that behaviour hasn't changed.

**What changed because of it.** Phase 0 step 8 (the rental field move) has no `frontend` work. If a frontend change turns out to be needed there, the freeze is failing somewhere, and that is found before the step goes any further.
