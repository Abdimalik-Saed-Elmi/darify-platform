# ADR-031 — Company administrators keep their access through their login type in Phase 0

**Date:** 2026-11-06
**Status:** accepted
**Answers:** held-back item 16.

**Question.** When Role Assignments (ADR-015) generalise `StaffAssignment`, do existing Company administrators get implicit Role Assignments?

**Answer.** Not in Phase 0. Administrators keep all their access through their login type, as they do today, and only the existing MANAGER assignments are backfilled (plan step 10). Giving administrators explicit Role Assignments is Phase 1 work.
