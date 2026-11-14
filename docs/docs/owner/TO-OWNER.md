# To the owner

Saturday 14 November 2026, 11:30. Your rulings of 08:23 are recorded word for word in `docs/questions/b16/RULINGS-2026-11-14-G-AND-H.md`. The two new sections you asked for are below, above the four.

## Where we are

- A building is registered once and works in all three businesses; "in Property Management" is a per-unit role with its own dates, and a saved start can now be corrected with a reason.
- API `phase-0/boundaries` `5340557`; web `phase-0/screens` `980bfa1`. **Nothing has landed today.** Ruling G is built and waiting on the two gates that need the run slot.
- The demo is up at http://localhost:3215 and clean: rebuilt from nothing at 06:01, 26 steps clicked, no test person, no pin, no stray history. It holds the run slot.
- Open for you: two decisions (I and J, below), and whether to keep the two doors I closed beyond your ruling. Ruled and waiting: H, and rulings A to D.
- **The gates that land API code need the run slot, which the demo holds. Nothing lands before the meeting.**

## What is next, in order

1. **Land G.** Built, reviewed twice, every fix of both reviews in, and green on every gate that does not need the run slot. What is left is the live MongoDB suites and the golden master, **about 40 minutes**, the moment the demo gives the slot back. Then the web, if you want the fee button hidden on unmanaged flats rather than refused when pressed — **not measured**, perhaps an hour.
2. **Decision I: the pinned architecture test.** About **12 hours, range 8 to 18**. It is the half of the one-gate answer that actually stops an eighth. Recommended, after the meeting.
3. **H, the capture tool taught to click**, then the Features Guide regenerated: **2 to 3 hours**, as you ruled. After the meeting.
4. **Rulings D, B, C, A**, stopped since this morning: D the two-process re-post race (**3 to 4 hours**), B the alarm screens (**not measured**), C the hand-made rent schedule (**not measured**), A the honest-door answer in the refusal (**not measured**).

## 1. Landed and done

**Ruling G is built: four doors shut, not two.** You ruled two. Carrying it out found two more of the same fault, so the count is now eleven places, not seven.

| Door | What could happen before | Judged on |
|---|---|---|
| 1. The hand-entered rent payment | rent recorded on a flat outside Property Management, and the Service Fee taken with it | the business day the money was paid |
| 2. The fee-settings screen | a fee rate set on a flat the company does not manage | today |
| 3. A hand-made tenant rent invoice | **(found, not ruled)** any flat, with no lease needed; the fee follows when the tenant pays | the invoice's own days |
| 4. An edit of an existing invoice | **(found by the ledger review)** rent put onto a deposit-only invoice, or the invoice moved onto an unmanaged flat | the invoice's resulting days |

Doors 3 and 4 are **each in their own commit**, so you can drop either and keep the two you ruled. My recommendation is to keep both: door 3 was the eighth place you predicted, and it was found because you asked for the confirmation, not by accident; door 4 was found by the review of door 3 and would have reopened it entirely.

Also in the batch: a payment may no longer name a unit that is not its invoice's own (the bulk screen already refused that, the single one did not); the invoice period dates are now read as calendar days, so a date sent with a time zone can no longer shift the judged window by a day; and the fee screen refuses only a write that **creates or raises** a charge — a rate can always be lowered or cleared, which matters because an unmanaged flat that already carries a fee row keeps charging it until someone can zero it.

**One thing changed shape as it was built, and you should know it.** Door 1, the hand-entered rent payment, is the one you named by hand — but closing it properly meant refusing, earlier and for everyone, a payment that names a flat which is not its own invoice's. That refusal is wider than the role rule and happens first, so in practice a payment on the wrong flat now answers **"Unit does not match invoice"** rather than the Property Management sentence. The role guard behind it stays, unreachable through today's screen and waiting for any future route that records money without an invoice. The flat is better defended than you asked, in different words. **After this batch the load-bearing defence for rent is the invoice guard, at creation and at edit** — doors 3 and 4, the two you did not rule.

