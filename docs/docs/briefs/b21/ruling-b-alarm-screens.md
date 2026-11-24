# Ruling B: the alarm screens, built and clicked

Built 15 November 2026, 08:55 to 09:35, as backlog item 10 of the owner's 05:20 note.
Clicked in the demo, signed in, not read from a log: `docs/demo/dayax/run9-alarms/`.

> "This is not a new feature. It finishes the ruling I gave last night: the catch must *raise an
> alert, not swallow quietly*. An alert written into a store that nobody reads is swallowing with
> extra steps, so B is the second half of a decision already taken."

**He was exactly right about the premise, and it was worse than "nobody reads it": nothing in the
codebase read it at all.** `PostingFailure` — written by the books' catch, by the WaafiPay
settlement, by the association's levy run and reconciliation, and by the Property Management start
change — had no reader anywhere in `src`: no controller, no route, no `findMany`. The same for the
process-wide catch's `AuditLog` PROCESS_FAULT rows, which had only a documented curl.

## What was built, and what was deliberately not

| His words | Built |
|---|---|
| "one list for platform staff, one for each company's administrator" | `/dashboard/admin/alarms` and `/dashboard/global/alarms`, two stores, two routes, two roles |
| "newest first" | Ordered by time, descending, a page at a time with an "Older alarms" cursor |
| "what happened, when, and who or what raised it" | The four facts on every row: what, the redacted detail, the time, the operation or fault kind that raised it, and the record it was about when there is one |
| "a way to mark one as seen, and nothing else" | One button. Idempotent: marking a marked alarm keeps the first mark. **No assignment, no comment, no e-mail — and no delete: an alarm store that can be emptied is one nobody can trust** |

## The two hard rules, and where each is held

**"A company's administrator sees only that company's alarms, never the platform's."**

- The Company comes from the session (`getCompanyIdOrRespond`). There is no `companyId` query
  parameter to send and no "all companies" value to guess.
- The Company's list reads `PostingFailure` only; the platform's reads `AuditLog` only. They are
  different models in different functions, so one list cannot reach the other's store by accident.
- The write end is guarded too: `markAlarmSeen` re-reads the alarm and matches it against the
  caller's own Company **before** writing. An administrator sending another Company's alarm id, or
  a platform fault's id, gets the same "That alarm does not exist" as for an id that was never
  real — so the screen cannot be used to learn that someone else's alarm exists.
- The platform list also excludes any PROCESS_FAULT row that somehow carried a Company, rather
  than trusting the writer's intention.

**"An alarm row must never carry another company's data, nor a secret — the redaction list you
already have applies to this screen as it applies to the log."**

Every piece of free text leaving the service goes through `redactText`, the same function the
process-wide catch uses. It is applied **on read**, not only on write, because `PostingFailure.errorMessage`
is stored raw by writers older than the redaction list: a message that reached the store with a key
in it is cleaned before it reaches a screen.

It is visible in the capture rather than asserted. The demo's WaafiPay row reads:

> the provider approved an amount that does not match: request apiKey=`<redacted>` merchantUid:
> `<redacted>` amount=640 currency=USD

The secret is gone; **the context is not** — the amount and the currency are still there, which is
the whole point of the rule the owner wrote for the log.

## Fifteen tests hold the rules

`src/services/alarms/alarm-feed.service.test.ts` tests what the service **asks the database for**,
not only what it returns, so a filter lost in a refactor fails the build rather than the review:
every `postingFailure` query carries the Company; a Company's list never touches `auditLog`; four
refusal cases (another Company's alarm, a platform fault from a Company, a Company's alarm from
platform staff, and a mark written under the wrong Company) each write nothing; redaction on both
lists; the seen-mark idempotent; the unseen count ignoring other Companies' marks; and paging.

## What it cost in the architecture

- One model, `AlarmSeen`, area **books**, collection `books_alarm_seen`. Nothing existing changed
  shape: not `PostingFailure`, not `AuditLog`. So **no frozen response moved** (ADR-018) and no
  migration is needed.
- `alarmId` is deliberately not a relation — one field cannot point at two stores.
- `AlarmSeen.seenById` needed **no** opaque-reference exemption: books may read platform, so it is
  an ordinary implied link. The architecture test said so itself when an unnecessary line was
  added, and the line was deleted.
- The two new admin routes are **not** PM's, so they are excluded from the PM route
  characterisation exactly as brief 8's, brief 9's and brief 15's non-PM routes already are. The
  448 recorded answers stay pinned, byte for byte, rather than being re-recorded around them.

## The bell is on

It shipped hidden on the owner's own principle — "a bell that opens nothing is a dead button" —
and his ruling said it ships with these screens. It is now a link to the right screen for the
signed-in role, carrying the number of alarms nobody has marked as seen, and it renders **nothing
at all** for the roles that have no alarm list, rather than a bell that would always read zero.

## Proved by clicking

1. Signed in as the company administrator: the bell reads **"Alarms, 2 not yet seen"** with a red 2.
2. **Clicked the bell** — not a typed URL — and landed on the list: two rows, newest first, with
   the redaction visible on screen.
3. Clicked "Mark as seen": the row became "Seen Nov 15, 2026, 09:22 AM", the header changed to
   "1 not yet marked as seen", and back on the dashboard **the bell read "Alarms, 1 not yet seen"**.
   After the second, the badge disappeared and the page read "Everything here has been seen".
4. Signed in as platform staff: the platform list, with its own count of 2.

**One of those platform rows is real.** While restarting the demo API I started a second copy on a
port that was already listening, and the process-wide catch recorded it:

> Uncaught exception — `[PROCESS_FAULT] UNCAUGHT_EXCEPTION Error (EADDRINUSE): listen EADDRINUSE:
> address already in use :::4215` — Nov 15, 2026, 09:07 AM

That row was written by the real catch, not by the demo seed, and this screen is the first thing
that has ever shown it to a human. The other three rows in the captures are demo rows I wrote in
the shape the writers produce, so the screen could be clicked; they are not real failures.

## Gates

| Gate | State |
|---|---|
| `npx tsc --noEmit` (API and web) | Clean |
| `npx vitest run src/services/alarms` | 15 passed |
| `npx vitest run src/architecture` | 163 passed — the model, the area register, the code map |
| `npx vitest run src/routes/admin/pm-routes-characterisation.test.ts` | 448 routes, both tests pass |
| `node scripts/business-day-zones.js` | 81 passed |
| Full `npx vitest run` | 2391 passed before the characterisation fix, with that one file failing; re-run after the fix |
| Web `npm run guard` | The single expected violation, the protected allowlist |
| **Live Mongo + golden master** | **Not run: the demo holds the run slot**, and his ruling is that "the demo keeps the run slot until the meeting is over". B touches no money path and adds no field to an existing model, but the gate is outstanding and B is **not landed** |
