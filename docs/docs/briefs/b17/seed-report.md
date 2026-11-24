# Builder SEED: the Dayax story in its own company, books from 1 January 2026

Branch `spike/b15-demo-seed`, worktree `C:\dev\sukaan-wt\b14-hweb-api`. Base 69c4012 (tree was clean). **Commit 0e26e0e**, pushed (no force). Not committed here: this report. Nothing was run against the demo: I sent no request, ran no seed and no script, started and stopped nothing. I ran one read-only type check (`tsc --noEmit -p scripts/demo/tsconfig.json`): my new seed has no error; the one error it prints (`seed-three-lines.ts(387,204)`, "handover.attached is possibly null") was already there and I left it.

## What changed (script files only; `src/` and the first company untouched)
- `scripts/demo/dayax-seed.ts` (rewritten, whole file): after the reset it creates a second company, **Dayax Holdings** (code DX, `info@dayaxholdings.test`, Africa/Mogadishu, USD, max 5 buildings), then the four buyers in it. Steps, in order, all through the services the first seed uses: company; Enterprise plan and an active membership (1 Dec 2025 to 31 Dec 2027); Company Settings (rent due day 5); administrator Ahmed, second administrator Yusuf, manager Hassan (a MANAGER login plus an Employee, no building yet: step 14 assigns Dayax Apartments to him); a Person for each administrator (as `seed-three-lines.ts` does); entitlements `assoc` and `sales` through `setEntitlement` (so all three businesses are on); `setBooksStartDate` 2026-01-01 (creates the chart); two Cash & Bank accounts (Premier Bank $20,000, Cash box $1,500) with Opening Balances dated 28 Dec 2025, then `confirmOpeningBalances`; payment methods Cash and Bank transfer; the four unit types the first company has; the four buyers as recorded Persons (national ids DX-1001 to 1004). It refuses if the logins already exist, and is idempotent on the company e-mail and the buyers. It saves the new company id to `.demo/dayax-state.json`. Reuse note: demo-company.ts exports no function for chart, accounts or settings, and I may not touch `src/`, so the services are called with the same arguments rather than copying the first seed's blocks.
- `scripts/demo/dayax-click.cjs`:21-48: company name, the three logins, the buyer logins, and the story's dates (`DATES`: registered 15 Jan, sold/handover 20 Mar, Real Estate ends 31 Mar, association 14 Jun, PM 1 Sep, leases and runs 1 Nov).
- `scripts/demo/dayax-steps.cjs`: `SALE`/`closingDay` (:242-246: offers 2 Mar, every deposit 5 Mar, closings started and closed 10, 11, 12 Mar); step 6 (:434) no longer tries a March deposit and then falls back to August: it just drives the 5 March deposit; the "Hamar Homes" title-page checks (:197-205) now check the company name "Dayax Holdings"; step 9 (:630) and step 23 (:1063) now expect "Jan 2026 – Mar 2026"; the old "cause is the Books Start Date" defect texts are removed.
- `scripts/demo/dayax.sh`: comments only.
- The ten-minute slices are unchanged (steps 1 to 6, 7, 8 to 11, 12 to 18, 19 to 26).
- **The old company's Dayax building: out.** The scripts sign in only as the new company's users, so the story exists once, in Dayax Holdings. Nothing was removed from Hamar Homes, which never had it after a reset. Nothing broke.

## The new company's logins (same password as the first company's, written in DEMO.md)
Scheme: every login of the new company is `<name>@dayaxholdings.test`; the first company's are `ahmed@gmail.com` and `@hamarhomes.test`, so the two cannot meet.
| Who | Login |
|---|---|
| Administrator (drives the story) | ahmed@dayaxholdings.test |
| Second administrator (clears a hold, if one is ever raised) | yusuf.admin@dayaxholdings.test |
| Building manager Hassan (step 26) | hassan.manager@dayaxholdings.test |
| Buyers' owner logins, made by the handover dialog in step 8 (they exist only after step 8) | hodan.cumar@, cali.nuur@, zahra.maxamed@, faarax.yuusuf@ dayaxholdings.test |
Hodan, Cali, Zahra and Faarax are recorded Persons from the seed; their owner logins appear when the click-through hands the flats over, as before. The platform login (`platform.staff@sukaan.test`) sees the new company's entitlements too.

