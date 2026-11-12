# Round 10: the questions still open, grouped by what they block

**Counts: of the 89 round-10 questions, 14 are answered by you, 6 are settled by a default you adopted, 1 is moot, and 68 are open with nothing written against them. Of those 68, 10 are already built on their default and have been shown to you without objection (group Z), so 58 actually wait on you.**

How it was counted.
- Answered by you (14): D2, D6, D7, D9, C6, E1, E4, G1, G2, G3, H1, H2, H3, H4.
- Settled by an adopted default (6): D1, D3, D4, D5, G4, H5. They were settled through the fifteen ruling questions R10-R1 to R10-R15, every default of which you adopted in Brief 15. Those fifteen are not among the 89.
- Moot (1): G8. The auto-invoice fix was built, reviewed and landed as a defect, so nothing is left to decide.
- Everything else is listed below. Each line says what is asked and what happens if you say nothing.

Group sizes: M 13, A 14, B 9, C 2, D 0 (plus 4 extra points), F 17, G (rest of the timezone rule) 3, Z 10.

---

## M. Brief 16 milestone: "a building is registered once and works in all three businesses"

None of these stops Brief 16. Each can be built on its default, and the line says what changes if you answer differently. The milestone's own new design points (shared parts register, committee and terms, bylaws, voting rule, quorum, building-level title chain, cost, asking price, agent or principal, listing description, viewings) are not among the 89, so they are not listed here.

- R10-A11. When a building is moved, does it leave its old business, or is a business added beside it? Default if you say nothing: leave by default, with "keep Property Management running alongside" offered where both can run together (Property Management with an association, or with sales). Build without it: yes. The ticks add businesses beside each other, which fits this default. If you answer "always leave the old one", the ticks must become either/or.
- R10-A14. When a building's Property Management is cleared, what happens to open leases, unpaid invoices and owner balances? Default if you say nothing: clearing is refused while any unit has an active or pending lease, an unpaid invoice or an owner balance not paid out; a move never ends a lease. Build without it: yes, the tick simply refuses.
- R10-A15. When a building's association is cleared, what happens to unpaid levies, an unfinished levy run and the reconciliation? Default if you say nothing: refused while any levy is unpaid, a levy run is in progress, or the latest reconciliation does not match. Build without it: yes.
- R10-A16. When a building's sales is cleared, what happens to open listings, deals and double-sale holds? Default if you say nothing: refused while any unit has an open listing, an unfinished deal or an unresolved hold; sold units have already left. Build without it: yes.
- R10-A13. What does clearing Property Management actually close, given that its role records are empty today? Default if you say nothing: fill the role records first, then close them together with the management agreements, and amend the earlier rule to "every live unit in Property Management". Build without it: yes, the tick records the dated attachment and the closing of role records waits.
- R10-A10. In an association building, who is "the one owner"? Default if you say nothing: the Association itself, recorded as an organisation. Build without it: yes, the association page shows its building and leaves the owner out until the building-level owner is built.
- R10-C1. Which forms count as "the registration form" for country, phone and map? Default if you say nothing: one shared component; the map goes on the building registration wizard (both copies) and the title chain only. Build without it: yes.
- R10-C3. A building's default country: always Somalia, or the company's own country? Default if you say nothing: the company's country, and Somalia when none is set. Build without it: yes.
- R10-C5. Where is a building's map pin kept, and may it show in the existing building responses? Default if you say nothing: kept on the building's address and read through a new screen call, with the existing responses unchanged. Build without it: yes; the pin can be left off the registration screen until you answer.
- R10-E2. What should the plan limits (units and buildings per plan) be? Default if you say nothing: the numbers stay as they are on each company's plan. Build without it: yes, registration enforces whatever the plan says. This is your commercial decision.
- R10-E5. Is the unit limit counted across the whole company or per building? Default if you say nothing: across the whole company, as it works today. Build without it: yes.
- R10-F16. How should a new company be onboarded, and should the admin's password stop being emailed? Default if you say nothing: a guided sequence (company, plan, businesses, integrations, then an invitation where the admin sets their own password); the Property Management entitlement is written at creation, marked as set by hand. Build without it: yes; a business that has not been bought simply shows LOCKED.
- R10-F18. Does a plan decide what a company may use, or do Sukaan staff set it by hand? Default if you say nothing: staff set it by hand for go-live; billing screens come later. Build without it: yes, this is what makes an unbought business show LOCKED.

---

## A. The building-level owner (one owner per building, company-owned or managed, moving a building, whole-building sale)

Not built in Brief 16. These block the whole of that piece.

