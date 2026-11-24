# ADR-003 — Person is the core identity; Tenant, Owner and Buyer are roles; User is only a login

**Date:** 2026-11-05
**Status:** accepted

**Question.** Identity is split today. An Owner is a `User` (a login with a single role and a required unique email). A Tenant is a separate per-Company profile with an optional `User` link. A human who rents, then buys, then becomes an Association Owner would be several unrelated records. What is a Person in core?

**Answer.** `core.Person` holds identity. Tenant, Owner, Buyer and Association Member are module roles that reference a Person. A `User` is a login linked to at most one Person. Phase 0 backfills one Person per existing `Tenant` and per owner-`User` and does not merge duplicates. Merging is a later, explicit, audited admin action.

**Considered options.**
- Deduplicating in Phase 0 was rejected. It changes behaviour and can't be safely undone.
- Keeping `User`/`Tenant` and adding a party record per module was rejected. People would have no history across lines, and the combined owner statement couldn't know who is who.

**What changed because of it.** Existing references keep their meaning. `Ownership.ownerId` still points at a `User`, and `personId` is added beside it, not in its place.

**Clarification (2026-11-06, ADR-024, answering Q0.9).** "No merging" bans *guessing*. An owner-occupier Tenant profile that the system itself created from a specific Owner is linked to that Owner's Person when four conditions all hold (the system's own flow, the same Company, the same non-placeholder email, the owner-occupied label). That is reading a recorded fact, not deduplicating. A login linked to several tenant profiles is left without a Person. Persons are per Company (ADR-022), and identity details move to Person (ADR-026).
