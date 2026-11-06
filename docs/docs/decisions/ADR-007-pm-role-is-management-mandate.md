# ADR-007 — Property Management's role on a Unit is the Management Mandate

**Date:** 2026-11-05
**Status:** accepted

**Question.** Phase 0 asks for an effective-dated rental role per Unit. The code has no such concept: a Unit counts as managed simply because it exists, and `UnitFeeSettings` has no dates. What does "this Unit is in PM" mean?

**Answer.** It means the Unit has an active **Management Mandate**: the effective-dated agreement under which the Company manages the Unit for its Owner(s). The Mandate holds the Representative Owner, the Service Fee and recurring fees (`UnitFeeSettings` moves under it), and the Management Charge rate. A Lease may start only while the Unit has an active Mandate. Units the Company owns itself get a Mandate with the Company as Owner, so the Company must be representable as a Person (organisation). Phase 0 backfills one open Mandate for each Unit that hasn't been deleted (see the amendment), starting from the Unit's earliest Ownership or Lease date.

**Considered options.**
- "The role means the Unit is being let" was rejected. It can't represent a vacant Unit the company is still marketing, or an owner paying between tenancies.
- A dates-only flag was rejected. Fee changes would have no history.

**What changed because of it.** The roles for the other lines follow the same pattern: in `assoc`, the Unit's Association membership; in `sales`, a Listing or Sale. A Mandate and an Association membership can be active on the same Unit at the same time.

**Amendment (2026-11-06, ADR-023, answering Q0.8).** "Head office" is a label on a building, not a statement about who owns it. The earlier wording ("including head-office buildings") assumed otherwise and has been removed. The demo company's head office is a residential block with privately owned flats. Head office plays no part in the Mandate backfill. Every Unit that hasn't been deleted gets an open Mandate, and those whose Representative Owner is the Company only because no Owner was recorded carry `origin: backfill_assumed`. A change of Owner closes the Mandate and opens a new one, and backfilled closed Mandates carry `fees_are_assumed: true` (ADR-025).
