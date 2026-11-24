# ADR-022 — A Person belongs to one Company; made-up emails are not copied into Person

**Date:** 2026-11-06
**Status:** accepted. Amended 2026-11-06 by ADR-038: there is no placeholder pattern; "matches a placeholder pattern" reads **"is on a domain marked fabricated"** in the domain report.
**Answers:** Q0.7.

**Question.** Is a Person global or per Company? And what happens to Owner logins whose emails staff made up?

**Answer.**
- **A Person belongs to one Company.** The same human at two Companies is two Persons. Email and phone have no uniqueness rule on Person. Tenant isolation is what the entitlement design rests on. Two competing management companies must never see the same person's record, and in this market one landlord may well use two agents. If a cross-company link is ever wanted, it is added later as an explicit, consented link between two Persons.
- **Made-up emails aren't copied into Person.** Where a login email matches a placeholder pattern, `Person.email` is left empty and the address stays on the User, for sign-in only. Every such record is listed in the migration log so that it can be corrected. A made-up address in the identity record would one day be used to write to a real person who doesn't own it.
- **If no pattern is named,** emails are copied as they are and flagged in the log.

**Considered options.**
- A global Person shared across Companies was rejected. It is a privacy decision, not a modelling one, and it would be the wrong one.
