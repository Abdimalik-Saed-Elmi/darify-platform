# 90 — A cancel racing the reminder-send can leave a SENT bill that the money guard ignores

**Found by PR #73's review (ticket 81).** Not caused by that PR; reachable on `main` today.

**The race.** `apps/api/src/services/utility/utility-bill-reminder.service.ts` checks, around line
400, that a bill is `DRAFT` or `SENT` before sending — and then, around line 623, after the reminder
has been sent, writes `status: "SENT"` **without touching `isVoided`**. `isVoided` is the flag the
duplicate-live-bill index filters on (ticket 81), and the only writer that sets it is the cancel path
at `UtilityBillController.ts:847`, which sets `status: CANCELLED` and `isVoided: true` together.

So if a cancel lands **between** the check and the write:
1. the bill is checked as `SENT` — allowed;
2. the cancel runs — `status: CANCELLED`, `isVoided: true`;
3. the send completes and writes `status: SENT`, leaving `isVoided: true`.

The bill is now **SENT and live by every business rule, but `isVoided: true`**, so the index from
ticket 81 — whose filter is `isVoided: false` — does not cover it. A second live bill for the same
unit and period would be accepted. It also breaks the suite's invariant that `isVoided` and `status`
cannot drift, which is the property ticket 81's whole design rests on.

**Why it is a ticket rather than a footnote.** Ticket 81's read-only drift count (PR #73) will
*report* such a bill once it exists, but nothing *prevents* the race. And a status written without
its paired flag is exactly how a guard that depends on the pair silently stops guarding.

## What to build

- Make the send's write conditional on the state it checked — an atomic update whose filter requires
  `status ∈ {DRAFT, SENT}` (and `isVoided: false`), so a cancel that won the race makes the send's
  write match nothing rather than overwrite it.
- Or, if a send may legitimately follow a cancel, write `isVoided` in the same update so the pair
  cannot drift. Measure which matches the product rule before choosing — this is a product question
  (may a cancelled bill be re-sent?) and may need the owner.
- A test that reproduces the interleaving deterministically, red before and green after.
- Sweep for every other writer of `UtilityBill.status` that does not also set `isVoided`.

**Related:** ticket 81 (the index and its read-only drift count), ticket 74 (writes on unexpected
paths).

## Acceptance criteria

- [ ] The interleaving reproduced by a deterministic test, red before the fix
- [ ] The send's write cannot leave `status` and `isVoided` disagreeing; test green
- [ ] Every writer of `UtilityBill.status` enumerated, each shown to keep the pair consistent
- [ ] If re-sending a cancelled bill is a product decision, the owner's ruling recorded
