# 35 — Split the fields that are two things at once, and lift money out of Json

**What to build:** Three columns stop meaning two different things depending on a sibling enum, and money stops living inside a Json blob. A per-field verdict cannot decide a field whose meaning depends on another column's value, and PostgreSQL can refuse what Mongo could not.

**Blocked by:** 34 - Expand: minor-unit columns beside the floats.

**Status:** ready-for-agent

- [ ] Each of the three fields becomes two nullable columns - a basis-point column and a minor-unit column
- [ ] A database constraint enforces that exactly one is set and that it agrees with the sibling type enum
- [ ] The additional-fees Json array becomes a real table with the same split
- [ ] The fee-terms snapshot kept on a closed Mandate is rewritten in the new shape in this same change, so no reader has to handle both
- [ ] A red test exists for the constraint before it is added
