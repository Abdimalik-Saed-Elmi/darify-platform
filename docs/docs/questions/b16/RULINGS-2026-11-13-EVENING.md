# The owner's rulings on what was left, Friday 13 November 2026, evening

Given in answer to `AFTER-THE-RULINGS.md`. The text below is the owner's, word for word.

---

RULINGS ON WHAT IS LEFT.

1. R9-24 — DO NOT BUILD. 9 engineer-hours against a one-day line, and stopping to tell me
   was exactly right. It closes 2 of 11 entries for a day and a half; the value is better
   spent elsewhere before real data arrives. Move it to Phase 1 WITH THE MEASURED NUMBER
   recorded, so nobody estimates it a third time.

2. MONTHS BEFORE A UNIT'S FIRST PM DAY — keep the rule. A service that had not started
   cannot be charged. But confirm one thing and tell me: if someone genuinely needs to bill
   an earlier month, can they BACK-DATE the attachment's start? That is the correct door.
   If there is no such door, the rule has no escape and people will find a worse one.

3. EDITING A LEASE'S DATES — refuse it when it would put the lease outside the unit's role,
   with its own ledger review. A rule with a hole where someone would naturally walk through
   is not a rule.

4. THE TWO PAYMENT-RAIL FAULTS — fix both, with the ledger review. The missing await first:
   an unhandled rejection can take the process down, and a database hiccup during a client
   demonstration is exactly when it would.

5. UNIT PHOTOGRAPHS — same fix as the building photographs.

6. OCCUPANCY AND VACANCY FOLLOWING THE ROLE — keep it. A vacant flat the company does not
   manage is not the company's vacancy. You were right to extend it.

RECORD AS A DEFECT, DO NOT FIX NOW
   No screen and no API route can remove a saved gallery photograph. You had to rebuild the
   whole demo because of it. The first client who uploads the wrong photograph will hit the
   same wall, and the answer cannot be "rebuild the database".

BEFORE ANYTHING ELSE TONIGHT — three clicks, ten minutes
   The New person form, the map pin and the manager's reach passed on the PREVIOUS build and
   were never re-clicked after the final rebuild. The code is the same, so I expect them to
   pass — but "I expect" is not the standard this project has held for three weeks. Click
   all three on the running demo and tell me. If one fails, I want to know tonight, not
   tomorrow.

---

## The three clicks: done first, all three pass

Clicked on the running demo (the rebuilt one, on the landed code) before any other work. Screenshots in `docs/demo/dayax/run6/`.

| Click | What was seen |
|---|---|
| New person | Opened from the buyer picker on the offer form. Save made one writing call, `POST /admin/persons`, and nothing else. The picker then read "Maryan Xasan". She appears on no owners, tenants or users screen. A second person with the same phone and ID number brought the warning "This may be someone already on record". |
| The map pin | Country read "Somalia (+252)"; the map loaded 12 of 12 tiles. A pin at 2.0371, 45.3438 saved and was read back through `GET /admin/buildings/:id/location`. The ordinary building response carries no pin. A pin at 51.5, -0.12 was refused: "Coordinates 51.5, -0.12 are outside Somalia." The saved pin was unchanged after the refusal. |
| The manager's reach | Hassan's dashboard counts 4 units. His Units screen lists floors 4 and 5 only, two flats each. His Owners screen names Zahra Maxamed and Faarax Yuusuf only. The Owner Invoices preview names those two owners only. Occupancy reads 4 rented of 4. The administrator's register still lists all ten. |

The clicks left two things in the demo: two test persons ("Maryan Xasan" and "Maryan Xasan Duplicate"), and a map pin on Dayax Apartments.

## How each ruling was carried out

Landed on sukaan-api `phase-0/boundaries` at `6c32d15` (from `ef04a06`). Gates on the landed code: tsc clean; unit 2221 passed, 0 failed; business-day 81/81; live MongoDB 194/194; golden master 28/31, the three declared files line for line as at the last landing. The web needed no change. Reports are in `docs/briefs/b17/`.

