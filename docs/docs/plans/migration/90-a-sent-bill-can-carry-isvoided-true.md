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

## Outcome (6 Dec 2026, branch `fix/90-reminder-race`)

**The race, measured.** Confirmed at `utility-bill-reminder.service.ts`: the check is at line ~396
(`deliverUtilityBillChannels`, `mode === "send"` requires DRAFT or SENT), every message goes out in the
channel loop after it, and the write at line ~623 was `prisma.utilityBill.update({ where: { id } ... status:
"SENT" })`. A second instance of the same race is in `UtilityBillController.sendUtilityBill`'s portal
branch (no channels): checked DRAFT, then `update` by id to SENT.

`apps/api/src/services/utility/utility-bill-reminder.race.mongo.test.ts`, on a throwaway local mongod
(replica set, its own `_test` database, dropped before and after; every SMS/WhatsApp/email sender stubbed).
The interleaving is deterministic: the cancel route's exact write runs INSIDE a stub the send path calls -
the email sender (cancel lands while the message is out) or the SMS-actor lookup (cancel lands after the
check, before the first message). JSON reporter, against `main`'s service, the same test file:

| case | before | after |
|---|---|---|
| cancel while the message is out | **red**: `{ status: 'SENT', isVoided: true }` | green: CANCELLED / true |
| cancel after the check, before any message | **red**: email sender called 1 time | green: 0 calls |
| reminder, cancel after the check | **red**: email sender called 1 time | green: 0 calls |
| conditional write refuses a cancelled bill (portal path) | red (no such write) | green, document unchanged |
| control, no cancel; legacy bill with NO `isVoided`; `isVoided: null` | green | green |

Before: 4 passed, 6 failed. After: 10 passed, 0 failed.

**The fix.** `markUtilityBillSentIfStillSendable(billId)`: `updateMany({ where: { id, status: { in: [DRAFT,
SENT] } }, data: { status: SENT, sentAt } })`, count 0 = the cancel won, nothing written. Both writers use
it; the controller answers 409 `BILL_CANCELLED_DURING_SEND` when it loses. Mongo and PostgreSQL both apply
filter and update to one row atomically, so **no window remains for the status pair**. The send loop also
re-reads the bill before every message and stops if it is no longer sendable.

**Why the where does not name `isVoided` - measured, and the first attempt was wrong.** The first version
filtered `isVoided: { not: true }`. On the real mongod it refused to send a legacy bill that has no
`isVoided` field (`expected false to be true`). Probed: Prisma's `isVoided: false`, `isVoided: { not: true }`
and `NOT: { isVoided: true }` all skip a document lacking the field (they match `false`, and `false,null`
for the last two), and `isSet` is refused on a required field (`Argument isVoided is missing`). Under the
owner's ruling (missing = null = not set = not voided) every such filter is wrong, so the where names the
status only. That is sufficient: the only writer that sets `isVoided: true` is the cancel route, and it sets
CANCELLED in the same update. The probe is kept as a test, so a Prisma change that alters it goes red.
The write never sets `isVoided` either: setting `false` would pull a legacy row into the partial unique
index and could fail an ordinary send on a pre-existing duplicate.

**What remains.** A message already handed to a provider cannot be recalled: a cancel landing between the
per-message re-read and the provider call (one DB round trip plus the provider request) still lets that one
message go out. The bill then stays CANCELLED, and the route says so (409, with the per-channel results).

**Every writer of `UtilityBill.status`, and the pair:**

| writer | status | isVoided | pair |
|---|---|---|---|
| create, `UtilityBillController.ts` ~205 | DRAFT | default false | consistent |
| edit, ~537 | not written | not written | unchanged |
| portal send, ~675 | DRAFT/SENT -> SENT, now conditional | not written | consistent (was the race) |
| channel send, service ~623 | DRAFT/SENT -> SENT, now conditional | not written | consistent (was the race) |
| mark paid, ~789 | DRAFT/SENT -> PAID, already conditional | not written | consistent |
| cancel, ~842 | -> CANCELLED | true, same update | consistent |
| `backfillIsVoided` (`bill-index.ts`) | not written | from status | consistent by construction |
| `purge-company-data.ts` | deleteMany | - | - |

Not in this ticket, noted: the cancel route's write is unconditional, so a cancel racing mark-paid can
cancel a bill that just became PAID (the pair stays consistent; whether a paid bill may be cancelled is a
money question for its own ticket).

**Product ruling.** Not needed: no path re-sends a cancelled bill (both send routes refuse CANCELLED up
front), so the conditional write matches the existing product rule.

**Comparator lane.** Not re-run: no read route changed. The utility-billing lane's 15 routes are reads;
`send-context` and `reminder-context` build through `buildUtilityBillDeliveryContext`, which this change does
not touch. Only the POST send/reminder paths changed, and only under a race.
