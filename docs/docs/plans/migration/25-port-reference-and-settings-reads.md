# 25 — Port the reference and settings reads (pilot)

**What to build:** The first group moves behind the gateway and sets the shape every later port follows: settings, unit types, branches and users, reads first. Chosen because it is the smallest group with real traffic and no money in it. This ticket also delivers the written porting recipe the remaining eight follow.

**Blocked by:** 24 - The gateway and the route recorder. The edge on 23 was deleted on 25 November 2026 and it is **the most arguable deletion in that pass**, so it is flagged rather than buried: the pilot is buildable with no import rule in place, and the rule is what makes its layering *checkable* - a landing policy on this ticket's review rather than a block on its construction. **If the layering is to be gate-enforced from the first ported route, restore the edge** (`DEPENDENCIES.md`).

- [ ] The group's answers are recorded before any code moves
- [ ] The ported routes answer identically to the recording, with any difference declared by name and content
- [ ] The old Express routes for this group are deleted in the same change
- [ ] The dependency rule is green for the new module, with its plants reddening
- [ ] DTOs declare the frozen response shape, so the generated types cannot describe something the wire does not send
- [ ] A written porting recipe comes out of this ticket: what a port costs, in what order, and what it is verified by
