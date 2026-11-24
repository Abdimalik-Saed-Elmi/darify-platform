# ADR-026 — Identity details move to Person; the login email and the contact email are separate

**Date:** 2026-11-06
**Status:** accepted
**Answers:** Q0.11.

**Question.** After the Person backfill, where do a person's details live?

**Answer.** Identity details move to Person in ADR-005's order: copy them, repoint readers and writers, prove the move, then drop the old fields in a separate commit.

| Moves to Person | Stays on Tenant | Stays on User |
|---|---|---|
| name, title, gender, email, phone, ID type and number, passport, nationality, birth date, photo | emergency contact, references, occupation, employer, notes | email and name, for sign-in |

**A rule, stated so that nobody "fixes" it later:** `User.email` is a sign-in identifier, and `Person.email` is a contact address. **They may differ, and neither is synced to the other.** They answer different questions: who is logging in, and where to write to this person. Treating the difference as drift and reconciling the two would break one or the other.

**Considered options.**
- Keeping both copies was rejected, because it creates two sources of truth.
- Leaving the fields where they are until Phase 1 was rejected, because it puts off the thing Phase 0 is for.
