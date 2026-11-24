# 04 — RENEWED reads as running in vacancy and letting

**What to build:** A renewed lease stops reporting its unit VACANT, and the PM role is no longer dropped from a unit whose lease is RENEWED. Queue row L4, second and third of its three changes, each with its own reviewer.

**Blocked by:** 02 - Make the whole-suite gate answer for itself.

**Status:** ready-for-agent

- [ ] Vacancy reads the ended-status predicate; a RENEWED lease reports the unit occupied
- [ ] `openLettingsOfUnits` keeps the PM role for a RENEWED lease
- [ ] Red tests first for both, green with the change
- [ ] Each change reviewed by somebody who did not write it
