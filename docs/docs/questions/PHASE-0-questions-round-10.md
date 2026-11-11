# Phase 0 questions, round 10 (Brief 14): the index

**Date:** 2026-11-11. These questions go to the owner. Every question carries its own default, so work that is marked safe goes ahead on the default. The full questions, with their evidence, options and cost of reversing, are in `docs/questions/r10/`.
**89 questions.**


**Also relayed for an answer:** R9-24 to R9-27, P2-1 slice 7's last four decisions (round 9). The books allowlist is at 12, and slice 7 is the last slice.

## A: One owner per building, company-owned or managed, moving a building between the lines (waits for answers)

| # | Question | Default proposed |
|---|---|---|
| R10-A1 | Is the building owner entered once and copied to every unit, or do units stop holding an owner of their own? | (a). Every reader stays as it is. History stays per Unit. A later sale of one flat is an ordinary per-Unit change. |
| R10-A2 | In property management, who may switch on a per-unit owner, and at what level? | (a). While the switch is off, giving any Unit an owner other than the building owner is refused. |
| R10-A3 | Can a building be registered before its owner is known? | (b). It never makes money on a guess. "The Company owns it" must be chosen on purpose, and is never the default value. |
| R10-A4 | How do existing per-unit owners collapse into a building owner? | (a). Units with no Ownership stay with no owner and keep `BACKFILL_ASSUMED`. They are never counted as the Company's. |
| R10-A5 | Does the demo change to fit the ruling, or keep its mixed buildings? | (a). The golden master does not move, and the demo shows the override working. |
| R10-A6 | Is "the Company owns it" set for the whole building, or can it differ unit by unit? | (b). It falls out of A2 at no extra cost. |
| R10-A7 | When the Company owns a building, do the postings follow the flag, or whether an owner row exists? | (a). The branch moves from "has an owner row" to "the owner is the Company", and passes ledger review. |
| R10-A8 | How is "the Company owns this unit" recorded? | (b), once B's first slice lets an Ownership name a Person with no login. Until then, (a) with the sale refusal named. *Depends on R10-B (an owner without a User).* |
| R10-A9 | Can the flag change later: the Company sells the building to an investor, or buys one it manages? | (a). |
| R10-A10 | In an association, who is the building's "one owner"? | (a). It is the party the Company contracts and accounts with. *Depends on R10-B (an organisation Person with no login).* |
| R10-A11 | Does moving a building take it out of its old line, or add a line beside it? | (c). |
| R10-A12 | Does a building move ever change who owns the units? | (a). Leaving an association for PM is refused while units have different owners, unless the override (A2) is switched on as part of the move. |
| R10-A13 | What does "detach from property management" close, when PM's role table is empty? | (a). |
| R10-A14 | Leaving property management: what happens to open leases, unpaid invoices and owner balances? | (a), unless PM is kept alongside. A move never ends a Lease. |
| R10-A15 | Leaving an association: what happens to unpaid levies, an unfinished levy run and the reconciliation? | (a). |
| R10-A16 | Leaving sales: what happens to open listings, deals and double-sale holds? | (a). Sold Units have already left by handover. Only unsold Units move. |
| R10-A17 | What must the person moving a building attest, and who may do it? | (a). A preview lists every refusal before the person attests. *Depends on R10-B (staff as Persons) for the authoriser's name.* |
| R10-A18 | Must a move of a large building be all or nothing in a single step? | (b). "One operation" means one attested decision with one record, not one database transaction. |
| R10-A19 | Are the building owner's fee terms entered once for the building too? | (a). It ends the other "fifteen times". |

## B: The owner as a Person, shared within one company (waits for answers (the first slice is safe now))