**The ledger review found two High faults before any of it landed**, both in the first round and both now fixed: the invoice edit above, and a re-split that could raise rent onto a flat the first guard had skipped. Four Medium and the rest are in `docs/briefs/b17/ruling-g-ledger-review.md`.

A last fault the re-check found and we fixed: two fees of the same name defeated the new fee rule — "Cleaning 50" becoming "Cleaning 50, Cleaning 50" read as changing nothing while doubling what the owner is charged. Fees of one name are now added together before the comparison, and the same name twice in one request is refused outright, because it also wrote two identical lines on the owner's ledger whatever the role said. One visible consequence: a fee row already saved with a repeated name cannot be saved again untouched until the entries are merged.

**Gates on the batch** (API `7ec608a`, not landed): tsc clean; the unit suite **2355 passed, 0 failed** (2310 before, plus 45 new tests); business-day zones 81/81. The suite also reports one error that is not a test and not ours: the test runner's own reporter times out talking to a worker. I ran the suite on the landed commit to be sure, and it does exactly the same there. Two existing tests had to be put right, both mine and both recorded: the PM route recording, where 448 routes were compared and exactly one differed — the invoice route, same refusal, only two validation messages reworded — and a retry test that was already near its time limit. **Not yet run: the live MongoDB suites and the golden master, which need the run slot.** Nothing lands until they pass, and the reviewer named four things they must show, the first being that the guard really rolls back in a real database — three "Nothing was changed." sentences rest on it.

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
- Or **neither**: the doors now shut stay shut, and the next one is found the way all of these were — by accident, or by you asking the right question on the right day. Two were found today by asking.

**J. The guards stop unmanaged FLATS. They do not stop unmanaged DAYS. Not measured.**
Found by the ledger review, and it needs your word because the two halves of the system now disagree. If a flat is taken out of Property Management in the middle of a month, raising an invoice **by hand** for days after that is refused, while the **automatic** monthly run still bills them silently. Neither behaviour is obviously the wrong one.
- **Leave it until Phase 1 (recommended):** it needs the automatic run and the hand screen to agree, which is a bigger question than a guard — it is the same "two records of one fact" problem as the mandate and the role. Nothing is wrong in anyone's books today. Cost: nothing now.
- Or make the hand screen match the automatic run at once, by letting an invoice trust a running lease the way a payment trusts its invoice. Cost: not measured; by the shape of today's work, two to three hours with a review.
- If left as it is: a manager who raises an invoice by hand after a mid-month change is refused and will not understand why, while the same rent goes out automatically the next month.

## 3. Found, not fixed

| Finding | Severity | In anyone's path today |
|---|---|---|
| **DEF-1 family: the system can record but cannot un-record** — a gallery photograph, an entry in a unit's history, a recorded person. One name, three instances, more expected | Medium | Yes, at the first mistake in live data |
| Another money path with no role check is to be expected until decision I is built. Two were found today | Medium | No, while these are shut |
| A flat already carrying a fee rate but no role keeps being charged the fee on its invoices. Shutting the doors stops new ones; it removes none. The demo's six flats carry none | Medium | No on the demo; yes on data where a rate was set before the role was |
| A unit that has been deleted still passes the role check, so rent and a fee can be recorded on it | Low | No |
| An invoice whose period ends before it starts is not refused by the API (our own screen refuses it) | Low | No |
| A refusal tells someone to add the unit to Property Management "for that day", which cannot be done for a day before the attachment began | Low | Yes, as confusing wording |
| The unit's letting-guard document is now written inside every rent-money transaction, and now also by the fee screen and by every hand-made rent invoice — busier than it was designed to be. **Not measured against a real database**; measure before go-live | Medium | No, until the live system is busy |
| Payments recorded before today that already carry a unit that is not their invoice's own are not re-judged if their split is changed | Low | No |
| Invoice periods already stored with a time on them, and the utility periods inside an invoice, are not read as calendar days | Low | No |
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
