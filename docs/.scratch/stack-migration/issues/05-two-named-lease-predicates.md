# 05 — The two named lease predicates, with a partition test

**What to build:** Two questions about a lease, each with one named answer and a sentence saying which question it answers. "Has this lease ended?" is status only (`ENDED_LEASE_STATUSES`) - the date says when, never whether, because a move-out date is writable on an active lease and only termination ends a lease. "Is the tenant still in the unit?" is the move-out date falling back to the end date, for holds, showings and keys. Money reads the first, always. Queue rows L1 and L2.

**Blocked by:** 02 - Make the whole-suite gate answer for itself.

**Status:** ready-for-agent

- [ ] Both predicates exist, each carrying the sentence naming its question above it
- [ ] `INHERITABLE_STATUSES` is deleted and computed as the complement of the ended statuses
- [ ] A test proves the two sets partition the lease status enum, so a status added next year lands in exactly one and cannot land in neither
- [ ] Every money read goes through the status predicate
