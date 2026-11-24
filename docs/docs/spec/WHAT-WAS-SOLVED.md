# What was solved: the client's needs and the system now

Done = built, tested, in the system. Other tags say what is not.

## One building, three businesses (Brief 16)
- **Need:** register a building once and use it in Real Estate, an owners' association and Property Management. **Now:** Done. The building form has a last step, "Businesses", with a tick per business. A tick starts a dated period; clearing it ends the period, which stays on record. Nothing about the building is typed twice. A business the company has not bought shows locked.
- **Need:** one history of the building, not three tabs. **Now:** Done. The building page lists each business with its period, units and status. For Dayax Apartments: Real Estate, ended, $400,000 → $520,000; Association, 10 units, active; Property Management, 4 units, active.
- **Need:** the company itself as owner and seller, not agent. **Now:** Done for the title and the sale: a title owner can be ticked "the company itself", and its flats are sold with no stand-in owner. Not done: the company's profit on the sale (next round), so the buyer's deposit shows as owed to the seller, which is the company itself (GAP-1 below). The title score no longer marks the company down for having no identity number.
- **Need:** a buyer becomes the owner before any association or management exists. **Now:** Done: hand-over has a "No business yet" choice.
- **Need:** the association owns the shared parts; each owner owns a unit. **Now:** Done. The association page shows the building, the shared parts, the committee, the bylaws and quorum, and says in plain words who owns what.
- **Need:** an association banks its own money. **Now:** Done. An empty Cash & Bank account can be given to the association; it then takes levy money only, and cannot be deleted. Not done: paying money out of it.
- **Need:** one person can owe the association and be owed by the company, never mixed. **Now:** Done and shown: Faarax owes the association $333.00 and is owed $720.00 by the company, on separate screens and separate books.
- **Need:** record a person who is not yet an owner, tenant or user. **Now:** Done. A "New person" form (name, phone, national ID) opens from the buyer picker and the committee picker. It records a person and nothing else; it warns when the phone or ID number is already on record.
- **Need:** the story's own dates. **Now:** Done in the demo: a second company, Dayax Holdings, whose books start 1 January 2026. The sales are dated March and the building page reads "Real Estate Jan 2026 – Mar 2026".
- **Need:** a charge is owed because a service was agreed, never because someone owns something. **Now:** Done. In a building that has a Property Management period, the per-unit Property Management role decides: the Owner Service Charge run and a hand-made owner invoice, a lease, a reservation, an expense or supply charged to the owner, the manager's lists, and the occupancy and vacancy reports. Hassan sees his four flats and their two owners; Hodan and Cali are billed nothing. A building with no Property Management period works as before. Consequence to know: once a building is ticked, months before a unit's first day in Property Management can no longer be billed. Editing, swapping or moving a lease is refused when it would add days outside the unit's role; ending or shortening a lease is never refused by this rule.
- **Need:** an association building has no single owner, and the screen says so. **Now:** Done, on the building page and the association page.
- **Need:** a map pin and the country on the building. **Now:** Done: optional on the building form, read through its own call; a pin outside the country is refused.
- **Need:** money cannot be put on a flat the company does not manage, wherever the attempt is made. **Now:** Done at four more places, built 14 November 2026 (the owner's ruling G): a rent payment entered by hand, a fee rate set on a flat, a rent invoice raised by hand, and an edit that puts rent onto an existing invoice or moves it to another flat. Each is judged on its own day — the payment on the day the money was paid, the invoices on the days they bill. A payment may no longer name a flat that is not its own invoice's. Two fees of one name are added together before a rate is judged, and the same name twice in one request is refused.
  - **Why the check is not inside the fee calculation, where it looks like it belongs.** The Service Fee on rent is taken through the flat's open mandate, so the obvious place for the rule is there. It was deliberately not put there. A check inside the fee calculation forces one of two bad answers: a tenant's rent receipt refused because a fee is not owed, or a fee silently waived with nothing said. Shutting the doors instead means no rent reaches an unmanaged flat in the first place, so the question never arises and the fee calculation is left alone. Recorded at the owner's instruction, 14 November 2026, so that nobody later "fixes" it by moving the rule inside.
  - **The one case that is allowed on purpose:** a lease that began while the flat was in Property Management and is still running keeps billing, and keeps taking the fee, for days after the flat left the role. The service was agreed; the fee is owed. The automatic monthly run and the hand-made invoice both honour it.
- **Not done, your decision needed:** a yearly budget levied monthly (GAP-2 below); whole-building sale and a building-level owner. A saved Property Management start can now be corrected, with a reason and a refusal that names what stands in the way; what is still missing is a mark on the period row itself saying it was corrected, and the same correction for Real Estate and Association periods.

## Owners and buildings
- **Need:** one owner per building, not one record per floor. **Now:** Agreed, not built yet. Design written.
- **Need:** record whether the company owns a building or manages it for someone. **Now:** Agreed, not built yet. Same design.
- **Need:** an owner who is a person, with or without a login. **Now:** Agreed, not built yet.
- **Need:** a buyer with no owner login can receive a handover. **Now:** Done. The admin can give a recorded person an owner login from the handover screen, and the handover then completes. (In the demo, Sucaad already has one, so Plot 19 hands over directly.)
- **Need:** a property owner's own menu. **Now:** Done: "My Units", no "utility" anywhere on the owner's screens.

## Registration and capacity
- **Need:** countries listed, Somalia default, +252 filled in. **Now:** Built, not yet placed on the form (next).
- **Need:** a free map to set a location. **Now:** Built, no key. Not used for titles until a zoom rule exists, because a loose pin is not proof.
- **Need:** registration must not stop at five units. **Now:** The error names the plan, the limit and who to ask. The live cause is still unknown.
- **Need:** realistic plan limits. **Now:** Waiting for real numbers.

## Reservations and leases
- **Need:** hold a unit with a holding deposit. **Now:** Done. The labelling change in the test records was proven to be a renaming only, and the reservations are in the system.
- **Need:** minimum lease length as a company setting. **Now:** Done, with the reservations.
- **Need:** daily letting. **Now:** Agreed, not built yet. Next phase.

## Dates and money
- **Need:** the company's day decides "today", not the server's. **Now:** Done. The company's own timezone decides every date; proven at 00:30, 02:59 and 12:00 Mogadishu time for rent runs, levy runs and payments. The demo was seeded after midnight and shows today's Mogadishu date.
- **Need:** no duplicate service bills in the bulk rent run. **Now:** Done: an invoice and its bills are saved together, and the database refuses a second bill for the same unit and month.

## Reports, messages and screens
- **Need:** working occupancy and meter-reading reports. **Now:** Done, including plots without buildings.
- **Need:** the manager's SMS page works. **Now:** Done.
- **Need:** plain refusal messages. **Now:** Done, including four more this round.
- **Need:** a login deletion never deletes the person. **Now:** Done. Deleting an owner's or tenant's login leaves the person and their money records.
- **Need:** list pages for Stock In and Usage. **Now:** Not built: no endpoint lists them. Your decision.
- **Need:** the predecessor's name gone from e-mails. **Now:** Done. The old contact details are removed; the footers show "[phone to be supplied]" and similar until you give the real ones.
- **Need:** read-only users see no unusable buttons. **Now:** Done.
- **Need:** a clearer menu. **Now:** Done: three equal lines, grouped sections, "Service Bills", "Bank Deposits", "Record Deposit". The dashboard tile now says "Total Units".
- **Need:** each company's own SMS, WhatsApp, e-mail and payment credentials. **Now:** Agreed, not built yet. Safe-storage design written.

## Named gaps: decided, not built
Each was ruled on by the owner on 13 November 2026 (`docs/questions/b16/RULINGS-2026-11-13.md`). They are gaps on purpose, with a reason.

- **GAP-1. The company's own sale deposits sit in "Owed to Sellers" (account 2060).** When the company itself sells a flat, the buyer's deposit is moved at closing from "Buyer Deposits Held" to "Owed to Sellers", as for any seller. The books then show the company owing itself: $52,000 for Dayax Apartments. **Why it is left:** the books balance and no cash is lost; the proper fix is the real-estate trading profit-and-loss (round 6's deferred work), which recognises the sale and clears the balance. **Until then:** only a manual journal can clear it. **Checked on 13 November (read of the code, `docs/briefs/b17/ledger-read-report.md`):** the amount appears on no owner statement, owner ledger, owner portal, payout screen, payables report or message. It is one line on the Balance Sheet, "2060 Owed to Sellers", inside Total liabilities, with no person named. No payout can reach it, and the company's own record can never be an owner row or a payee. Two wordings are loose and name no third party: the chart describes 2060 as "Manual Journals only", and the journal lines of the company's own sales say "owed to the seller".
- **GAP-2. A yearly association budget, levied by month.** An association budget is annual in real life: Dayax's is $24,000 a year, $2,000 a month. Today a budget is one total for a run of months and a levy run levies the whole period at once, so a yearly budget would raise one $24,000 levy. A levy run that charges the whole year at once is unusable. **Why it is left:** it is money code (the levy run, the apportionment and its rounding, arrears by month) and was outside Brief 16. **Until then:** a budget is entered a month at a time; the demo enters November at $2,000, which is right for the story. **What it needs:** a budget year, a levy run that takes one month of it, the rounding rule for the twelve parts, and a ledger review.

## Known defects: recorded, not fixed

### DEF-1. The system can record, but it cannot un-record

A mistake entered into live data has no correction and no removal. One family, not one row per discovery. Named by the owner on 14 November 2026 (`docs/questions/b16/RULINGS-2026-11-14-G-AND-H.md`): "On a client's real data there is no rebuild, and the first typo in a unit's history is permanent."

Known instances:

| | What cannot be undone | Found |
|---|---|---|
| DEF-1a | A saved gallery photograph of a building. No screen and no API route removes one; "Remove" appears only on a photograph just chosen. | 13 November 2026, evening. Task `P1-PHOTO-REMOVE` in `docs/plans/PHASE-1-tasks.md`. |
| DEF-1b | An entry in a unit's history. It cannot be corrected and it cannot be deleted — including the correction entries a trial of "change start date" leaves behind. | 14 November 2026, clearing the demo. |
| DEF-1c | A recorded person. No API route deletes one. | 14 November 2026, clearing the demo. |

A fourth is to be expected. The point of the family is that it should stop being discovered one row at a time: before a new kind of record is added, ask how a wrong one is taken out.

On the demo the cure was to rebuild the database: 25 minutes. On a client's data there is no such cure. Not for fixing today, by the owner's ruling.

## What only you can supply
- The e-mail footer phone, e-mail and postal address.
- The real plan limits (units and buildings per plan).
- A corrected logo file (the current one reads "SUKAAN PRORPERTY L.L.C").
- Which of three things caused the five-unit failure on the live site: older code, a plan set to 5 units, or the sixth building.

## The demo
http://localhost:3215. It holds the finished Dayax Apartments story in its own company, Dayax Holdings (books from 1 January 2026): administrator ahmed@dayaxholdings.test, manager hassan.manager@dayaxholdings.test, the four buyers faarax.yuusuf@dayaxholdings.test and likewise. The first company, Hamar Homes, is unchanged. Every login's password is 12345678. Admin: ahmed@gmail.com. Second admin: yusuf.admin@hamarhomes.test. Manager: hassan.manager@hamarhomes.test. Owner: abdirahman.owner@hamarhomes.test. Tenant: hodan.tenant@hamarhomes.test. Buyer: sucaad.buyer@hamarhomes.test. Service provider: warsan.water@hamarhomes.test. Platform: platform.staff@sukaan.test.
