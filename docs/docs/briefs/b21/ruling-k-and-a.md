# Rulings K and A, built — and what their ledger review changed

Phase 1 items 2 and 3. Built 15 November 2026, 14:30 to 15:05, after ruling D.

---

# Ruling K: the fee follows the role, the rent follows the lease

> "Rent is genuinely owed, so allow it; the Service Fee is not owed before the role, so refuse it."

## The case

A lease that began **before** its unit's Property Management role did — the normal shape when a
building is ticked into Property Management in the middle of a letting, because roles are dated
from the tick and cannot be back-dated before the building's period began. The hand screen refused
those arrears; the automatic bulk run raised the very same ones with no role check at all. Ruling
J's complaint, pointing the other way.

## What it does now, in two halves

**The rent.** `leaseAlreadyAllowedCovers` lifts the refusal when **either** ruling J's question is
yes (the unit was in the role on the lease's first day — unchanged) **or** ruling K's is: the days
billed are **before the unit's role ever began** and the unit is in Property Management **today**.

**The fee.** `postOwnerRentCollection` now takes the invoice's own **rent periods**, and the
Service Fee and additional fees are taken on the share of the rent whose periods begin on or after
the day the unit's role began. The owner is credited the rent in full either way, and the reason is
written on the rent row an owner statement shows.

## Its ledger review found two MUST-FIX, both losing company income silently

**1. I judged the invoice's SPAN, not its rent periods.** The bulk run puts back rent and the
current month on **one** invoice, whose `periodStartDate`/`periodEndDate` is only their span. So an
invoice of July+August+September (before the role) plus November (managed) forfeited the **whole**
fee — including November's, a month the company plainly managed. One-directional: the fee was
never over-taken, only lost. Now each rent period is judged on its own and the fee is taken on the
managed share.

**2. "Not covered by the role" also refused the fee for days AFTER the role ended** — which ruling
J says is owed, in a sentence sitting in the same file: *"the service was agreed when the lease
began, so the fee is owed"*. Ruling K is about **before** the role, and I had quietly reversed J.
The test is now the day the role **began**, which gives the ruled answers unchanged and leaves J's
alone. It also matches what the Management Charge run already does — a period is judged on its own
first day (`owner-invoice.service.ts`) — and ADR-046's whole-period rule.

**And one the review found in the rent half**: asking only "is the unit managed today" also opened
the **gap** between two periods — a building ticked, untickled and ticked again, with a lease begun
in the gap and an invoice for the gap's days. Nobody ruled on that, and ruling G refuses it in
spirit. Shut by the same "before the role began" test.

**Three more, taken:** the reason is now written on the ledger row rather than only logged
(a dispute a year later has a document, not a log line); the role read claims the unit's letting
guard, as every other role read inside a money transaction does (Brief 19's rule — a payment on an
invoice reached it with no claim at all); and the wiring is proved.

**The review also cleared, explicitly:** the books take the fee figure the ledger returns and never
recompute it, in every branch including the idempotent return and every re-post; no fee can be
taken twice through the correction path; nothing downstream derives a fee; and the unreadable-dates
guard is the right shape.

## My first attempt was wider than the ruling, and the tests said so in a minute

Dropping ruling J's question entirely would have allowed rent on a unit that **never** held a role
and on a lease that began **after** the role ended. Both are ruling G's and ruling J's ground. The
existing tests failed immediately, which is the argument for having written them.

## Tests: 16 for the fee, 7 for the rent

The fee half (`src/services/ruling-k.b21.test.ts`): a period wholly before the role takes no fee
while the owner is credited in full; a period inside takes it; the straddle takes none; **back rent
and the current month on one invoice take the fee on the managed month only**; **a period after the
role ended still pays**; a unit that never held a role keeps the old behaviour; no period, a
building with no period, and an unreadable period all keep it too; the additional fees follow the
same rule; what it returns is what it wrote; an already-posted collection is not re-priced; the
reason is on the row; the guard is claimed; and **two end-to-end cases through `recordPaymentInBooks`**
— written because the review found that deleting the line that passes the periods left the whole
suite green. Deleting it now fails three tests, checked by deleting it.

The rent half, beside ruling J's own cases: July's arrears allowed on the running lease; refused
with no lease named; refused on a unit that never held a role; refused on a unit whose role has
ended; refused for days the lease does not cover; refused on an expired lease; and **refused in the
gap between two periods**.

---

# Ruling A: the refusal now names the way forward

> "Keep the refusal and name the flat… **One thing to find out and tell me: can the user end the
> building's period and tick again from the later date?** … If it works, say so in the refusal
> sentence — a refusal that names the way forward is worth three that only say no."

**It works. I walked it through the real services before writing a word of it into the sentence**
(`building-start-change.b19.test.ts`, the "ruling A" block):

1. Ticked 1 October with flats 7 and 8; flat 8 taken out on 20 October.
2. Moving the start to 1 November is refused — `START_MOVE_CLOSES_ENDED_ROLE`, as you ruled.
3. **Ending the building's period on 20 October, then ticking again from 1 November, is accepted.**
   Afterwards there are **two** periods on record (1–20 October, and 1 November open) and flat 8
   holds **two** roles: its closed October one, untouched, and a new one from November. Nothing was
   deleted, nothing shortened, and the gap is visible.

**One condition, which the sentence now carries:** ending the period is itself refused while a
letting is still open (`BUILDING_HAS_OPEN_LETTINGS`), so the lettings must be settled first. That
is in the refusal rather than left to be discovered.

The refusal now ends:

> …A unit's ended time in Property Management is never deleted or shortened to make room. Choose a
> start date on or before 2026-11-12. **To start later instead, end this building's period and tick
> it again from the later date: that keeps the ended time on record and leaves an honest gap,
> rather than rewriting it. Every letting on the building must be settled before its period can
> end.** Nothing was changed.

---

## Gates for both

| Gate | State |
|---|---|
| `npx tsc --noEmit` | Clean |
| Full suite | **2445 passed**, 0 failed |
| `npx vitest run src/architecture` | 165 passed |
| PM route characterisation | 448 routes, unchanged |
| `node scripts/business-day-zones.js` | 81 passed |
| Live Mongo + golden master | Run as one set with ruling D |
| **Ledger review** | Run on K; its findings fixed and listed above. Ruling A moves no money and changes one sentence and one test |
