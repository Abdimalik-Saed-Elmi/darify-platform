# The owner's rulings of Saturday 14 November 2026, 08:23

Read from `docs/owner/FROM-OWNER.md` at the start of this run, in answer to `TO-OWNER.md`
of 06:15. Word for word, the whole file below the heading.

---

Saturday 14 November 2026, in answer to `TO-OWNER.md` of 06:15.

The rebuild was the right call, and saying "cleaning could not have worked" with the three
reasons was better than attempting it and reporting half a result. The Features Guide
measurement is exactly what I asked for: a number, and what the number is made of.

---

## G. The confirmation failed, so the deferral fails with it — close the two gaps now

Half a day, with the ledger review.

Read back what I ruled yesterday: defer E to Phase 1, **and confirm nothing reads the
mandate for money — that confirmation is what makes deferring safe.** You went and looked,
and the answer is that the Service Fee on rent is taken only when the flat has an open
mandate. So the condition I attached has not been met, and the ruling that rested on it
does not survive.

"No figure is wrong today" is true, and it is true for the wrong reason: the six flats
happen to carry no fee row. That is luck, not a rule. The day someone sets a rate on an
unmanaged flat, money moves on a flat the company does not manage — and nobody will
remember this paragraph.

Close both: the hand-entered rent payment and the fee-settings screen check the role, the
same way a lease does, with the same refusal sentence.

**Then correct the Phase 1 entry** to say what is actually true, not what we assumed:
six flats carry an open mandate and no role, and the Service Fee on rent is taken through
the mandate.

## The pattern underneath G, and the question I want answered

Count the places this same fault has now been found:

1. the Owner Service Charge run
2. a hand-made owner invoice
3. a lease
4. a reservation
5. an expense charged to the owner
6. supply usage charged to the owner
7. the Service Fee on rent — found yesterday, only because I asked for a confirmation

Seven. Each one found by a different sweep, each closed by its own check. An eighth is a
reasonable thing to expect, and it will be found the same way: by accident, or by someone
asking the right question on the right day.

**So measure this and tell me, before building G's two checks if you can:** can there be
ONE gate — *is this unit in Property Management on this date?* — that every money path must
pass through, instead of seven checks that each have to be remembered? What would it cost,
and what would it break?

If one gate is possible, G's two fixes should be its first users rather than checks eight
and nine. If it is not possible, say why in one line, and build the two checks as ruled.

## H. The Features Guide — teach the capture tool to click, after the meeting

2 to 3 hours once, against 45 minutes every time the guide is regenerated. The system is
increasingly made of dialogs and wizard steps — the Businesses step, Change start date, New
person — and a tool that can only open a page and wait for a word will fall further behind
with every run. Pay the three hours once.

Not today. Nothing that holds the run slot runs before the meeting.

## One more thing to record as a single defect, not two rows

DEF-1 says a saved gallery photograph cannot be removed. Today you found that a unit's
history cannot be corrected or removed, and a recorded person cannot be deleted. That is
not two findings, it is one:

> **The system can record, but it cannot un-record.** A mistake entered into live data has
> no correction and no removal. Today the only cure was to rebuild the database.

Record it as one named family with the three known instances, and expect more. On the demo
it cost 25 minutes. On a client's real data there is no rebuild, and the first typo in a
unit's history is permanent.

It does not need fixing today. It needs to stop being discovered one row at a time.

---

## A change to the protocol, from here on

`TO-OWNER.md` has been accurate but it only shows the delta since the last run. Add two
short sections at the top, so one page always answers "where are we" without reading the
history:

- **Where we are** — the state in five lines or fewer: what the system does today, the two
  branch tips, and whether the demo is up and clean.
- **What is next** — the three or four things that should happen next, in order, each with
  its measured cost or the words "not measured".

Then the four sections as they are now. I will amend `PROTOCOL.md` to match.

---

## How each is being carried out

| Ruling | Work | Review |
|---|---|---|
| G — the question first | Measure whether ONE gate can stand in front of every money path: what it would cost and what it would break. Read-only; does not touch the run slot, so it runs before the meeting. Answer in `TO-OWNER.md`. | none (a measurement) |
| G — the two checks | The hand-entered rent payment and the fee-settings screen check the unit's role, with the lease's refusal sentence. Built as the first users of one gate if the measurement says a gate is possible; otherwise as two checks, with the reason in one line. **Cannot be gated or landed before the meeting: the live MongoDB suites and the golden master need the run slot, which the demo holds.** | ledger |
| G — the Phase 1 entry | Correct it to what is true: six flats carry an open mandate and no role, and the Service Fee on rent is taken through the mandate. | none (docs) |
| H | Teach the capture tool to click, then regenerate the guide. After the meeting. 2 to 3 hours. | none |
| The defect family | One named family in `docs/spec/WHAT-WAS-SOLVED.md`: the system can record but cannot un-record, with the three known instances, replacing DEF-1 as a lone row. | none (docs) |
| The protocol change | `TO-OWNER.md` gains **Where we are** and **What is next** above the four sections, from this run on. `PROTOCOL.md` is the owner's to amend. | none |
