# 28 — Port association management

**What to build:** Association management moves behind the gateway. Participation quotas stay in basis points, largest-remainder with the named tie-break, and a zero share is still refused.

**Blocked by:** 26 - Port the core records.

**Status:** ready-for-agent

- [ ] The group's answers are recorded before any code moves
- [ ] The ported routes answer identically to the recording, with any difference declared by name and content
- [ ] The old Express routes for this group are deleted in the same change
- [ ] The dependency rule is green for the new module, with its plants reddening
- [ ] DTOs declare the frozen response shape, so the generated types cannot describe something the wire does not send
- [ ] Quota apportionment produces identical allocations, including which units took a point
- [ ] A zero share is still refused rather than stored
