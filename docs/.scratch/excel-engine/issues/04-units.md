# 04 — Units

**What to build:** A unit list imports and exports the way buildings do, except that a unit belongs
to a building and may have a unit type — and the person filling the sheet types the names they know,
not ids they have never seen. "Block B" and "2 Bed Deluxe" resolve, or the row is rejected saying
which name could not be found and what the near matches were.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Match rule: unit number within its building. A clash is rejected, naming the existing unit.
- [ ] Reference resolution by human-readable name, for building and for unit type.
- [ ] An unresolvable or ambiguous reference is a row reason, not a silent null.
- [ ] A building named in the sheet that the user cannot see reads as not found, not as forbidden.
- [ ] Template, export and import all from the one declaration; off means gone.