| Ruling | Done | Evidence |
|---|---|---|
| 1. R9-24 | Not built. Moved to Phase 1 as `P1-R9-24` in `docs/plans/PHASE-1-tasks.md` with the measured 9 hours (range 7 to 13), the eleven sites and the three facts that decide the size. | the plan file |
| 2. Back-dating | The rule is kept. **There is half a door**: see below. Nothing built. | `backdate-report.md` |
| 3. Editing a lease | Built, reviewed twice, landed. | `leaseedit-report.md`, `leaseedit-ledger-review.md`, `leaseedit-ledger-recheck.md` |
| 4. Payment rail | Both fixed, the await first, as separate commits. Reviewed twice, landed. | `rail-report.md`, `rail-ledger-review.md`, `rail-ledger-recheck.md` |
| 5. Unit photographs | Built and landed: the cover and the gallery of a unit, by the same function as the building. | `unitphoto-report.md` |
| 6. Occupancy and vacancy | Kept as built. | |
| Defect | Recorded as DEF-1 in `docs/spec/WHAT-WAS-SOLVED.md` and `P1-PHOTO-REMOVE` in the Phase 1 list. Not fixed. | |

### 2. Back-dating: half a door

- **At the first tick: yes.** "Starts on", on the Businesses step of the building form, takes any past day. The API sets no earliest date. A building ticked today with a start of 1 November is billed for November, if the owner held the flat on 1 November.
- **After it is saved: no.** Nothing moves an existing start. Ending the period and ticking again earlier is refused (`ATTACH_INSIDE_PAST_PERIOD`). A period saved as starting 1 December can never be billed for November.
- **A flat added later** can be dated back to the building's period start, not before it.
- **The record:** the audit row and the unit's history hold who and which date. Nothing marks a back-dating, and no old and new date is kept.

**For your word:** a "change start date" action with a reason, beside "Change units": one route and one dialog, about 1 to 1.5 days, with a ledger review. It needs one decision from you: whether to refuse when invoices already exist in the days moved over.

### 3. Editing a lease: the rule as built

An edit is refused when it adds days to the lease on which its unit has no Property Management role. The days are the days rent is billed on: from the start date to the end date, or without end when there is no end date. Covered: the lease edit, the swap of two leases' units, and the move of a lease to another unit. Never refused by this rule: ending a lease, shortening it, and an edit that changes no date. A building with no Property Management period is untouched.

The first ledger review found one High fault: the first build judged the move-out date, but rent is billed to the end date, so one edit could still leave rent running without end. Fixed and re-checked: LAND.

Tried on the running demo: moving the start of UNIT 10's lease to 1 August 2026 was refused, "Unit UNIT 10 is not in Property Management for the days this change would add to the lease ... Nothing was changed."; a change of the note alone was accepted.

Left, all Low unless marked:
- **A rent schedule made by hand** for a period is not checked against the role (Medium, older than this work).
- A lease made before the rule and still pending can be made active without a check.
- A removal of a role and a lease edit made in the same instant can both succeed.
- Shortening a lease below the company's minimum term is refused by the older minimum-term rule; ending it is not.

### 4. Payment rail: what was fixed and what is left

- **The missing await.** A database error on the old WaafiPay callback is now caught: it is logged, the provider is answered with an error and delivers again, and the stored approval is retried as before. Recording a payment twice is not possible. The pinned test now asserts that, where it used to assert the fault.
- **The supplier re-post.** A change of Supplier or buying rate made while a re-post runs is no longer overwritten: the re-post stays due and runs again. The first review found the guard was not truly atomic on this database; it now runs inside a transaction. Re-checked: LAND.

Left:
- Two re-posts of one company overlapping on two server processes can still stamp wrongly. Closing it needs a new counter field (a schema change), 3 to 4 hours.
- No process-wide catch for an unhandled rejection exists. One would make this whole class of fault non-fatal. It needs your word.
- The same unguarded pattern exists where the chart of accounts is created (it guards a name, not money).
- The Supplier save and its "re-post due" mark are two separate writes.

### 5. Other uploads with the same fault as the photographs (listed, not fixed)

Only where no file store is configured, which is never the real system: the company logo (an image); and document links (company documents, tenant and lease documents, title and sale papers).

### The demo

Running on the landed code with the same data: web http://localhost:3215. After the restart, steps 23 to 27 of the story were clicked again and pass ($333.00, $720.00, three businesses, Hassan's four flats, the pin). The clicks and the trial left in the demo: two test persons, a map pin on Dayax Apartments, and the note "Checked 13 November" on UNIT 10's lease. Unit photographs were proven by test, not clicked.