- R10-A1. Is the building owner entered once and copied to every unit, or do units stop holding an owner? Default if you say nothing: it is a building-level fact; the system writes each unit's ownership from it; history stays per unit.
- R10-A2. In Property Management, who may switch on a per-unit owner, and at what level? Default if you say nothing: a switch per building, company admin only, with a recorded reason; while it is off, giving a unit any owner other than the building's is refused.
- R10-A3. Can a building be registered before its owner is known? Default if you say nothing: yes, as "owner to be confirmed", but no lease may start and no rent run includes the building until it is set; "the Company owns it" must be chosen on purpose and is never the default.
- R10-A4. How do existing per-unit owners collapse into a building owner? Default if you say nothing: units with no owner stay with no owner, stay marked as assumed, and are never counted as the Company's.
- R10-A5. Does the demo change to fit the ruling, or keep its mixed buildings? Default if you say nothing: the demo keeps them and shows the per-unit override working.
- R10-A6. Is "the Company owns it" set for the whole building, or can it differ unit by unit? Default if you say nothing: set for the building and inherited, but a single unit may name the Company as its owner.
- R10-A7. When the Company owns a building, do the postings follow the flag, or whether an owner record exists? Default if you say nothing: they follow the flag, and the change goes through ledger review.
- R10-A8. How is "the Company owns this unit" recorded? Default if you say nothing: as an owner who is a Person with no login once that exists; until then a flag only, with the sale of such a unit refused and the reason stated.
- R10-A9. Can the flag change later (the Company sells a building to an investor, or buys one it manages)? Default if you say nothing: the flag is never edited; a change is a dated change of owner for every unit, under the same refusals.
- R10-A12. Does moving a building ever change who owns its units? Default if you say nothing: never; leaving an association for Property Management is refused while units have different owners, unless the per-unit switch is turned on as part of the move.
- R10-A17. What must the person moving a building attest, and who may do it? Default if you say nothing: company admin only, with a reason of at least 20 characters and a supporting document where an association or a management agreement is involved; a preview lists every refusal first; recording the authoriser's name needs staff recorded as Persons.
- R10-A18. Must a move of a large building be all or nothing in a single step? Default if you say nothing: no; one recorded plan applied unit by unit and resumable, with the building shown as "moving" until done.
- R10-A19. Are the building owner's fee terms entered once for the building too? Default if you say nothing: yes, a building-level default copied to each unit's management agreement, still editable per unit.
- R10-B12. Does the building-level owner point at a Person, or at a login? Default if you say nothing: a Person; each unit's ownership is derived from it.

---

## B. Person, beyond the first slice

The first slice is built: a recorded Person can be given an owner login from the handover. These decide what comes next.

