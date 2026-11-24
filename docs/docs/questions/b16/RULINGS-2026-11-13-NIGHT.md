# The owner's two rulings and the standing protocol, Friday 13 November 2026, night

Given in answer to the two decisions left open in `RULINGS-2026-11-13-EVENING.md`. Two messages; both are the owner's, word for word.

---

TWO RULINGS.

1. CHANGE START DATE — build it, with the ledger review. A mistyped start with no
   correction forces people into deleting and recreating, which loses the history the whole
   design exists to keep.
   On your question about existing invoices, the two directions are not the same:
   - MOVING THE START EARLIER opens days and invalidates nothing. Allow it.
   - MOVING THE START LATER would strand invoices already raised for days the service was
     not running. Refuse it, and name the invoices in the refusal.
   Record who changed it, from what, to what, and the reason — and mark the row as a
   correction, so a reader can tell a back-dating from an original entry.

2. PROCESS-WIDE CATCH — yes, with one condition that matters more than the catch itself.
   A blanket catch is how a system stops crashing and starts lying. So it must:
   - log the whole context loudly, hiding nothing;
   - raise an alert, not swallow quietly;
   - never let a money operation that failed half-way continue silently — it ends in a
     known state or it is refused.
   A system that stopped crashing and began being quietly wrong is worse than one that
   crashed.

AND FROM NOW ON: docs/owner/PROTOCOL.md. Write docs/owner/TO-OWNER.md at the end of every
run — one page, four sections, every decision carrying its measured cost or the words "not
measured". I read it directly from the folder and write docs/owner/FROM-OWNER.md back.
Nothing is pasted in either direction any more.

---

Read docs/owner/PROTOCOL.md. From now on it is standing, and it replaces pasting terminal
output to the owner.

At the end of EVERY run, without being asked, overwrite docs/owner/TO-OWNER.md and push it.
One page, four sections, as the protocol says. Every decision carries its measured cost, or
the words "not measured".

At the START of every run, read docs/owner/FROM-OWNER.md first and record its rulings in
docs/questions/ word for word, as you do today.

Confirm you have read the protocol, then write TO-OWNER.md now from where things stand
tonight.

---

## How each is being carried out

| Ruling | Work | Review |
|---|---|---|
| 1 | A "change start date" action on a saved Property Management period, with a reason. Earlier: allowed. Later: refused when invoices exist in the days closed, naming them. The record holds who, from, to, the reason, and is marked a correction. | ledger |
| 2 | A process-wide catch for an unhandled rejection or exception: the whole context logged, an alert raised, and a check that no money operation continues half-way. | ledger |
| Protocol | Read. `docs/owner/TO-OWNER.md` written tonight and at the end of every run; `docs/owner/FROM-OWNER.md` read at the start of every run. | none |

## How each ruling was carried out (Saturday 14 November, 01:40)

Landed: sukaan-api `phase-0/boundaries` `5340557`; sukaan-web `phase-0/screens` `980bfa1`. Gates on the landed API: tsc clean; unit 2310 passed, 0 failed; business-day 81/81; live MongoDB 194/194; golden master 28/31, line for line as before. Web: tsc clean, build ok, guard ok. The run was cut by a usage limit in the middle and resumed; nothing was lost. Reports: `docs/briefs/b17/startdate-*.md`, `catch-*.md`.

### 1. Change start date

`POST /admin/pm/buildings/:buildingId/attachment/start` with the new date and a reason; on the web, a "Change start date" button beside "Change units" on the Businesses step (one new component, modelled on the End dialog).

- **What moves:** the building's open Property Management period, and every flat whose time in Property Management began on the old start. A flat added later keeps its own date, unless a later start would pass it.
- **Earlier:** allowed. Refused only where it would run into an earlier closed period of the building, or an earlier time of the same flat. No other floor.
- **Later:** refused while anything stands on the days it would close: owner invoice lines, rent invoices, leases, reservations, expenses and supplies charged to the owner, other owner charges, rent schedules. The refusal names up to five and counts the rest, and gives the latest start that is possible.
- **The record:** inside the same transaction, one correction entry on every flat of the period (who, old start, new start, reason, whether the flat's own date moved), marked CORRECTION, and an audit row with action CORRECTION. A reason is required.
- **The same instant:** an owner invoice (run or hand-made), an expense charge and a supply charge now claim the same per-flat guard as the move, so a charge and a later move made together cannot both succeed. A second check runs after the move and raises an alarm if anything is found.

Ledger review, three rounds. Found and fixed: a High (a flat already taken out before the new start was not checked, so its invoice was not named); a Medium (the record was only an audit row written afterwards); a Medium (the same-instant race was only detected, then only partly; now prevented). Final verdict: LAND.

One decision taken for you, as the smaller safe option: a flat that was ticked with the building and later taken out blocks a later start even when nothing was billed on it. Its recorded time is never shortened or deleted. It is decision A in `docs/owner/TO-OWNER.md`.

Clicked on the demo: the dialog opened with 1 Sep 2026; a move to 1 December was refused, "12 documents already stand on days before it ... invoice INV-26-000004 (Unit UNIT 10) ... the lease on Unit UNIT 10 from 2026-11-01 and 7 more ... Nothing was changed." Through the API: no reason, refused; 1 August, accepted; back to 1 September, accepted.

Left: the period row itself carries no correction mark (needs a database field); Real Estate and Association periods have the same gap; an expense edit that moves its date onto closed days is not re-judged.

### 2. The process-wide catch

One file holds the policy, `src/lib/process-fault.ts`.

- **A promise that fails with nobody waiting for it:** logged in full (name, message, stack, code, every property, the whole chain of causes), an alert row written, and the process keeps serving.
- **An error thrown outside any promise:** the listener is closed, it is logged and alerted the same way, and the process exits within 3 seconds for the supervisor to restart. After such an error the state is unknown, so it does not keep serving.
- **Repeats:** the first occurrence is always reported in full; every repeat gets its own log line; only the alert rows are limited (one per fault per minute, with a count). Counts are written out before any exit.
- **The alert:** an audit row with no company, which only platform staff can read (it holds stack traces).
- **Your third condition.** The builder and, separately, the reviewer searched the code for promises that nothing waits for. Exactly one that runs today touches money: the background books catch-up. It catches everything, posts each record in its own transaction, raises the books' alarm and retries. No path was found where an escaped failure leaves a money operation half-done and continuing. The reviewer's words: met, "as far as a read can show".
- **So that it stays true:** a build check now lists today's 42 such places and fails when a new one is added.
- **The one exception to "hiding nothing":** payment credentials and wallet numbers are removed from the log and the alert, by name. Amounts, reference ids, invoice ids and company ids are kept.

Ledger review, three rounds. Found and fixed, all Medium: a repeat was counted but not logged; counts were lost on exit; credentials could reach the stored alert; a fault's own log line waited on the database. Final verdict: LAND.

Left: the alert reaches nobody unless someone looks (decision B in `TO-OWNER.md`); no request context, so the alert cannot name the company or route; five places leave a request hanging when an error escapes (not money); the scheduled jobs, switched off today, log a failure but raise no alarm.

### The demo

Running on the landed code with the same data. Steps 23 to 26 clicked again: $333.00, $720.00, three businesses, Hassan's four flats. Step 28 (the dialog) added to the click script. The trial left four correction entries on the Dayax flats' histories; the period again reads "since Sep 2026".

### Agent time for these two rulings

About 68 minutes on Fable (two builders, seven turns), 35 minutes on Opus (two reviewers, six turns), 2 minutes on Sonnet (the dialog).
