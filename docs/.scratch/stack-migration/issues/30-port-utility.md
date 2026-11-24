# 30 — Port utility billing

**What to build:** The utility portal and in-house utility charges move behind the gateway. The three models that carried the company scope under another name are now normalised, so their reads are scoped.

**Blocked by:** 26 - Port the core records.

**Status:** ready-for-agent

- [ ] The group's answers are recorded before any code moves
- [ ] The ported routes answer identically to the recording, with any difference declared by name and content
- [ ] The old Express routes for this group are deleted in the same change
- [ ] The dependency rule is green for the new module, with its plants reddening
- [ ] DTOs declare the frozen response shape, so the generated types cannot describe something the wire does not send
- [ ] Every utility read and write is scoped by the normalised company column