## The date rules (read in `C:\dev\sukaan-wt\b15-int`, `phase-0/boundaries` @ 65a58c3, read only)
Today in the demo is 13 Nov 2026; Books Start Date 1 Jan 2026.
| Rule (file) | What it says | Story date | Passes |
|---|---|---|---|
| Deposit before Books Start Date (the refusal seen in report 2; `cash-and-bank-posting.service.ts`, `deal.service.ts`) | no deposit dated before 1 Jan 2026 | deposits 5 Mar | yes |
| Deal change not in the future (`deal-rules.ts:111`, `transitionDate`) | not more than a day ahead | all dates before today | yes |
| Deal changes in order (`deal-rules.ts:113`, `dateMove` in `deal.service.ts:105-119`) | a change may not be dated before the deal's previous change | offer 2 Mar, deposit 5 Mar, start closing and close 10/11/12 Mar | yes |
| Listing available-from (`listing.service.ts`) | no date rule | 1 Mar | yes |
| Handover FUTURE_TRANSFER (`core/unit-handover.ts:226`) | transfer date not after today (company clock) | 20 Mar | yes |
| Handover SALE_NOT_CLOSED (`sales/unit-handover-source.ts:27`) | sale must be CLOSED | all ten closed 10 to 12 Mar | yes |
| TRANSFER_INSIDE_EARLIER_OWNERSHIP (`core/ownership.service.ts:~205`) | no earlier Ownership row may reach the transfer date | the title chain is not an Ownership row; the company holds none; same path that passed in report 2 | yes (read, not run) |
| TRANSFER_BEFORE_SELLER (`ownership.service.ts`) | transfer after the seller's Ownership began | no seller Ownership exists | not triggered |
| END_BEFORE_LAST_CLOSING (`sales/building-attachment.service.ts:237-259`) | end date not before the last closing in the period | ends 31 Mar, last closing 12 Mar | yes |
| BUILDING_HAS_OPEN_SALES (same file) | no deal in a non-finished state | all ten closed | yes |
| Real Estate attach from-date (`building-role.service.ts`) | one open attachment at a time; no future/books rule found | 15 Jan, ownership of the company from 10 Jan in the title chain | yes |
| Title chain evidence not in the future (`title-chain.service.ts:432`) | not future | evidence dated 10 to 12 Jan 2026 | yes |
| Books Start Date not in the future, locked once entries exist (`journal-rules.ts:112,125`) | set before any entry | seed sets 1 Jan before the accounts | yes |
| Cash & Bank opening date not in the future (`cash-and-bank-rules.ts:336`) | past | 28 Dec 2025 | yes |
| Association tick from 14 Jun; Property Management from 1 Sep | no rule found tying the from-date to ownership start or to the end of Real Estate (report 2 already saw June accepted after Real Estate ended); the owners now hold from 20 Mar, before both | 14 Jun, 1 Sep | yes |
| Levy budget and run month (`assoc/levy-run.service.ts:93-101`) | period starts on the first of a month, no overlapping budgets; postings dated after the Books Start Date | Nov 2026 | yes |
| Minimum lease term (`services/lease.service.ts:218`, `lease-minimum-rules.ts:84`) | the company's minimum, if set | 12 months from 1 Nov; no minimum is seeded | yes |
| Rent run month | the screen offers November 2026 (today's month); no books rule | Nov 2026 | yes |
| Period locks | none exist in this source (searched for lock, closed-period) | | not applicable |

**No step is found that cannot carry its date through a screen.** The one part I could not prove by reading: the date pickers in the Take deposit, Start closing, Close sale and Transfer date dialogs reaching March 2026. Report 2 drove June, January and May-2015 dates and 1 to 5 Aug through the same pickers, and the 5 March deposit was typed into the Take deposit picker in the first attempt (it was refused by the API only because of the Books Start Date, not by the picker), so I expect no problem, but it is unrun.

## Rebuild commands and expected times (not run by me)
From `C:\dev\sukaan-wt\b14-hweb-api`, each inside the ten-minute limit:
1. `bash scripts/demo/dayax.sh up`: resets, seeds Hamar Homes (about a minute), the guide extras, builds and starts the web app and API, then seeds Dayax Holdings (about 15 to 30 seconds more). The whole command took a few minutes in earlier runs; the web build is most of it.
2. `bash scripts/demo/dayax.sh click --from 1 --to 6`
3. `bash scripts/demo/dayax.sh click --from 7 --to 7`
4. `bash scripts/demo/dayax.sh click --from 8 --to 11`
5. `bash scripts/demo/dayax.sh click --from 12 --to 18`
6. `bash scripts/demo/dayax.sh click --from 19`
(Slices as in report 2.) Sign in at http://localhost:3215 as `ahmed@dayaxholdings.test`; the first company is still `ahmed@gmail.com`. For DEMO.md: add the new company and its logins; the Dayax building is now in Dayax Holdings, not Hamar Homes; the building page should read "Real Estate Jan 2026 – Mar 2026 10 units $400,000.00 → $520,000.00 Ended".

## What I could not verify (nothing was run)
- That the seed runs: it type checks and follows the first seed's calls, but a field the schema needs and I left out (for example on Employee or Company) would show only when it runs. First thing to read in `up`'s log if it fails: the Dayax seed output.
- That the account picker's first option (used for the deposit and the rent payments) is "Premier Bank"; any account works for the story.
- That the building screen's auto-generated flats need the unit types I seeded (I seeded them to be safe).
- The date pickers reaching March 2026 (above), and the title-page and building-page text checks now using "Dayax Holdings" and "Mar 2026".
- Unchanged from report 2 and still open: defects 2 and 3 (the manager sees all ten flats; the association owner statement asks for ids), and the manager question is not touched by this change.
