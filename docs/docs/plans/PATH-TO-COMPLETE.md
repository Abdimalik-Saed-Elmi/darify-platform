# The path to complete

Owner's plan, 15 November 2026. This is the whole remaining road from here to a
system I am willing to put real data into. It is written once so that nobody has
to ask "what is left" again: **what is on this list is what is left.** Anything
not on it is out, and section 9 says what is out and why.

---

## 1. What "complete" means — three sentences, and they are the test

A thing is not complete because it was built. It is complete when these three are
true, and each one is checkable by someone who was not here:

1. **Nothing can be recorded that cannot afterwards be corrected.** Every record a
   person can create, a person can correct or withdraw, and the correction leaves
   a trace saying who, when and why.
2. **No money moves without a role check, and the build refuses the twelfth
   exception.** Not a review that catches it — a build that fails.
3. **Every screen a client will meet has been clicked on a landed build**, and the
   Features Guide shows what exists rather than what was planned.

Until all three are true, "finished" means "finished for now", and I will keep
being told about an eleventh door and a twelfth.

---

## 2. Phase 1 — the money paths that are already ruled

In order, stopping cleanly between them as you did after C.

| # | Item | State |
|---|---|---|
| 1 | **Ruling D** | Ruled, not started. You put it at 3–4 hours with the ledger review |
| 2 | **Ruling K** | Ruled: rent is genuinely owed, so allow it; the Service Fee is not owed before the role, so refuse it |
| 3 | **Ruling A** | Ruled, not started |
| 4 | **The flat-charge automatic raise** | **Measure first, build after my word.** A flat service charge is never raised by itself today — waste needs a row typed per unit per period |
| 5 | **Internet** | Go, in the order you set out, after 4 is decided |

**The rule that governs all five:** a half-built money path is worse than an
unstarted one. If a phase runs out mid-path, stop at the last clean point and
write down where it is.

---

## 3. Phase 2 — un-record. This is the one that cannot wait for real data

**DEF-1: the system can record but cannot un-record.** A photograph, a unit
history entry, a person. On the demo the cure was rebuilding the database. **On
live data there is no rebuild.** The day data becomes real, this stops being an
inconvenience and becomes permanent.

What I want, and I want it to be one shape wherever it is applied:

- **Correction, not deletion, wherever money or history is involved.** The record
  stays; a correcting record stands beside it; both are visible. The pattern
  already exists in the books — follow it, do not invent a second one.
- **Deletion only where nothing has ever depended on the record** — a photograph
  uploaded by mistake, a person who was never attached to anything. Everywhere
  else, withdraw rather than delete.
- **Every removal leaves a trace: who, when, and why.** The "why" is a required
  sentence, not a dropdown. A correction with no reason is how a dispute becomes
  unanswerable a year later.
- **Nothing is removable in bulk.** One at a time, each with its reason.

**Report before building**, as its own item: the full list of record types a
person can create today, each marked *correctable*, *withdrawable* or *neither*.
I will rule on the list, not on a description of it. That list is the most
valuable document in this phase and it is worth a whole session on its own.

---

## 4. Phase 3 — the pinned build check

Ruling I. Eleven money paths were found by accident, one at a time, over weeks.
The build check is the only thing standing between us and the twelfth.

A planted ungated money writer must **fail the build** — not a lint warning, not a
review note. When it lands, the honest sentence in the report is not "we fixed
eleven"; it is "a twelfth cannot be added silently".

---

## 5. Phase 4 — give the silent failures a voice

Ruling B gave the alarm store two readers. Now give the things that fail quietly a
writer:

- **The scheduled jobs raise no alarm.** They now have somewhere to raise it.
- **Five places leave a request hanging when an error escapes.** The request must
  end — with a refusal the client can read — and the escape must reach the alarm
  store.
- **A refusal can still reach the client as a server error in two pre-existing
  places.** A refusal is an answer, not a crash. Your J review found three of
  these; these are the last two.

---

## 6. Phase 5 — the trading profit and loss. Design first, and I rule before a line

Buy at 100, sell at 120. **It is the main business and the system does not
recognise it**, which is why $52,000 sits in "Owed to Sellers" looking like a
debt. Design and cost, not the build: bring me a design I can rule on, with its
measured cost, and the three or four questions you cannot answer without me.

---

## 7. Phase 6 — the first live act is a company signing up

**Guided onboarding of a new company: decided, never built.** Deployment is not
"the software is on a server"; it is "a company can start using it". Today the
first thing a new client meets does not exist.

What it must get them to, without anyone from us typing for them: a company, its
plan, its first building, its first unit, and one person who can sign in. **If it
cannot do that, the deployment is a demonstration, not a go-live.**

---

## 8. Phase 7 — the interface, finished

- **The manager's dashboard** — the design is approved; build it.
- **Usage & collections** — fifteen values, the largest thing on the dashboard I
  have never ruled on. Send me the capture; I rule; you build.
- The remaining sweep items, the five money tables' cuts, and whatever the
  headings measurement leaves behind.
- **Features Guide v6**, with the capture tool taught to photograph a dialog, then
  the demo story clicked end to end **on a landed build**.

---

## 9. What completion does **not** include

Named so that nobody adds them quietly, and so that "complete" keeps a meaning:

| Out | Why |
|---|---|
| **The 7341 hard-coded colours / the dark switch** | A migration of its own. The switch stays hidden; the tokens are right. I will schedule it |
| **The building-level owner** | Eighteen engineer-days and nineteen open questions |
| **The six transfer directions** | Each has its own entry conditions; one button would be wrong |
| **A yearly association budget levied by month** | Money code; a budget is entered a month at a time until then |
| **R9-24**, the expense category and its ledger link | Nine engineer-hours against the line it sits on |
| **Folding the six role checks onto one shape** | Thirty-five hours for consistency, not safety. The six work |
| **A per-company service-type catalogue** | 365 sites. Internet ships as an enum value first; this is a later decision with its number in front of me |

---

## 10. Deployment — struck, 16 November 2026, 01:10

**Everything that was on this list is out of scope**, in the owner's words: *"Backups and the
tested restore, how the live server runs the API, the file store, the baseline re-capture, the
first-real-data gates as tasks, `useCompanyTheme` — all of it… Do not measure it, do not plan it, do
not raise it in a report. It comes back when I say the word 'deployment' and not before."*

The list that was here is not deleted from the record — it is in
`docs/questions/b16/RULINGS-2026-11-16-0100-0110.md` with the note that struck it, and in this
file's history.

**The one line that stays:**

- **Rotate the four leaked database credentials.** Kept because it is not deployment work: *"it
  closes a door that is open today, in minutes, and it does not wait on a server, a plan or a
  date."*

**Three things the owner still owes, because they are content and not deployment:** the corrected
logo file, the e-mail footer (phone, e-mail, postal address), and the real plan limits.

**`FRONTEND_URL` went out with the rest** (01:10, superseding the 01:00 note that would have added
it here). The finding stays written where it was found:
`docs/briefs/b21/user-guide-first-five.md`.

---

## 11. How this runs

- **Take the phases in order.** Within a phase, your own order.
- **Never stop because a note ran out.** Finish an item, write its line, take the
  next. This document does not run out until section 8 is done.
- **Every item gets a measured cost or the words "not measured".** You have been
  right to refuse to guess at hours; keep refusing.
- **Nothing lands without its gates.** If a gate fails, stop, write it down, take
  the next item.
- **Report in the six sections**, and lead with the sentence I would be angry to
  learn later.
