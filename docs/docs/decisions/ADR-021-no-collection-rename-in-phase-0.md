# ADR-021 — Existing collections keep their names in Phase 0

**Date:** 2026-11-06
**Status:** accepted
**Answers:** Q0.6. This reverses the question file's default (A).

**Question.** ADR-001 gives each area a naming prefix. Are the existing collections renamed to `<area>_<snake_case_plural>`?

**Answer.** Not in Phase 0. Existing collections keep their names. Each collection's area is recorded in the register the architecture test reads, and only **new** collections get the prefix.

The reasons:
1. The rename enforces nothing. The architecture test enforces the boundaries, and the prefix is only documentation.
2. It is the only step that changes the live database itself, and it would happen at the single riskiest moment of the project.
3. Nobody has confirmed that nothing outside the repo reads collections by name. Not knowing shouldn't default to the option that can't easily be undone.

The rename may become **the first commit of Phase 1**, and only if all three of these hold:
- The human confirms that nothing outside the repo reads collection names (answers file §4.4).
- The four maintenance scripts are updated in the same commit.
- A full restore-from-backup rehearsal passes with the renames applied.

**Considered options.**
- Renaming in Phase 0 (step 13 of the first plan) was rejected. A few months of two naming styles costs less than a half-renamed production database.

**Amendment (2026-11-07, ADR-049).** The rename stays out of Phase 0. Of its three Phase 1 conditions, the first two are trivially true on a system with no production; the restore-from-backup rehearsal is **dormant** until the first deploy to a machine with existing records (ADR-049 D13).
