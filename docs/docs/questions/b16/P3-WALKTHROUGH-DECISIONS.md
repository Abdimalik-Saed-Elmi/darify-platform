# Brief 16, Phase 3: what the Dayax walkthrough found, and what I am building without your answer

Friday 13 November 2026, 04:50. The full step table is in `docs/briefs/b16/dayax-report.md`; the screenshots are in `docs/demo/dayax/`.

## The result

The story was driven through the screens three times. Of 28 steps, 19 click through and 9 are defects. Three steps needed a call to the API because no screen could do them. The story could not be clicked in its own order.

What already works by clicking: registering the building once and ticking Real Estate; the title chain entered once for ten flats; the Association tick with nothing about the building typed again (quotas total 100%); the Property Management tick on four of ten units; the 10% fee; Hassan as manager; tenants, leases, the rent run and payments; the budget and the levy run.

The proof reads correctly on the screens: Faarax owes the association $333.00 (two levies, $166.40 and $166.60) and is owed $720.00 by the company (two rents of $400 less two fees of $40). Neither figure appears on the other side.

## The defects that block the story, and the decision I took on each

You have not answered since Brief 16, so each is built on my recommendation. Say so if any is wrong; each is a separate commit and can be taken out.

| # | Defect | What I am building | Cost if you disagree |
|---|---|---|---|
| 1 | The company cannot be named as owner, title holder or seller. Every one of the ten sales was held as a possible double sale and needed a second administrator to clear it. | The company gets its own Person record, made on first need. A title-chain owner can be ticked "the company itself". A flat whose title holder is the company is sold by the company, with no owner login needed. | One API commit and one web commit to revert. |
| 2 | A sold flat can only be handed over INTO Property Management or INTO an association. In March neither exists, so the buyers never become owners in the story's order. | A third choice at hand-over: the buyer becomes the owner and the flat joins no business yet. | One commit each side. |
| 3 | No levy payment can be recorded for any association made on a screen: it has no bank account of its own, no screen can give it one, and an account made on the Cash & Bank screen is refused. | A field on the Edit association dialog, and whatever the smallest safe change is so that a new, empty account is accepted. This is money code: it gets an independent ledger review before it lands, and the rule that association money and company money never share an account stays. | One commit each side. |
| 4 | No sale screen has a date, so a March sale is dated today and Real Estate cannot end in March. | A date field on the offer, deposit, closing and close screens (the API already takes the date). | Web only. |
| 5 | Ownership cannot be given a start date on any screen. | A start-date field on the three screens that assign a unit to an owner (the API already takes it). | Web only. |
| 6 | The buyer picker offers only people who already own something. | The buyer picker reads the list of all recorded people. | Web only. |

## Left for you to rule on: not built

