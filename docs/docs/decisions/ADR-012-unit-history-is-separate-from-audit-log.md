# ADR-012 — Unit History is a core business timeline, separate from the audit log

**Date:** 2026-11-06
**Status:** accepted. Amended 2026-11-06 (round 4 Q4-12): renewals have their own event type. Amended 2026-11-23: a buyer of an occupied Unit is told the rent on the lease he inherits.

**Question.** Phase 0 requires an append-only Unit History that survives any Module being switched off. The existing `AuditLog` records technical before-and-after JSON and can itself be soft-deleted. Is Unit History the audit log, or something new?

**Answer.** It is something new: a core timeline of **Unit Events** in business language. Each event holds:
- the date
- the event type
- the Module that wrote it
- the Persons involved
- a self-contained summary snapshot

An event never references module tables, so it still reads correctly when that Module is switched off. Modules write through one core service. Events are never edited or deleted, and an error is fixed by a later *Correction* event. Phase 0 backfills events from existing Ownerships and Leases.

**Visibility.** Who may read which events across lines is decided by role, in the service layer. Real Estate sales agents see only ownership events (Ownership began and ended, Sold, Derived from), never tenancy, arrears or eviction events.

**Considered options.**
- Filtering the audit log was rejected. It is technical, soft-deletable, and its payloads point at module records.
- Skipping the backfill was rejected, because it is the cheapest it will ever be while only two event sources exist.

**Amendment (2026-11-06, round 4 Q4-12): `LEASE_RENEWED`.** A lease renewal or extension is written as a **`LEASE_RENEWED`** Unit Event, not as a *Correction*. Correction stays reserved for fixing an error, as above.

A renewal recorded as a correction would poison any later reading of the event stream: every renewal would look like a mistake. Step 7's spike wrote renewals as `CORRECTION`. The rehearsal replay adds `LEASE_RENEWED`, and step 7's rebuild check justifies it like the other types (ADR-032).

**Amendment (2026-11-23, 22:35): a buyer of an occupied Unit is told the rent on the lease he is inheriting.**

The owner, overruling the visibility rule above for this one case, and asking that the reason be
recorded rather than the exception alone:

> *"A buyer of an occupied unit is buying the landlord's side of that lease. **The rent is a term of
> the asset, not a fact about the tenant.** Withholding it from the person acquiring it is the fault,
> not the protection — and it is what made a threshold look load-bearing. **Block the nothing;
> disclose the rest.**"*

**What this changes, and what it has not yet changed.** `readTenancyDisclosure`
(`src/areas/pm/tenancy-encumbrance.ts`) carries `subjectToTenancy` and `tenancyEndsOn` and
deliberately no rent, citing this ADR. **The ruling is that it must also carry the rent on the lease
the buyer would inherit. That is not built.**

*Corrected 24 November 2026 (queue L6). This paragraph said "It now also carries the rent", in the
present tense, as though the code had been changed. Measured on `origin/phase-0/boundaries`
`324c21cc`: the function returns booleans and a date, and two of its own comments still say "no
tenant, no amount, no rent, no arrears"; `RENT_FREE_LEASE_INHERITED` appears nowhere in the
repository. An ADR that says a thing is done when it is not is worse than one that says nothing —
somebody reads it and stops looking. The disclosure is built in the lease lane; until then this ADR
records a ruling, not a change.*

**What it does not change, and the line is exact.** The visibility rule above stands for everything
else: Real Estate still sees only ownership events, never tenancy, arrears or eviction events, and
still never sees the tenant. **The rent figure is disclosed; the tenant is not.** This is one term of
one lease, told to the one party who is about to become that lease's landlord — not a widening of what
sales may read about a tenant.

**Why it was raised at all.** A handover refusal (`RENT_FREE_LEASE_INHERITED`) was built to stop a
buyer inheriting a zero-rent lease while paying the flat Management Charge every period, because
nothing told him. Testing `rentAmount <= MONEY_EPSILON` left an evasion at `0.01`, and the question
"where does a real rent begin" has no defensible answer — every threshold has an outside, and a $1
lease argument is unwinnable. The owner's answer was that the question was the wrong one: **the
threshold only looked load-bearing because the disclosure was silent.** With the rent disclosed, a
lease at `0.01` passes the blocker and arrives in the buyer's own figures, which is where it should
have been settled. The blocker stays for a deliberate zero, and no floor is named.
