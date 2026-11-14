# The owner's rulings of Saturday 14 November 2026, read at 10:18

Read from `docs/owner/FROM-OWNER.md` at the start of this run, in answer to the owner page
he received as "11:30" (written at about 09:55; the stamp on that page was wrong). Word for
word, the whole file below the heading.

---

Saturday 14 November 2026, in answer to `TO-OWNER.md` of 11:30.

The one-gate measurement is the best piece of work in this project so far. I asked a
question expecting yes or no, and got back: not possible, here is why, here is the half
that is possible, and here is what each costs. "108 write sites in 40 files, no repository
layer, the two single writers cannot know the day" is a real answer. Nobody has to re-ask
it now.

---

## Doors 3 and 4 — keep both

Door 3 is the eighth place I said to expect, and it was found by asking rather than by
accident. Door 4 was found by the review of door 3 and would have reopened it entirely.
Dropping either would be undoing exactly the work the method is for.

## I. The pinned architecture test — build it, after the meeting

12 hours. Your reasoning is the right one and I want it written down: **a run-time gate is
only called by code that remembers to call it; the pinned check is what catches the writer
that forgets.** That is why this is worth more than the gate I was asking for.

**Do not fold the six existing checks onto one shape.** 35 hours for consistency rather
than safety, as you said. The six work. Revisit it only if a seventh shape appears.

## J. I do not accept the framing — one half is right and the other is wrong

You wrote that neither behaviour is obviously wrong. Look again at what each one does.

The automatic run bills days after the flat left, **because a lease that began inside the
role is still running** — and you and I have already agreed that case is right: the service
was agreed, so the fee is owed. The hand screen refuses those same days. So the automatic
run is honouring a rule we both accept, and the hand screen is ignoring it.

**Fix the hand screen, 2 to 3 hours, with the review.** Narrowly, in your own words: let an
invoice trust a running lease the way a payment trusts its invoice. Do not widen it beyond
that.

The reason it is not a Phase 1 item: a manager refused by a screen while the same rent goes
out automatically the next month stops believing the refusal. **A refusal people do not
trust is a refusal people work around**, and then the guard is decoration. That costs more
than three hours.

## The fee button — hide it, after the meeting

Yes, hide it on unmanaged flats, and leave the refusal behind it. That is the pattern
already set when the read-only write buttons were hidden. A button that always refuses
teaches people the system is broken.

## What you decided rather than asked — right, and do not change it

Keeping the checks out of the fee computation was the correct call, and I am glad you did
not ask me. A check inside the fee path would have forced a bad product decision out of me:
a rent receipt refused because a fee is not owed, or a fee silently waived. Neither is
acceptable, and your way means the question never arises. **Keep that reasoning in the
record** — someone will later wonder why the obvious place was not used.

## One condition on the shape change you flagged

You were right to tell me that the role refusal is now unreachable through today's screen,
and that the load-bearing defence for rent is the invoice guard at creation and at edit.
I accept that: the flat is better defended than I asked.

**But a guard nothing reaches is a guard that rots.** Give the unreachable role guard a
test that calls it directly and proves it still refuses. Without one, it will quietly stop
working and we will find out through the future route it was kept for.

## Recorded, not for today

- **A flat already carrying a fee rate but no role keeps being charged.** Shutting the
  doors stops new ones and removes none. Not a demo problem. **It is an import problem**:
  when the client's spreadsheets arrive, flats may come in with rates and no role. Add it
  to the first-real-data gate list, not to the defect list, because that is where it will
  actually bite.
- The deliberate exception — a running lease keeps taking the fee after the flat leaves —
  stays, and I am glad it is written down rather than left to be found as a fault.

---

## The demo keeps the run slot until the meeting is over

Nothing lands before it. G is not in today's path; a clean demo that answers is. Do not
trade a working demonstration for forty minutes of gates.

## One note on this file

It has grown to three pages. That is my rule broken, and the content is good enough that I
am not going to pretend otherwise — but the growth is all in section 3, "Landed and done",
which has become an essay.

From the next one: **the reasoning goes in the briefs and the file links to it.** Section 3
says what landed, what it cost, what the gates said, and the one sentence I would be angry
to learn later. "One thing changed shape as it was built" was exactly that sentence, and it
earned its place — four paragraphs of how did not.

Sections 1 and 2 are working. Keep them first and keep them short.

---

## How each is being carried out

| Ruling | Work | Review | When |
|---|---|---|---|
| Doors 3 and 4 kept | Nothing to do. Both stay in the batch waiting to land. | — | — |
| I, the pinned build check | 12 hours, as measured. The six existing checks are NOT folded onto one shape. | ledger, at the end | After the meeting |
| J, the hand screen | An invoice trusts a running lease the way a payment trusts its invoice, and no wider. 2 to 3 hours. **Built now; it holds no run slot.** | ledger | Built today, lands with G |
| The unreachable role guard | A test that calls it directly and proves it still refuses, so it cannot rot. | in J's review | Built today |
| The fee button hidden | Hidden on unmanaged flats, refusal left behind it, as the read-only write buttons were. Not measured; about an hour. | none | After the meeting |
| The fee-path reasoning kept in the record | Written into `docs/spec/WHAT-WAS-SOLVED.md`, where someone asking "why not the obvious place?" will find it. | — | Today |
| The fee rate with no role | Moved off the defect list onto a new first-real-data gate list, `docs/plans/FIRST-REAL-DATA-GATES.md`. | — | Today |
| The run slot | Untouched. The demo keeps it until the meeting is over; nothing lands before then. | — | — |
| The owner page's shape | From the next page: section 3 says what landed, what it cost, what the gates said, and the one sentence he would be angry to learn later. The reasoning moves to the briefs, with links. | — | Next page |
