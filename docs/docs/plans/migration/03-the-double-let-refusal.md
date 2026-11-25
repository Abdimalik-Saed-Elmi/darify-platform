# 03 — The double-let refusal: one live lease per unit

**What to build:** A unit with a running lease cannot be let again. Today a RENEWED lease lets `countActiveLeasesOnUnit` permit a second lease on the same unit - two tenants, one flat, both holding a contract the software issued. Queue row L4, first of its three changes.

**Blocked by:** Nothing - **SUPERSEDED BY 41**, and this ticket is not built. The old edge on 02 was deleted on 25 November 2026 (`DEPENDENCIES.md`): a one-live-lease-per-unit refusal does not consume a gate that tells a starved worker from a failing test. Kept in place because the ADRs and the findings cite it by number.

- [ ] The live-lease count reads the ended-status predicate, not `status === "ACTIVE"`
- [ ] A unit holding a RENEWED lease refuses a second lease
- [ ] A red test exists first and goes green with the change
- [ ] Reviewed by somebody who did not write it
- [ ] Landed as its own change, not folded into AA
