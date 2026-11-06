# ADR-032 — The Unit Event backfill writes the minimum set that rebuilds today's Unit History screen

**Date:** 2026-11-06
**Status:** accepted
**Answers:** held-back item 17. The event types are the builder's choice, within this rule.

**Rule.** The backfill writes **the smallest set of Unit Events needed to rebuild the existing Unit History screen exactly, and no more.** Phase 0 isn't the place to enrich history. A richer event set that nothing reads can't be verified.

**How it is checked.** The existing screen's data is rebuilt from the backfilled events and compared with what the screen shows today. Every event type written must be needed for that comparison to pass. The step 6 commit lists the event types chosen.
