# ADR-044 — A Unit Event records who authorised it

**Date:** 2026-11-06
**Status:** accepted
**Answers:** round 2 Q10(c). **Amends:** plan step 7. **Consistent with:** ADR-032, which limits the event *types* backfilled, not the fields.

**Question.** The spec says "every crossing is recorded as a dated event with the person who authorised it" (Plan:943). The Unit Event has no such field.

**Answer.** Unit Event gains an optional **`authorisedByPersonId`**, a core reference to a Person.
- **The backfill leaves it null.** History doesn't record who authorised past events, and inventing it would be false.
- New events written by Phase 0 code set it when a Person is known. Phase 1 makes it required for crossings between modules.
