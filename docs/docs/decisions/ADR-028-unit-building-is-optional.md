# ADR-028 — A Unit's Building becomes optional in Phase 0

**Date:** 2026-11-06
**Status:** accepted
**Answers:** held-back item 13.

**Question.** Plots (ADR-006) have no Building. Does `Unit.buildingId` become optional now, or in Phase 3 when Plots arrive?

**Answer.** Now. The schema allows null, no existing record is null, and no code path changes. Relaxing a required field is backward-compatible and costs nothing while nothing uses it. Doing it in Phase 3 would mean a migration on a far larger collection at a far worse moment. **Only the requirement changes now.** The unit-kind question (apartment, shop, plot and so on) stays in Phase 3.
