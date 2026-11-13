# What was solved: the client's needs and the system now

Done = built, tested, in the system. Other tags say what is not.

## One building, three businesses (Brief 16)
- **Need:** register a building once and use it in Real Estate, an owners' association and Property Management. **Now:** Done. The building form has a last step, "Businesses", with a tick per business. A tick starts a dated period; clearing it ends the period, which stays on record. Nothing about the building is typed twice. A business the company has not bought shows locked.
- **Need:** one history of the building, not three tabs. **Now:** Done. The building page lists each business with its period, units and status. For Dayax Apartments: Real Estate, ended, $400,000 → $520,000; Association, 10 units, active; Property Management, 4 units, active.
- **Need:** the company itself as owner and seller, not agent. **Now:** Done for the title and the sale: a title owner can be ticked "the company itself", and its flats are sold with no stand-in owner. Not done: the company's profit on the sale (next round), so the buyer's deposit shows as owed to the seller, which is the company itself.
- **Need:** a buyer becomes the owner before any association or management exists. **Now:** Done: hand-over has a "No business yet" choice.
- **Need:** the association owns the shared parts; each owner owns a unit. **Now:** Done. The association page shows the building, the shared parts, the committee, the bylaws and quorum, and says in plain words who owns what.
- **Need:** an association banks its own money. **Now:** Done. An empty Cash & Bank account can be given to the association; it then takes levy money only, and cannot be deleted. Not done: paying money out of it.
- **Need:** one person can owe the association and be owed by the company, never mixed. **Now:** Done and shown: Faarax owes the association $333.00 and is owed $720.00 by the company, on separate screens and separate books.
- **Not done, your decision needed:** a screen to record a new person (buyers are seeded); a yearly budget levied monthly (a budget is one total, levied at once); March-dated sales in the demo (its books start 1 August 2026, so the sales are dated August); the building manager sees all ten flats, not his four (fix in progress); no map pin on the building; whole-building sale and a building-level owner.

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

## What only you can supply
- The e-mail footer phone, e-mail and postal address.
- The real plan limits (units and buildings per plan).
- A corrected logo file (the current one reads "SUKAAN PRORPERTY L.L.C").
- Which of three things caused the five-unit failure on the live site: older code, a plan set to 5 units, or the sixth building.

## The demo
http://localhost:3215. It holds the finished Dayax Apartments story. The four buyers sign in as faarax.yuusuf@dayax.test and likewise. Every login's password is 12345678. Admin: ahmed@gmail.com. Second admin: yusuf.admin@hamarhomes.test. Manager: hassan.manager@hamarhomes.test. Owner: abdirahman.owner@hamarhomes.test. Tenant: hodan.tenant@hamarhomes.test. Buyer: sucaad.buyer@hamarhomes.test. Service provider: warsan.water@hamarhomes.test. Platform: platform.staff@sukaan.test.
