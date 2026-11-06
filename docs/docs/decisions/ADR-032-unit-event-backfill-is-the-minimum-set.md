# ADR-032 — The Unit Event backfill writes the minimum set that rebuilds today's Unit History screen

**Date:** 2026-11-06
**Status:** accepted. Amended 2026-11-06 (round 4 Q4-10): the set is the minimum for today's API, not a history model.
**Answers:** held-back item 17. The event types are the builder's choice, within this rule.

**Rule.** The backfill writes **the smallest set of Unit Events needed to rebuild the existing Unit History screen exactly, and no more.** Phase 0 isn't the place to enrich history. A richer event set that nothing reads can't be verified.

**How it is checked.** The existing screen's data is rebuilt from the backfilled events and compared with what the screen shows today. Every event type written must be needed for that comparison to pass. The step 6 commit lists the event types chosen.

**Correction.** "The step 6 commit lists the event types" should read **step 7** (Unit History is step 7 of `PHASE-0-plan.md`).

**Amendment (2026-11-06, round 4 Q4-10): what the reference is, and what the set is not.**
- **The reference.** No screen is titled "Unit History" today. The reference is the per-Unit data the API already returns: `GET /units/:unitId/ownerships` (owner, start, end, active) and `GET /units/:unitId/leases` (tenants, start, end, termination date). Step 7's event set is the minimum that rebuilds those two lists exactly:
  - `OWNERSHIP_BEGAN`
  - `OWNERSHIP_ENDED`
  - `LEASED`
  - `LEASE_TERMINATED`
  - `LEASE_RENEWED` (ADR-012 amendment)
  - `CORRECTION`, for errors only
- **It is the minimum for today's API, not a history model.** A history view the client asks for later grows the event set, and that is expected rather than a failure of step 7. Examples: lease status, maintenance, payments, arrears. Nobody should treat the Phase 0 set as complete. Each new type is added when something reads it, under the same rule: a type that nothing reads can't be verified.
