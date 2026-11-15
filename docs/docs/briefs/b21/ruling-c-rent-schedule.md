# Ruling C: a hand-made rent schedule on a flat not in Property Management

Built 15 November 2026, 10:10 to 10:45, as the next item in the owner's order after ruling B.
**Not landed** — see the gate at the bottom.

> "A hand-made rent schedule on a flat not in Property Management — refuse it. Yes. Same rule,
> same refusal sentence as a lease. A rule a lease respects but a hand-made schedule walks around
> is not a rule, it is a suggestion with a published workaround."

## The door that was open

`POST /leases/:leaseId/schedules` writes a rent schedule row by hand: a period, a due date and an
amount. It is the plan to charge rent. Nothing on that path read the Property Management role, so
a letting that a lease would refuse could be built one row at a time — the published workaround he
describes.

## What it does now

| | |
|---|---|
| **Refuses** | `UNIT_NOT_IN_PROPERTY_MANAGEMENT`, **409**, the same code a lease is refused by |
| **Says** | *"Unit 1 is not in Property Management for the days of this rent period, so a rent schedule cannot be made on it here. Add the unit to Property Management on its building's page for those days first. Nothing was changed."* — the lease's sentence, with the lease's last three words |
| **Judges** | **the days of the row's own period**: in force on `periodStartDate` and still in force on `periodEndDate`, exactly as a lease is judged over its own days. Never today — a row typed in November for August is judged on August |
| **Where** | In the transaction that writes the row, after claiming the Unit's letting guard (Brief 19's rule), so the row and a change to the Building's Property Management period cannot both commit on a stale view of each other |
| **Leaves alone** | A Building with no Property Management period: not one extra read, not one write |

**The edit, too** — the owner's own words were "this is the same shape as the lease-edit hole we
closed last night". `PUT /rent-schedules/:id` is judged **only when the edit moves the period**,
on the days it would move onto. A status, a note or an amount changes no days, so it is not
judged: moving nothing cannot move a charge outside Property Management.

## Two things deliberately not judged, and why

- **Regenerating a lease's schedule.** Those rows are the lease's own, and the lease was judged
  over its days when it was made and again whenever its dates were edited. Judging them again
  would be ruling J's mistake pointing the other way — refusing the paperwork of a letting that is
  already running.
- **A hand-made row on a running lease is still refused** when the Unit is outside Property
  Management for that period. **This is a judgement the owner may want to reverse, so it is named
  rather than hidden:** ruling J let an invoice trust a running lease, "narrowly… do not widen it
  beyond that". I did not widen it, because C is about the row that *invents* a new charge and J
  is about the document that *bills one already owed*. If he wants the exception here too it is
  the same helper and one call — `leaseAlreadyAllowedCovers` in `rent-invoice-unit.service.ts`.

## Tests: 21, at both levels

**The service, 14** (`src/services/rent-schedule-unit.b20.test.ts`), in the world rulings G and J
are tested in: refused by name and in the exact words; accepted inside the role; **judged on the
period and not on today**, both ways (a November row for August accepted on a role that ended in
October; a November row for December refused); a period that begins inside the role and ends after
it refused, because the whole period must be covered as a lease's is; a period that begins before
the Building's own period refused; a Building with no period untouched; a Company with no period
anywhere writing nothing at all; and a time of day never being the difference.

**The handlers, 7** (`src/controller/admin/rent/pm-role-rent-schedule.b20.test.ts`), which is the
half that matters most after ruling J's review found three refusals reaching the client as 500s:
409 with the code and **no row written**; the refusal is an answer and not a server error; the
same row accepted on a unit inside the role, with the row actually written; an edit that moves
nothing not judged even outside the role; an amount change not judged; an edit that moves the
period onto days outside the role refused **with the row unchanged**; and the same move allowed
inside the role.

Both test files seed a **running lease on the unit that holds no role**, so the "a lease is
running, so let it through" mistake cannot pass unnoticed.

## Gates

| Gate | State |
|---|---|
| `npx tsc --noEmit` | Clean |
| The 21 new tests | Pass |
| Full `npx vitest run` | **2414 passed**, 0 failed, 164 skipped. (One "unhandled error" is vitest's own reporter timing out — `Timeout calling "onTaskUpdate"` — not a test) |
| `npx vitest run src/architecture` | Passes; the new service is mapped to `pm` beside G's and J's |
| PM route characterisation | Passes, 448 routes unchanged: `/leases/:leaseId/schedules` is a PM route and its recorded answer is **identical**, because the fixture company has no Property Management period and the guard reads nothing |
| `node scripts/business-day-zones.js` | 81 passed |
| **Live Mongo + golden master** | **Not run — the demo holds the run slot**, under his ruling that it keeps it until the meeting is over. **So C is not landed**, like G and J before it |

## Where this leaves his order

B and C are built. **D is next** — two processes re-posting one company's supplier bills — and he
put it at 3 to 4 hours *with the ledger review*. It is a money path, and his own rule is to stop
cleanly between them rather than leave one half-built. This is that clean stop: C is finished,
D is not started.
