# To the owner

Saturday 14 November 2026, 08:55. Your rulings of 08:23 are recorded word for word in `docs/questions/b16/RULINGS-2026-11-14-G-AND-H.md`. The two new sections you asked for are below, above the four.

## Where we are

- A building is registered once and works in all three businesses; "in Property Management" is a per-unit role with its own dates, and a saved start can now be corrected with a reason.
- API `phase-0/boundaries` `5340557`; web `phase-0/screens` `980bfa1`. Nothing has landed today.
- The demo is up at http://localhost:3215 and clean: rebuilt from nothing at 06:01, 26 steps clicked, no test person, no pin, no stray history. It holds the run slot.
- Open for you: one decision (I, below). Ruled and waiting on the run slot: G's build, H, and rulings A to D.
- **The gates that land API code need the run slot, which the demo holds. Nothing lands before the meeting.**

## What is next, in order

1. **G's two checks** — being built now (the hand-entered rent payment and the fee-settings write check the role, with the lease's refusal sentence). About **5 engineer-hours, range 4 to 7**, counted site by site, not timed. Then the ledger review, then the gates and the landing when the run slot frees after the meeting.
2. **Decision I: the pinned architecture test.** About **12 hours, range 8 to 18**. It is the half of the one-gate answer that actually stops an eighth. Recommended, after the meeting.
3. **H, the capture tool taught to click**, then the Features Guide regenerated: **2 to 3 hours**, as you ruled. After the meeting.
4. **Rulings D, B, C, A**, stopped since this morning: D the two-process re-post race (**3 to 4 hours**), B the alarm screens (**not measured**), C the hand-made rent schedule (**not measured**), A the honest-door answer in the refusal (**not measured**).

## 1. Landed and done

**Your question answered: one gate is not possible, and the test is the half that matters.** Measured against the code at `5340557`, read-only, no run slot: `docs/briefs/b17/one-gate-measurement.md`. Two facts decide it.

- **The fault is not "a money write on a unit", it is "an obligation placed because a service was agreed".** An expense on an unmanaged flat may still be recorded; only the owner's share of it is refused. So the gate has to be told the intent and the day by whoever calls it, which means it cannot sit underneath the tables.
- **No layer is both low enough to catch everything and high enough to know the day.** There are about 108 write sites in 40 files; the controllers write to the database directly; there is no repository layer and no database middleware. The only two single writers are the owner-ledger writer and the journal writer: the first is given no date and also serves top-ups, payouts and owner-invoice payments, which must never be gated; the second carries a unit only sometimes.
- **What is possible** is one call shape over the predicate that already exists — the fold that the six checks each re-implement — plus the thing a run-time gate can never do: **a build check that pins today's money writers and fails when a new one appears without the guard.** A gate is only called by code that remembers to call it; the pinned check is what catches the writer that forgets. That is decision I.
- Cost, counted by site and not timed: the two checks you ruled, 5 hours (4 to 7), needed either way. The pinned test, 12 (8 to 18). Folding the six existing checks onto one shape as well, 35 in all (27 to 53). The live MongoDB suites and the golden master were not run, so their cost is not measured.

**One thing I decided rather than ask, and you can reverse it:** the two checks shut the two doors you named and **do not touch the fee computation itself.** With a hand-entered rent payment refused on an unmanaged flat, and leases already refused, no rent reaches such a flat, so no fee can be taken through it — without changing what the fee does. The alternative, a check inside the fee path, would have forced a product ruling out of you (a rent receipt refused because a fee is not owed, or the fee silently waived). This way that question does not arise. The one case left open deliberately: **a lease that began while the flat was in Property Management and is still running keeps taking the fee**, which is right — the service was agreed.

**The defect family is recorded as one, not two rows.** `docs/spec/WHAT-WAS-SOLVED.md`, DEF-1: *the system can record, but it cannot un-record*, with the three known instances (a saved gallery photograph, an entry in a unit's history, a recorded person) and the note that a fourth is expected. `P1-UNRECORD` in the Phase 1 list says what it needs: a decision per kind of record — correction, visible removal, or a delete only platform staff can do — and a rule that no new kind of record is added until its un-recording is answered.

**The Phase 1 entry is corrected to what is true**, not what we assumed: `P1-MANDATE-ROLE`. Every live unit gets an open mandate by design, so a unit can carry one with no role; the Service Fee on rent is taken through the mandate, and the mandate's own fields decide no amount. What is left for Phase 1 is that the mandate and the role are two records of one fact and can disagree.

## 2. Decisions waiting

**I. The pinned architecture test: 12 hours, range 8 to 18, counted by site and not timed.**
A list of today's money writers is pinned in the build, each marked as gated, following a lease, not a Property Management charge, or a reversal. The build fails when a new writer appears, or an old one loses its guard. The pattern already exists twice in the code (the area map and the 42 detached promises), so this is the cheapest kind of work we do.
- **Build it, after the meeting (recommended):** it is the only part of the answer that stops an eighth place being found by accident. It cannot prove the guard runs before the write, and it is blind to a write split across lines — the same blind spots the two existing checks have. 12 hours (8 to 18).
- Or **fold the six existing checks onto one shape as well**: 35 hours in all (27 to 53), for consistency rather than safety. Not recommended before real data arrives.
- Or **neither**: the seven doors are then shut, and the eighth is found the way the first seven were — by accident, or by you asking the right question on the right day.

## 3. Found, not fixed

| Finding | Severity | In anyone's path today |
|---|---|---|
| **DEF-1 family: the system can record but cannot un-record** — a gallery photograph, an entry in a unit's history, a recorded person. One name, three instances, more expected | Medium | Yes, at the first mistake in live data |
| An eighth money path with no role check is to be expected until decision I is built | Medium | No, while the seven are shut |
| Five places leave a request hanging with no answer when an error escapes. Not money | Medium | Yes, rarely |
| The scheduled jobs log a failure and raise no alarm. Switched off today; fix before switching on | Medium | No |
| A hand-made rent schedule is not checked against the role (ruling C, not yet built) | Medium | No |
| Two processes re-posting one company's supplier bills (ruling D, not yet built) | Medium | Only if the live system runs more than one process |
| The alert from the process-wide catch reaches nobody unless someone looks (ruling B, not yet built) | Medium | Yes, silently |
| A lease that began inside the role and is still running keeps taking the Service Fee after the flat leaves the role. Deliberate, and recorded here so it is not found later as a fault | Low | No |
| The corrected start date is on each flat's history and in the audit log; the period row itself carries no mark | Low | No |
| Real Estate and Association periods have no way to correct a saved start | Low | No |
| An expense edit that moves its date onto days outside the role is not re-judged | Low | No |
| A lease made before the rule and still pending can be made active without the role check | Low | No |
| Company logo and document links do not load where no file store is set up | Low | No: never on the real system |
| Guided onboarding of a new company: decided, not built | n/a | Yes, at the first sign-up |
| Features Guide v5 lacks New person, the map pin, the manager's four flats, Change start date | Low | **Yes, today: do not show it** |
| Comparison baseline not re-captured since the new button | Low | No |

## 4. What only the owner can supply

- The e-mail footer phone, e-mail and postal address.
- The real plan limits: units and buildings per plan.
- A corrected logo file (the current one reads "SUKAAN PRORPERTY L.L.C").
- Which of three things caused the five-unit failure on the live site: older code, a plan set to 5 units, or the sixth building.
- How the live server runs the API: one process or several, and whether the process manager restarts it on exit and rotates its log. (Ruling D does not wait on this, as you said.)
