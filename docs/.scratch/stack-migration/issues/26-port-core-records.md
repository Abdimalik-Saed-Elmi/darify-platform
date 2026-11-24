# 26 — Port the core records: buildings, units, owners, tenants

**What to build:** Buildings, units, owners and tenants move behind the gateway - the records every other group references.

**Blocked by:** 25 - Port the reference and settings reads (pilot).

**Status:** ready-for-agent

- [ ] The group's answers are recorded before any code moves
- [ ] The ported routes answer identically to the recording, with any difference declared by name and content
- [ ] The old Express routes for this group are deleted in the same change
- [ ] The dependency rule is green for the new module, with its plants reddening
- [ ] DTOs declare the frozen response shape, so the generated types cannot describe something the wire does not send
