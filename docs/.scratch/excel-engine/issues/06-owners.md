# 06 — Owners

**What to build:** Owners import and export, including the building-owner relationship with its
half-open date interval — so a migration can say "this person has owned Block B since March" and
can also say nothing at all, which is the common case and must stay distinguishable from "nobody
owns it".

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Match rule: id number within the company, falling back to a rule the ticket states when there
      is no id number.
- [ ] A sheet with no owner stated leaves the origin not-asked. A blank must not import as
      "recorded, and the answer was nobody".
- [ ] Overlapping intervals for one building are rejected with the clash named, not stored.
- [ ] The commit goes through the owner service; the interval invariants stay the schema's, not the
      importer's.
