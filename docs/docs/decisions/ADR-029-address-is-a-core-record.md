# ADR-029 — Address is its own core record

**Date:** 2026-11-06
**Status:** accepted
**Answers:** held-back item 14.

**Question.** Does Address become its own core record in Phase 0, or stay as fields on Property and Person?

**Answer.** It becomes its own core record in Phase 0. Mandate §6 already lists Address among the things moving to core, so this was decided rather than open. It is useful straight away: today a Building and each of its Units store the same address over and over. The existing address fields are copied first, readers are repointed behind the frozen responses (ADR-018), and the old fields are dropped in a separate commit.
