# To the owner

Saturday 14 November 2026, 10:54. In the shape you asked for: the reasoning is in the briefs and this page links to it. Your rulings of this morning are recorded word for word in `docs/questions/b16/RULINGS-2026-11-14-MIDDAY.md`.

## 1. Where we are

- A building is registered once and works in all three businesses; "in Property Management" is a per-unit role with dates, a saved start can be corrected, and money can no longer be put on a flat outside the role at any of the four places we found.
- API `phase-0/boundaries` `5340557`; web `phase-0/screens` `980bfa1`. **Nothing has landed today.** Rulings G and J are built, reviewed and waiting on the two gates that need the run slot.
- The demo is up at http://localhost:3215 and clean. It holds the run slot until your meeting is over, as you ruled.
- One decision open: K below. One thing you should read before you decide it: ruling J fixes a case that cannot happen today.

## 2. What is next, in order

1. **Land G and J** — 40 minutes of gates (live MongoDB, golden master) the moment the demo gives the slot back, then the landing.
2. **Decision K**, below: the half of the hand-screen contradiction that is actually reachable. **Not measured**; by the shape of J, two to three hours with a review.
3. **The pinned build check (I)**, 12 hours, and **the Features Guide (H)**, 2 to 3 hours — both after the meeting, as you ruled. Then the fee button hidden, about an hour, not measured.
4. **Rulings D, B, C, A**, still stopped: D the two-process re-post race (3 to 4 hours), B the alarm screens, C the hand-made rent schedule, A the honest-door answer — the last three **not measured**.

## 3. Landed and done

**Nothing landed.** Built, reviewed twice each, and green on every gate that does not need the run slot:

- **Ruling G**, four doors shut — a rent payment typed in by hand, a fee rate, a rent invoice raised by hand, and an edit that puts rent onto an invoice or moves it to another flat. Cost: about 9 hours of agent time across two builders and a reviewer, against the half-day you allowed for two doors; the two extra doors were 1 hour and 2 hours of it.
- **Ruling J**, the hand screen trusting a running lease, built narrowly as you said. The reviewer: "built the narrow way the owner asked", and it upheld one choice I was unsure of — a PENDING lease lifts the refusal too, because the bulk run bills PENDING and both detach guards already refuse to take a flat out while a PENDING lease exists.
- **The guard nothing reaches** now has a test that calls it directly, plus one assertion that fails the day someone makes an invoice optional on a payment — which would make the guard reachable again and need a handler test.
- **Gates** (API `b4ede00`): tsc clean; unit suite **2378 passed, 0 failed** (2310 before, plus 68 new tests); business-day zones 81/81. The suite also reports one error that is the test runner's own reporter, not a test; it does the same on the landed commit. **Not run: the live MongoDB suites and the golden master.**
- **The second review made the tests honest, and they immediately caught two things.** The cases that prove a screen is *not* refused were written so that a server error passed them; given a floor, three of them turned out to have been passing on a server error all along — a gap in the test harness, not in the system. And one older test, once its data was complete, was asserting the very behaviour you overruled this morning; it now judges the case it was written for.

**The sentence you would be angry to learn later: ruling J, as worded, fixes a case that cannot happen today.** A flat's role can only end through two paths, and both refuse while a live lease exists — so a running lease whose flat has left the role cannot arise through any supported route. J is correct and cheap and it will matter the day an import or a new route makes that state possible, but it is defence, not a cure. **The contradiction you are actually seeing is its mirror, it is reachable today, and your own sentence applies to it word for word.** That is decision K.

Two reviews with everything found and fixed: `docs/briefs/b17/ruling-g-ledger-review.md`. The one-gate measurement you praised: `docs/briefs/b17/one-gate-measurement.md`.

## 4. Decisions waiting

**K. The mirror case: a lease that began BEFORE its flat's role did. Not measured; two to three hours by the shape of J.**
This is the normal shape after a building is ticked in part-way: the leases were written first, the role is dated from the tick. For the months before the tick, **the automatic monthly run bills them as arrears with no role check, and the hand screen refuses them.** Your words fit it exactly: the automatic run is doing one thing and the hand screen another, and the manager who is refused stops believing the refusal.
- **Make the hand screen match the automatic run (recommended, for your own reason):** the same narrow lift, on a lease that covers the days, whichever side of the role it began. Two to three hours with a review.
- Or **make the automatic run match the hand screen** — stop it billing those months. That is the stricter answer and it changes what clients are billed; it needs a ledger review of the arrears path and is not a three-hour job. Not measured.
- If left: the two halves keep disagreeing on the one case that actually happens, which is the thing you said costs more than three hours.

## 5. Found, not fixed

| Finding | Severity | In anyone's path today |
|---|---|---|
| **DEF-1 family: the system can record but cannot un-record** — a photograph, an entry in a flat's history, a recorded person. One name, three instances, more expected | Medium | Yes, at the first mistake in live data |
| A refusal can still reach the client as a server error in two pre-existing places: a lost retry on the letting guard, and a failed second read while naming the unit. **Brief 19's, not this batch's.** One catch arm and one fallback would make both refusals unconditional | Medium | Rarely, and it looks like a crash when it happens |
| Another money path with no role check is to be expected until the pinned build check (I) is built. Two were found today | Medium | No, while these are shut |
| The letting-guard document is now written inside every rent-money transaction, and now also by the fee screen and every hand-made rent invoice. **Not measured against a real database**; measure before go-live | Medium | No, until the live system is busy |
| Five places leave a request hanging with no answer when an error escapes. Not money | Medium | Yes, rarely |
| The scheduled jobs log a failure and raise no alarm. Switched off today; fix before switching on | Medium | No |
| A hand-made rent schedule is not checked against the role (ruling C, not yet built) | Medium | No |
| Two processes re-posting one company's supplier bills (ruling D, not yet built) | Medium | Only if the live system runs more than one process |
| The alert from the process-wide catch reaches nobody unless someone looks (ruling B, not yet built) | Medium | Yes, silently |
| An open-ended lease lifts the role refusal for an invoice period years ahead | Low | No |
| A lease that began inside the role keeps taking the Service Fee after the flat leaves. **Deliberate, and ruled** | — | Yes, and correctly |
| The corrected start date is on each flat's history and in the audit log; the period row itself carries no mark | Low | No |
| Real Estate and Association periods have no way to correct a saved start | Low | No |
| An expense edit that moves its date onto days outside the role is not re-judged | Low | No |
| A lease made before the rule and still pending can be made active without the role check | Low | No |
| Company logo and document links do not load where no file store is set up | Low | No: never on the real system |
| Guided onboarding of a new company: decided, not built | n/a | Yes, at the first sign-up |
| Features Guide v5 lacks New person, the map pin, the manager's four flats, Change start date | Low | **Yes, today: do not show it** |
| Comparison baseline not re-captured since the new button | Low | No |

Three import gates are now on their own list, `docs/plans/FIRST-REAL-DATA-GATES.md`, as you ruled: a flat carrying a fee rate with no role, invoice periods stored with a time on them, and payments naming a flat that is not their invoice's.

## 6. What only the owner can supply

- The e-mail footer phone, e-mail and postal address.
- The real plan limits: units and buildings per plan.
- A corrected logo file (the current one reads "SUKAAN PRORPERTY L.L.C").
- Which of three things caused the five-unit failure on the live site: older code, a plan set to 5 units, or the sixth building.
- How the live server runs the API: one process or several, and whether the process manager restarts it on exit and rotates its log.
