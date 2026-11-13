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
