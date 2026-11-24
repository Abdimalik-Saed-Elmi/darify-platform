# 33 — Port the financial module - last, and alone

**What to build:** The financial module moves behind the gateway, by itself, after every other group. It is the largest group and it is the one that touches money.

**Blocked by:** 27 - Port leasing; 28 - Port association management; 29 - Port sales, POS, inventory and suppliers; 30 - Port utility billing; 31 - Port HR and payroll; 32 - Port the platform console.

**Status:** ready-for-agent

- [ ] The group's answers are recorded before any code moves
- [ ] The ported routes answer identically to the recording, with any difference declared by name and content
- [ ] The old Express routes for this group are deleted in the same change
- [ ] The dependency rule is green for the new module, with its plants reddening
- [ ] DTOs declare the frozen response shape, so the generated types cannot describe something the wire does not send
- [ ] Nothing else lands while this is in flight
- [ ] Reviewed by somebody who did not write it
- [ ] The posting service remains the only writer to an association's accounts, and the architecture suite still proves it
