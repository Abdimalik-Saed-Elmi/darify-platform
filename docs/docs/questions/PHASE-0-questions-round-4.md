# Phase 0 questions, round 4 (from brief 5's spike work)

**Date:** 2026-11-06
**Status:** open. Every question has a default, and the work so far follows it. Under ADR-048 condition 4, an answer that contradicts the default means that piece is **redone**, not patched.

## Housekeeping (your action, not a decision)

**Q4-1. Delete two obsolete remote branches.** `spike/p0-step3-property` (`b795bf7`) and `spike/p0-step4-address` (`410ff9d`) on `sukaan-api` carry a harness fix that was superseded by `spike/golden-master-harness-r4`. The rebuilt work is on `spike/p0-step3-property-r4` and `spike/p0-step4-address-r4`.
- The agent was refused a force-push, and I didn't work around the refusal.
- *Default:* you delete both: `git push origin --delete spike/p0-step3-property spike/p0-step4-address`.

**Q4-2. Tier 2 commit messages.** The M1, M3, M2 and M9 commit messages point to `TIER-2-deltas.md` for the golden-master result, instead of stating it, as ADR-048 asks.
- A message-only rewrite exists locally as `spike/tier2-msg-rewrite-proposal` (`10f76c9`, trees identical). Publishing it needs a force-push.
- *Default:* leave the history as it is. The results are in the deltas doc, and the ledger re-ran them.

## Tier 2

**Q4-3. M2/M3 counter floor on first use.** The floor is the highest existing number, read when a Company's counter is first used. That replaces the cutover plan's separate seeding step (R2).
- The ledger accepts this on one condition: each Company's floor is printed before release, because a historical typo matching `RCP-YYYY-` would otherwise set the floor unseen.
- *Default:* accept, and add the floor print to the cutover survey (A3).

**Q4-4. The WaafiPay legacy callback** (query-string token, no signature, no amount).
- After RC2 it can no longer finalize a CANCELLED or FAILED transaction.
- It can still finalize a PENDING or PROCESSING one. That includes a transaction the signed webhook refused for a mismatched amount, as it could before M1.
- *Default:* retire it in Tier 2 once WaafiPay confirms every merchant uses the signed webhook. Until then, leave it.

**Q4-5. WaafiPay overpayments** are recorded and logged with `[WAAFI_OVERPAYMENT]`, with no durable row.
- *Default:* write a `PostingFailure`-style row, as RC2 does for refusals, before release.

**Q4-6. The cutoff window.** `indexes-up` now refuses a cutoff in the future (RC3), but still accepts one any distance in the past.
- *Default:* refuse a cutoff earlier than the release window that D1 fixes.

**Q4-7. Still open from the ledger review, before release:**
- a unit test for the WaafiPay reconcile alarm path;
- split corrections still let a payment take rent over once an invoice has one gateway payment (condition 5);
- M3's two extra characters on the printed PDF are unchecked.

## Phase 0 steps 3 to 7

**Q4-8. Two frozen-response shims.** Each was built independently on its own branch:
- steps 3–4 use a Prisma global `omit`, shared with the harness client (`a923c2c`);
- steps 5–7 use `src/lib/frozen-responses.ts`.

ADR-018 wants **one** named shim.
- *Default:* use the Prisma global `omit` (it hides new fields everywhere by construction), and fold step 5's list into it when the branches are replayed onto `phase-0/boundaries`.

**Q4-9. Step 4: Units have no address fields** in the schema, so there is nothing to copy for them. A Unit's address is its Building's Address.
- Two Buildings with the same address get one Address each.
- *Default:* accept. ADR-029's "one shared record" clause has nothing to apply to.

**Q4-10. Step 7: which screen is "Unit History"?** No screen has that title. The reference used is what the API already shows per Unit (`GET /units/:id/ownerships` and `/leases`: owner and lease periods).
- *Default:* those two lists. If you mean another screen (one that includes lease status, for example), step 7's event set is redone.

**Q4-11. Owner's Share representation.** It is stored as an integer in basis points (10000 = 100%), because the shares must sum exactly and a Float can't. Basis points can't hold 1/3 exactly.
- *Default:* basis points. Joint ownership is off in Phase 0 (ADR-004).

**Q4-12. Renewals.** A renewal or extension is written as a `CORRECTION` Unit Event, but ADR-012 keeps corrections for errors.
- *Default:* add a `LEASE_RENEWED` event type in step 7 before replay.

**Q4-13. Should staff users get a Person,** so that live Unit Events can fill `authorisedByPersonId`? Today it is null for live writes too.
- *Default:* not in Phase 0, but in Phase 1 with Role Assignments.

**Q4-14. Platform-area writers of user identity** (the company and global user screens) don't keep Person up to date. Doing so needs a platform → core crossing that the architecture test forbids.
- *Default:* a core port that platform calls, added in step 5 before replay, as a declared crossing.

**Q4-15. Owner-occupier profile edits.** Name and phone changes flow to the Owner's Person, but email doesn't.
- *Default:* keep email unsynced (ADR-026: `User.email` and `Person.email` are never synced).