| # | Question | Default proposed |
|---|---|---|
| R10-B1 | After the first slice, what comes next: lifting the login requirement, or the identity clean-up? | (b) then (a). Sharing a Person across lines is unsafe while deleting a login deletes the Person (R10-B4). Re-keying money is a ledger-review item and needs its own measurement first. |
| R10-B2 | May one Person have more than one login? | (a). A login already belongs to at most one Person because the field holds a single value, so no index is needed on that side. |
| R10-B3 | How do existing owners with logins map? | (a). An owner signs in and sees exactly what they see today. The exceptions go to the Phase 1 candidate screen (ADR-024). |
| R10-B4 | When an owner's login is deleted, should their Person still be deleted with it? | (a). |
| R10-B5 | Which email and phone should owner messages use? | (a), as its own announced change. At the moment of the switch the recipients are identical, because the values were copied. |
| R10-B6 | What can an owner with no login receive? | (a). |
| R10-B7 | Where are a Person's name and phone edited, and which record wins? | (a) from the slice that lifts the gate, (b) until then. |
| R10-B8 | A company as an owner (an organisation landlord that is not the managing Company). | (a). A login, if it has one, belongs to the organisation Person, and its holder signs in as the owner. |
| R10-B9 | Merging two Persons who are the same human, within one Company. | (a). It can be undone while no new rows point at the survivor. |
| R10-B10 | When someone records a new Person, should the system warn about a likely duplicate? | (a). |
| R10-B11 | What is the least a Person needs to be recorded? | (a). An owner who cannot be reached cannot be sent a statement (R10-B6). |
| R10-B12 | Item A's building-level owner: does it point at a Person, or at a login? | (a). Each Unit's Ownership is derived from it, with `ownerId` filled from the Person's owner login while that field is still required. |
| R10-B13 | Should an owner's login use up one of the Company's staff seats? | (a). Seats are for staff, and charging per owner login would push companies towards owners with no login. |

## C, D, E: Registration form and map picker; reservation and lease minimum; the unit cap (builds now where marked safe)

| # | Question | Default proposed |
|---|---|---|
| R10-E1 | Was the failure the sixth Unit or the sixth Building, and on which system? | treat all three as possible. Before changing numbers, read the Company's `currentPlan` and the exact error text from the screenshot or the log. Fix the message (E4) whichever it was. |
| R10-E2 | What should the plan numbers be? | (b) until the owner names numbers. This is a commercial decision. |
| R10-E3 | Where should a change of plan numbers be made: the seed, or platform data? | (b). |
| R10-E4 | What should the refusal say, and who does it send the person to? | (b). The changed text is recorded as a deliberate ADR-018 exception, because H already rewords refusals. |
| R10-E5 | Is the unit limit counted across the whole Company or per Building? | (a), as built. |
| R10-C1 | Which forms count as "the registration form"? | (b) for the component. The map goes on the building wizard (both copies) and the title chain only. |
| R10-C2 | Should a country be stored as its name, as today, or as a country code? | (a), and drop "Other". |
| R10-C3 | A Building's default country: always Somalia, or the Company's country? | the Company's country, and Somalia when it is unset. |
| R10-C4 | How should a phone be stored once +252 is filled in? | (a). Changing the country changes the code only while the number is empty. Existing numbers are untouched. |
| R10-C5 | Where is a Building's pin kept, and may it appear in the existing Building responses? | (b). |
| R10-C6 | A pin always has more than four decimals. Does that make it location evidence? | (b). |
| R10-C7 | Should a search result place the pin? | (b). |
| R10-C8 | Should a Building's pin pre-fill the title chains of its Units? | (c). The picker opens *centred* on the Building's pin, but places nothing. |
| R10-C9 | "No key and costs nothing": are the OpenStreetMap usage terms acceptable, and should search go through our API? | (b). |
| R10-C10 | When the map cannot load (offline, or a poor connection), can the person still type coordinates? | yes. Typed latitude, longitude and accuracy stay available beside the map, and keep today's precision rules. |
| R10-D1 | A Lease is created PENDING, and PENDING does not hold the Unit. Is a reservation a new record, or should PENDING leases hold the Unit? | (a). (b) changes existing behaviour under the golden master, so it goes to the owner. |
| R10-D2 | While a reservation is live, is the Unit refused to everyone else? | yes. |
| R10-D3 | What happens when a reservation reaches its hold-until date? | (b). The hold-until date is required. "Today" follows item G's company-timezone rule. |
| R10-D4 | Who is the prospective tenant: a Person, or a Tenant record? | a core Person. The Tenant record is created on conversion, and no login is needed. |
| R10-D5 | Which account holds the holding deposit? | (b). |
| R10-D6 | When the reservation becomes a lease, what does the deposit become? | (a). |
| R10-D7 | Who keeps a forfeited holding deposit? | (c) once A lands. Until then, forfeit goes to the owner only. |
| R10-D8 | Must every reservation carry a deposit, and is there an upper limit? | required, more than zero, with no upper limit. The amount is shown against one month's rent. |
| R10-D9 | "Some companies let by the day": is a minimum-length setting enough, or must daily letting be built? | (a) now. (b) is a separate piece of work: rent runs, proration and the golden master. |
| R10-D10 | Where does the setting live, and does it apply to existing leases? | in `CompanySettings` (`schema.prisma:245-256`), changed by a company admin, applied to new leases and renewals only. Existing leases are never re-checked. |

