# 24 — The gateway and the route recorder

**What to build:** One gateway in front of both implementations, and the ability to record a route group's answers before it is ported - so a port is compared against a recording and the old route can still be deleted the same day. Two live routes for the same thing is how they diverge; a recording is never live.

**Blocked by:** 21 - The A/B route comparator, whose recording this ticket reads as one of the two sides. The old edge on 22 was deleted on 25 November 2026: **a recording is taken from the side that already works**, so recording the current implementation's answers requires nothing of PostgreSQL being green. That edge had the recorder waiting on the thing the recorder exists to make unnecessary (`DEPENDENCIES.md`).

- [ ] One gateway routes a path to either implementation, chosen per route group
- [ ] A group's answers can be recorded on the current implementation and stored with the ref they were taken from
- [ ] The comparator reads a recording as one of its two sides
- [ ] Recording a group and comparing it against itself produces no differences
- [ ] The recording includes the accepted input, not only the response, so a frozen request shape is checked too
