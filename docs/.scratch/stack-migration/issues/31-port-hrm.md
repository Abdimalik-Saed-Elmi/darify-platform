# 31 — Port HR and payroll

**What to build:** HR, payroll and salary structures move behind the gateway. Payroll money is converted later, in its own batch - this ticket moves the framework only.

**Blocked by:** 25 - Port the reference and settings reads (pilot).

**Status:** ready-for-agent

- [ ] The group's answers are recorded before any code moves
- [ ] The ported routes answer identically to the recording, with any difference declared by name and content
- [ ] The old Express routes for this group are deleted in the same change
- [ ] The dependency rule is green for the new module, with its plants reddening
- [ ] DTOs declare the frozen response shape, so the generated types cannot describe something the wire does not send
- [ ] No money representation changes in this ticket
