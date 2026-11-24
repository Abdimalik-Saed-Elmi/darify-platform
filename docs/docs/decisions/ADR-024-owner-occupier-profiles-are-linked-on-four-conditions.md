# ADR-024 — Owner-occupier profiles the system created are linked to their Owner's Person, on four conditions

**Date:** 2026-11-06
**Status:** accepted
**Answers:** Q0.9. Clarifies ADR-003.

**Question.** When an Owner lives in their own Unit, the system has already created a Tenant profile for them. Under ADR-003's no-dedupe rule, they would become two Persons.

**Answer.** ADR-003 bans *guessing* at duplicates. A profile the system itself created from a specific Owner isn't a guess. It is a recorded fact that the schema never stored as a link, and recovering it means reading what is already there, not merging.

The profile and the Owner share one Person only when **all four** of these hold:
1. The profile was created by the system's own owner-occupier flow.
2. It is in the same Company.
3. It has the same email, **and that email isn't on a domain marked fabricated** (ADR-022, as amended by ADR-038).
4. The owner-occupied label ("Owner-occupied profile for &lt;name&gt;") is present.

If any one fails, they are two Persons, and the pair is logged as a candidate for a later admin merge.

**A login linked to several tenant profiles is left unlinked**, and logged. It isn't attached to the most recently active profile, because that would be a guess at identity, and the Unit History screen will later print a name beside it. A login with no Person can still sign in, since nothing reads Person for authentication in Phase 0. These logins are resolved in Phase 1 with a small admin screen that shows the candidates and lets a human choose. An unlinked record is visibly incomplete. A wrongly linked one is invisibly wrong.

**Considered options.**
- Two Persons for every owner-occupier was rejected, because it throws away a fact the system already holds.
- Linking on email alone was rejected, because that is a guess.
