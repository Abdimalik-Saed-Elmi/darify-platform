# Phase 0 questions, round 8 (from Brief 11)

**Date:** 2026-11-09
**What qualifies.** Brief 11 says to take the recommended option everywhere. An entry is opened here only for something no recommendation covers that involves money, is irreversible, or contradicts an ADR after ADR-049. Expect this file to be short.

---

**R8-1. Step 9 adds one core → pm crossing.** *(It contradicts ADR-020 and ADR-041: core reads nothing in a Module. It also contradicts the contract's "the lists only shrink".)*

Step 9 moves the rental fields off `Unit` onto a pm `RentalProfile`. About 60 files pass whole Unit records through frozen responses, and those responses must keep their shape. Section 7 kept the seven Unit columns as a read-only mirror. Only pm writes it, through one core file, `src/areas/core/unit-rental-compat.ts`, which imports pm's rental-profile service. That import is the one new allowlist entry. Section 7 set its threshold at 1 before counting, and the count came to 1.

- **Options:**
  - (a) Ratify the single entry as a **held exception with a removal condition**. It goes when step 13 shims the 60 response paths and drops the Unit columns.
  - (b) Use `FROZEN_RESPONSE_OMIT` plus 60 response shims now, so there is no crossing. That is a much larger change.
  - (c) Revert step 9 until step 13.
- **Default followed:** (a). It is the smaller change, it was pre-registered, and it is reversible. The entry carries its removal condition.
- **If wrong:** (b) is step 13's work brought forward, and the mirror and the entry go with it.

**R8-2. Step 8's D2 fix changes one frozen response.** *(contradicts ADR-018)*

`PUT /ownerships/:id {isActive:true}` beside an already-active Ownership used to answer **200**, and it wrote **two active Ownerships** for one Unit: a corrupt state. With the one-active-Mandate index from step 8, it now answers **409 `ONE_ACTIVE_MANDATE`** and writes nothing. ADR-018 freezes responses during Phase 0. No golden-master step reaches this route.

- **Options:**
  - (a) Keep the 409 and record it as a deliberate fix of a known corrupting path.
  - (b) Reproduce the 200 and pin the corruption as a known bug.
- **Default followed:** (a). A response that writes two active owners is a defect, not behaviour worth preserving.
- **If wrong:** (b) restores the old answer, which is one branch in the route.
