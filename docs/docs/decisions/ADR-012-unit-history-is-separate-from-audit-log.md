# ADR-012 — Unit History is a core business timeline, separate from the audit log

**Date:** 2026-11-06
**Status:** accepted. Amended 2026-11-06 (round 4 Q4-12): renewals have their own event type.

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
