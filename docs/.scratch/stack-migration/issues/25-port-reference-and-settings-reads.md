# 25 — Port the reference and settings reads (pilot)

**What to build:** The first group moves behind the gateway and sets the shape every later port follows: settings, unit types, branches and users, reads first. Chosen because it is the smallest group with real traffic and no money in it. This ticket also delivers the written porting recipe the remaining eight follow.

**Blocked by:** 23 - The dependency rule; 24 - The gateway and the route recorder.

**Status:** ready-for-agent

- [ ] The group's answers are recorded before any code moves
- [ ] The ported routes answer identically to the recording, with any difference declared by name and content
- [ ] The old Express routes for this group are deleted in the same change
- [ ] The dependency rule is green for the new module, with its plants reddening
- [ ] DTOs declare the frozen response shape, so the generated types cannot describe something the wire does not send
- [ ] A written porting recipe comes out of this ticket: what a port costs, in what order, and what it is verified by
