# To the owner

Saturday 14 November 2026, 01:40. Your two rulings of last night are built, reviewed, landed and clicked. Detail: `docs/questions/b16/RULINGS-2026-11-13-NIGHT.md`.

## 1. Landed

- sukaan-api `phase-0/boundaries` `5340557`: change start date; the process-wide catch.
- sukaan-web `phase-0/screens` `980bfa1`: the "Change start date" dialog, beside "Change units".
- Demo branch `spike/b15-demo-seed` (never lands). Demo running on the landed code, same data: http://localhost:3215.
- Gates on `5340557`: tsc clean; unit 2310 passed, 0 failed; business-day 81/81; live database 194/194; golden master 28/31, the three declared files line for line as before. Web: tsc clean, build ok, guard ok.
- Ledger reviews: start date, three rounds (one High, three Medium found and fixed), final verdict LAND. Catch, three rounds (four Medium found and fixed), final verdict LAND.
- Clicked on the demo: the dialog opens with 1 Sep 2026; a move to 1 December was refused and named four invoices, a lease "and 7 more"; nothing changed. Through the API: no reason, refused; earlier to 1 August, accepted; back to 1 September, accepted. Story steps 23 to 26 clicked again: pass.

## 2. Decisions waiting

**A. A flat was ticked with the building and later taken out. Should a later start date still be possible for that building?**
- **Keep today's safe rule: refuse, and name the flat (recommended).** Or allow it when nothing was billed on that flat, by shortening its recorded time.
- Cost of allowing: not measured. It rewrites recorded history, which the design avoids.
- If left: such a building's start can be moved earlier but never later. No screen offers a way round.

**B. Should the alarms the system raises be shown on a screen?**
- **Yes: one list for platform staff, one for each company's administrator (recommended).** Or leave them in the log and the database.
- Cost: not measured.
- If left: a process fault, a posting failure or a stranded-document alarm is written and logged, but reaches nobody unless someone looks. The catch you asked for alerts into a store with no reader for company alarms.

**C. Should a rent schedule made by hand be refused on a flat that is not in Property Management?**
- **Refuse it, as a lease is refused (recommended).** Or leave it.
- Cost: not measured.
- If left: staff can bill rent by hand on a flat the company does not manage. It takes a deliberate act.

**D. Should two server processes be stopped from re-posting one company's supplier bills at the same moment?**
- **Yes, if the live system runs more than one process (recommended).** Or leave it.
- Cost: 3 to 4 hours, estimated by reading, not measured. Adds a database field; needs a ledger review.
- If left: on one process nothing breaks. On several, a supplier balance can rarely be left wrong with no alarm.

**E. Should owning a flat stop opening a management mandate by itself?**
- **Decide at Phase 1 (recommended).** Or change it now.
- Cost: not measured. It changes a recorded design decision.
- If left: six flats carry an open mandate and no role. Nothing reads the mandate for money.

**F. Should a new building's country start as the company's country, not always Somalia?**
- **Yes (recommended).** Or leave it.
- Cost: not measured; small.
- If left: a company outside Somalia picks its country by hand each time.

## 3. Found, not fixed

| Finding | Severity | In anyone's path today |
|---|---|---|
| A saved gallery photograph cannot be removed (DEF-1) | Medium | Yes: the first wrong upload |
| Five places leave a request hanging with no answer when an error escapes (two access checks, three WhatsApp paths). Not money. About 1 hour, not measured | Medium | Yes, rarely |
| The scheduled jobs log a failure but raise no alarm. They are switched off today; fix before switching on | Medium | No |
| The process-wide catch cannot name the company or the route: no request context exists. About half a day, not measured | Low | No |
| Secrets under names not on the redaction list would reach the alert row if a new integration's call escaped. None can today | Low | No |
| The corrected start date is recorded on each flat's history and in the audit log, but the period row itself carries no mark. Needs a database field | Low | No |
| Real Estate and Association periods have the same "no correction of a saved start" gap | Low | No |
| An expense edit that moves its date onto days outside the role is not re-judged | Low | No |
| A lease made before the rule and still pending can be made active without the role check | Low | No |
| Company logo and document links do not load where no file store is set up | Low | No: never on the real system |
| Guided onboarding of a new company: decided, not built | n/a | Yes, at the first sign-up |
| Comparison baseline not re-captured after the new button; 83 of 349 pages checked for stability | Low | No |
| Features Guide v5 lacks New person, the pin, the manager's four flats, Change start date | Low | Yes: the client's document |
| Left in the demo by the clicks: two test persons, a pin, a note on one lease, four correction entries on the Dayax flats' histories | n/a | Only in the demo |

## 4. What only the owner can supply

- The e-mail footer phone, e-mail and postal address.
- The real plan limits: units and buildings per plan.
- A corrected logo file (the current one reads "SUKAAN PRORPERTY L.L.C").
- Which of three things caused the five-unit failure on the live site: older code, a plan set to 5 units, or the sixth building.
- How the live server runs the API: one process or several, and whether the process manager restarts it on exit and rotates its log. The catch exits on one kind of fault and relies on the restart.