## F: The platform console and per-company credentials (waits for answers (hardening items are safe now))

| # | Question | Default proposed |
|---|---|---|
| R10-F1 | Who enters a company's integration credentials: Sukaan's platform staff, the company admin, or both? | (c). The company admin is told by email whenever platform staff change their integrations. |
| R10-F2 | Once a secret is saved, is it ever shown again, to anyone? | (a), for platform staff and company admins alike. The webhook URL stays copyable, because WaafiPay needs it; it is a routing address, not a password. The platform `webhookSecret` stops being returned. |
| R10-F3 | One server key for every company's secrets, or a key per company? | (a) now, with the blob format leaving room for (b). |
| R10-F4 | When is the key rotated, and what must keep working while it is? | (a). The server refuses to start if any encrypted row fails to decrypt. |
| R10-F5 | Who may hold the key? | (a). |
| R10-F6 | How are changes to integrations recorded? | (a). |
| R10-F7 | What does "Configured" mean, and must a save verify before it is kept? | (a), with no automatic re-checking for now. |
| R10-F8 | Can a company's WaafiPay merchant details be changed while payments are in flight? | (a), and from now on each new transaction records its merchant UID and environment. This is money, so the build gets a ledger review. |
| R10-F9 | A refund for a payment taken under the old merchant, after the merchant has changed: allowed? | (a). It needs the stamp from R10-F8. Older payments, which carry no stamp, count as the current merchant's. |
| R10-F10 | WhatsApp: keep the QR-code (WhatsApp Web) link, or move to Meta's business API? | (a) for go-live. (b) waits until a client asks for it. |
| R10-F11 | SMS: must every company bring its own Hormuud account and sender ID? | (a). |
| R10-F12 | Email: may a company without its own sending domain send from a Sukaan address? | (a), so onboarding never waits on DNS. |
| R10-F13 | Are the plain-text webhook tokens fixed before the console ships? | (a). |
| R10-F14 | May two companies use the same WaafiPay merchant UID? | (a). |
| R10-F15 | May a read-only (switched-off) company still replace its integration credentials? | (a), and platform staff can always do it under R10-F1 (c). |
| R10-F16 | Onboarding: what order of steps, and should the admin's password stop being emailed? | (a). The PM Entitlement is written with source `manual_override` until plans drive entitlements. |
| R10-F17 | Support access: should Sukaan staff be able to see a company's screens, and how? | (a). There is no write access in support mode. |
| R10-F18 | Billing: does a plan decide what a company may use, or do platform staff set it by hand? | (a). |
| R10-F19 | May platform staff delete audit rows? | (a). |

## G, H: The timezone rule; the small defects (H and the auto-invoice fix build now; the timezone rework waits)

| # | Question | Default proposed |
|---|---|---|
| R10-G1 | What is the rule, word for word? | (a), with E-6 amended: statement and reconciliation periods are business days, with moments placed by the Company's zone. B-2, B-9 and I-3 stand as the storage form (see G3). |
| R10-G2 | Where does the Company's zone come from, and who may change it? | (a). |
| R10-G3 | How is a calendar day stored: a date, or a moment? | (a). It is what core and assoc already do and what PM writes in production, so the golden master stays byte-identical. Only the Books Start Date moves, from 21:00Z the day before to 00:00Z on the day. |
| R10-G4 | What happens to dates already written in another frame? | (a). |
| R10-G5 | Do the scheduled jobs run per Company, in its zone? | (a). |
| R10-G6 | Which day decides a document number's year, and does the one-day slack in sales go? | (a). |
| R10-G7 | How is the change pinned? | (a), plus (b) if the ledger review asks for it. |
| R10-G8 | Does fixing auto-invoice need its own decision? | (a). |
| R10-H1 | Units with no Building: fix two reports, or every `building!`? | (a). |
| R10-H2 | What does a building manager get under SMS? | (b). |
| R10-H3 | How far does the rename go? | (a). |
| R10-H4 | The new sentences: what do they say, and are they changed in the API or the web? | (a). The Features Guide quotes and the API tests are updated in the same landing. |
| R10-H5 | The pages these fixes change. | (a). |