- R10-B1. After the first slice, what comes next: lifting the login requirement, or the identity clean-up? Default if you say nothing: the clean-up first (who owns a Person's details and deletion), then re-keying owner money on the Person and lifting the login requirement.
- R10-B3. How do existing owners with logins map to Persons? Default if you say nothing: matched one to one; an owner signs in and sees exactly what they see today; the exceptions are listed and left unlinked.
- R10-B4. When an owner's login is deleted, should their Person still be deleted with it? Default if you say nothing: no; deleting a login only removes the login, and a Person is deleted on its own and refused while it holds any role, history or money. (Today the Person is deleted, which can erase a shared tenant or buyer; the new path already refuses it.)
- R10-B5. Which email and phone should messages to owners use? Default if you say nothing: the Person's contact details, as its own announced change; recipients are identical at the moment of the switch.
- R10-B6. What can an owner with no login receive? Default if you say nothing: everything an owner with a login receives, sent to the Person's contacts (statements and invoices by SMS and email); only the portal is missing.
- R10-B7. Where are a Person's name and phone edited, and which record wins? Default if you say nothing: the Person is the only place identity is edited, from the slice that lifts the login requirement; until then the existing copying stays.
- R10-B8. A company as an owner (an organisation landlord that is not the managing Company). Default if you say nothing: an organisation Person with its own phone and email, an optional registration number and an optional individual as contact; a login, if it has one, belongs to it.
- R10-B9. Merging two Persons who are the same human, within one company. Default if you say nothing: a company admin picks the survivor and which details it keeps; the other is kept, marked as merged, never deleted; undoable while nothing new points at the survivor.
- R10-B13. Should an owner's login use up one of the company's staff seats? Default if you say nothing: no; seats are for staff.

---

## C. Country and phone field, map picker wiring, pin zoom rule

The field and the picker are built and not yet placed on the forms (registration-form questions are in M). You answered the pin zoom rule (a loose pin is not evidence). What is open is how map search works.

- R10-C7. Should a search result place the pin? Default if you say nothing: no; search only moves the map and the person taps to place the pin. (No search exists yet.)
- R10-C9. Are the OpenStreetMap usage terms acceptable, and should map search go through our own server? Default if you say nothing: yes; map tiles come from the browser with credit shown, and search goes through our server with a cache and a rate limit, with both addresses configurable.

---

## D. Reservations screens

None of the 89 is left in this group. Reservations are built and reviewed but not landed, and the next step is technical. Four points from the reviews, not among the 89, still need your word:

- Converting a reservation when the lease has no deposit invoice yet. Default if you say nothing: the conversion refuses and says "Issue the lease's deposit invoice first, then convert."
- Reversing a conversion or a forfeit. Default if you say nothing: there is no reversal yet; it stays a named gap.
- Holding-deposit cash in the collected-money reports. Default if you say nothing: it stays out, as security-deposit applications already do.
- A reserving Person who has become inactive. Default if you say nothing: still counts as a party to the unit.

---

## F. Platform credentials (the platform console and per-company credentials)

Not built. Only the safe hardening items are possible now.

- R10-F1. Who enters a company's integration credentials: Sukaan staff, the company admin, or both? Default if you say nothing: both; staff may enter or replace them during onboarding and support, every change shows who made it, and the company admin is emailed.
- R10-F2. Once a secret is saved, is it ever shown again, to anyone? Default if you say nothing: never, to staff or admins; the screen shows "set on date by name"; the webhook address stays copyable; the platform webhook secret stops being returned.
- R10-F3. One server key for every company's secrets, or a key per company? Default if you say nothing: one key now, renamed, required at start-up and version-tagged, leaving room for a key per company later.
- R10-F4. When is the key rotated, and what must keep working meanwhile? Default if you say nothing: only on suspicion of compromise or when someone with server access leaves; the current and previous key both work during rotation; the server refuses to start if any secret fails to decrypt.
- R10-F5. Who may hold the key? Default if you say nothing: you and one named engineer, never in a repository or a chat.
- R10-F6. How are changes to integrations recorded? Default if you say nothing: an append-only change log of who, when and which fields changed, never the values; a reason is required when staff make the change.
- R10-F7. What does "Configured" mean, and must a save be verified before it is kept? Default if you say nothing: every save is verified first and refused on failure; the screen shows the last verified date; no automatic re-checking for now.
- R10-F8. Can a company's WaafiPay merchant details be changed while payments are in flight? Default if you say nothing: refused while any payment is pending or processing, saying how many and how old; each new transaction records its merchant and environment. This is money and gets a ledger review.
- R10-F9. Is a refund allowed for a payment taken under the old merchant, after the merchant changed? Default if you say nothing: the automatic refund is refused and staff refund it by hand; older payments count as the current merchant's.
- R10-F10. WhatsApp: keep the QR-code link, or move to Meta's business service? Default if you say nothing: keep the QR-code link for go-live; Meta's service waits until a client asks.
- R10-F11. SMS: must every company bring its own Hormuud account and sender name? Default if you say nothing: yes, with no fallback.
- R10-F12. Email: may a company without its own sending domain send from a Sukaan address? Default if you say nothing: yes, "on behalf of" the company with its reply-to, until it verifies its own domain.
- R10-F13. Are the plain-text webhook tokens fixed before the console ships? Default if you say nothing: yes, in this build.
- R10-F14. May two companies use the same WaafiPay merchant number? Default if you say nothing: no; a save using another company's number is refused.
- R10-F15. May a switched-off (read-only) company still replace its integration credentials? Default if you say nothing: yes, and staff always can.
- R10-F17. Should Sukaan staff be able to see a company's screens, and how? Default if you say nothing: a read-only support session the company admin grants, ending after 24 hours, logged, with a banner on screen.
- R10-F19. May platform staff delete audit rows? Default if you say nothing: no; the route is removed.

---

## G. The rest of the timezone rule

The company's own timezone now decides "today" for rent runs, levy runs and payments. These three remaining pieces are not built.

- R10-G5. Do scheduled jobs run per company, on that company's day? Default if you say nothing: yes; each daily job runs once per local day for each company (01:00 local by default).
- R10-G6. Which day decides a document number's year, and does the one-day slack in sales go? Default if you say nothing: the document's own business year; "not in the future" checks compare exact business days (today allowed, tomorrow refused) and the slack is removed.
- R10-G7. How is the timezone change pinned so it cannot creep back? Default if you say nothing: the existing money comparison stays identical, a new boundary test runs at month-end and year-end, and a build-time rule forbids the server's own day functions.

---

## Z. Blocks nothing now (already built on their default, no objection so far)

If you agree, say nothing. If you disagree, say which.

- R10-B2. May one Person have more than one login? Default: yes, several; each login keeps its one role.
- R10-B10. When someone records a new Person, should the system warn of a likely duplicate? Default: yes, a warning only, on the same phone or ID number within the company.
- R10-B11. What is the least a Person needs to be recorded? Default: a name plus at least one of phone or email.
- R10-C2. Store a country by name or by code? Default: by name, from a full list, and drop "Other".
- R10-C4. How is a phone stored once +252 is filled in? Default: in full international form; the code follows the country only while the number is empty; existing numbers are untouched.
- R10-C8. Should a building's pin pre-fill its units' title chains? Default: never; the picker opens centred on the building's pin but places nothing.
- R10-C10. If the map cannot load, can the person still type coordinates? Default: yes, with today's precision rules.
- R10-D8. Must every reservation carry a deposit, and is there an upper limit? Default: required, more than zero, no upper limit, shown against one month's rent.
- R10-D10. Where does the minimum-lease setting live, and does it apply to existing leases? Default: in company settings, changed by the company admin, applied to new leases and renewals only.
- R10-E3. Where should plan numbers be changed: the seed, or platform data? Default: a one-off change to platform data, with the seed never overwriting an existing plan.