1. **Recording a new person.** No screen records a person who is not yet an owner, tenant or user. The endpoint exists (`POST /admin/persons`; corrected 05:35, I first wrote that it did not), but no existing form is its analogue, so a new form is your decision. The four buyers are therefore seeded. Recommendation: one small "New person" form (name, phone, national ID) reachable from the buyer and committee pickers.
2. **The budget.** The budget screen takes one total for a run of months, and a levy run levies the whole period at once. "$24,000 a year, $2,000 a month" cannot be entered as a year: a yearly budget would raise one $24,000 levy. The walkthrough enters November as one month at $2,000. Recommendation: a yearly budget that the levy run splits by month. It is money code and was not in this brief.
3. **Books Start Date.** The demo company's books start on 1 August 2026. A deposit dated March 2026 will very likely be refused. For the demo I will move the demo company's Books Start Date back to 1 January 2026 in the demo seed only, if nothing else in the seed depends on it; otherwise the deposits will be dated on or after 1 August and I will say so.
4. **Building type.** The list is Residential, Commercial, Mixed use. There is no "apartment block". Residential was chosen.
5. **Mandate.** Nothing on any screen is called a mandate. The fee is set per unit on the owner's Units tab, and a new fee starts as a fixed amount, so "10" means ten dollars until "Percentage of rent" is chosen.
6. **Smaller things** are listed under defect 8 in the walkthrough report (title completeness stuck at 80/100, sign-in limited to ten logins in fifteen minutes, the manager's dashboard not naming the new building, "Chair" for chairman).

## Added 05:35: what the ledger reviews of the fixes left for you

Both API fixes landed on `phase-0/boundaries` (`65a58c3`) after an independent ledger review each. Fixed before landing: an association's account can no longer be deleted; a "company itself" title link can no longer be used to sell a flat that has an owner on record; the company's own record cannot be picked as buyer, tenant, committee member or levy payer.

Not fixed, for you to rule on:

1. **The company's own sale deposits.** When the company is the seller, the buyer's deposit is posted at close from "Buyer Deposits Held" to "Owed to Sellers", as for any seller. So the books show the company owing itself (for Dayax, $52,000). The books balance and no cash is lost, but only a manual journal can clear it. The reviewer advised leaving it: the proper fix is the trading profit-and-loss, which you ruled out of this run.
2. **No audit row when a title owner is recorded as "the company itself".** Only an administrator can do it, and the unit's history records who did. A separate audit row needs a new entry type.
3. **An owner recorded after the company's offer was opened** is caught only at hand-over, after the close has moved the deposit.
4. **An association's account** can still be renamed or deactivated; money cannot leave it at all until the posting for that exists (ADR-045); two simultaneous requests giving the same account leave one with an unclear error.
5. **A company-owned flat shows as unowned** on the owner screens until it is handed over, and bears no levy between owners.

## Added after the second walkthrough: the story now clicks in order; two things remain

The second drive clicked all 26 steps in the story's order with no API call, no stand-in owner and no double-sale hold. 22 pass. The arrears screen lists Faarax alone at $333.00; his owner ledger reads $720.00. Report: `docs/briefs/b16/dayax-report-2.md`.

**1. March sales cannot be recorded in the demo company.** The 5 March deposit was refused: "The deposit is dated before the Books Start Date (2026-08-01)." The seed's opening balances, opening stock, subscription and the Waberi association's months all hang on that date, so I did not move it. The sales are dated August, and the building page reads "Real Estate Jan 2026 – Aug 2026". To show March you would need a demo company whose books start on or before 1 January 2026. Say if you want one seeded.

**2. The building manager sees all ten flats. Not fixed, because the diagnosis found a money question that is yours.** The builder stopped, as instructed, and built nothing.

- The Owner Service Charge run bills by ownership alone. It reads no Property Management role. Hodan and Cali, whose six flats are not in Property Management, are rows in that run from September. In the demo they read "missing rates", so nothing is billed today; they would be billed as soon as a rate is set.
- Nothing refuses a lease on one of the six flats, and the lease picker offers them as vacant.
- The administrator's dashboard, occupancy and vacancy reports count the six as vacant rentable units (Dayax reads 4 of 10 occupied).
- Two records disagree about the six: each has an open Management Mandate (one is opened with every ownership) and no Property Management role.

Decisions needed, with my recommendation:

| # | Question | Recommendation |
|---|---|---|
| a | What means "in Property Management": the per-unit role, or the mandate? | The per-unit role, in buildings that have a Property Management period. Buildings with no period behave as today. |
| b | Should the Owner Service Charge run leave out units with no role in such a building? | Yes. Money code: needs a ledger review. |
| c | Should a lease be refused on such a unit? | Yes. |
| d | Should the manager's unit and owner lists, and the administrator's vacancy and occupancy counts, follow the role? | Yes for the manager. For the administrator, yes on Property Management reports only. |

With those four answers the fix is small (about 60 lines for the lists, two more call sites for the money) and is designed in `docs/briefs/b16/p3m-report.md`.
