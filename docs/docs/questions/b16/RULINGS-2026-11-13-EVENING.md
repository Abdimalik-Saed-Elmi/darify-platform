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
