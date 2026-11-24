# 27 — Port leasing: leases and rent

**What to build:** Leases and rent move behind the gateway. The two named lease predicates come across unchanged - status answers whether a lease has ended, the move-out date answers whether the tenant is still there - each still carrying the sentence naming its question.

**Blocked by:** 26 - Port the core records.

**Status:** ready-for-agent

- [ ] The group's answers are recorded before any code moves
- [ ] The ported routes answer identically to the recording, with any difference declared by name and content
- [ ] The old Express routes for this group are deleted in the same change
- [ ] The dependency rule is green for the new module, with its plants reddening
- [ ] DTOs declare the frozen response shape, so the generated types cannot describe something the wire does not send
- [ ] Both lease predicates survive the port with their naming sentences intact
- [ ] A RENEWED lease still reports its unit occupied and still refuses a second lease
