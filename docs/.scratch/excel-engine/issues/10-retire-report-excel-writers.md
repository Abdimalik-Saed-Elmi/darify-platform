# 10 — Second migration batch: rent collection and meter readings

**What to build:** The two reports that write real Excel in the browser — rent collection through
one library, and meter readings through a second whole library used by that one file — export
through the engine. Same green-on-its-own rule as 09.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Both exports keep their current columns and KPI rows, or the change is stated.
- [ ] The second library's only remaining user is removed by this ticket, which is what makes 12
      possible.
- [ ] Money copied, not recomputed; formula-safe cells.
