# ADR-029 — Address is its own core record

**Date:** 2026-11-06
**Status:** accepted. Amended 2026-11-06 (round 4 Q4-9): the shared-address clause has nothing to apply to.
**Answers:** held-back item 14.

**Question.** Does Address become its own core record in Phase 0, or stay as fields on Property and Person?

**Answer.** It becomes its own core record in Phase 0. Mandate §6 already lists Address among the things moving to core, so this was decided rather than open. It is useful straight away: today a Building and each of its Units store the same address over and over. The existing address fields are copied first, readers are repointed behind the frozen responses (ADR-018), and the old fields are dropped in a separate commit.

**Amendment (2026-11-06, round 4 Q4-9): the shared-address clause applies to nothing.** The answer above says a Building and each of its Units store the same address "over and over", and the plan's step 4 says the Address record is "shared where a Building and its Units hold the same address". **Both rest on a wrong assumption.** Checked in the schema at `bb33179` (step 4 spike, `SPIKE-steps-3-4.md`):
- **Units carry no address fields.** There is nothing to copy for a Unit, and nothing to share.
- A Unit's address is its Building's Address, reached through the Building.

Step 4 therefore creates one Address per Building and none for Units. Two Buildings that hold the same address get one Address each. They are not merged, because merging records that merely look alike is the same guess ADR-003 forbids for Persons.

This clause is withdrawn, not left dormant. A rule that can't fire reads, to the next person, as a rule that was forgotten. If Units ever gain their own address, for example plots without a Building (ADR-006, ADR-028), that is a new decision.
