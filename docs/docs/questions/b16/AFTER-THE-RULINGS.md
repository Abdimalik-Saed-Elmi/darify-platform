# After the rulings of 13 November: what was found, and what needs your word

Friday 13 November 2026. The rulings are in `RULINGS-2026-11-13.md`. The reports behind each line are in `docs/briefs/b17/`.

## 1. R9-24: the number you asked for. Not built.

**9 engineer-hours, range 7 to 13.** That is over the one-day line you set, so it is not built and nothing of it was started. The two allowlist entries, the five writes and the six reads are as they were.

Why it is larger than it looked (`p21s7-report.md`):

1. Two of the four places that post a line by expense category are stock (a Supplier Bill debits its category's account). Stock may not read Property Management. So the "category" reference cannot simply be dropped: it must be resolved through a Property Management port inside the posting, for every Expense and every Supplier Bill.
2. The "renamed" event in the question does not exist. The books never rename a category; they switch it on or off. The real events are created, linked, switched on, switched off.
3. The chart of accounts ends by linking categories. Behind a port, every test that reaches the chart must register the module ports: 15 test files found by search, probably 25 to 40.

Money risk: it is the line that picks the debit account of every Expense and every Supplier Bill.

**Your choice:** build it at about a day and a half with a ledger review; or leave the two entries until Phase 1 (option c).

## 2. "In Property Management": built, reviewed, landed. Four things for you

The ledger review found one High fault in the first build (a period dated in the future left a window in which ownership-alone charges were still accepted). It was fixed, re-reviewed, and the verdict was LAND.

| # | What | My recommendation |
|---|---|---|
| a | **A consequence of the rule, now in force.** Once a building has a Property Management period, a month that began before a unit's first day in Property Management cannot be billed the Owner Service Charge. A building ticked from 1 December bills nobody for November, even flats that are already let. Buildings with no period are untouched, and nothing already issued is changed. | Keep it: it is the rule you stated. If a client must back-bill, the period is dated from the true first day. |
| b | **Editing an existing lease is not yet checked** (review N1, Medium). Staff can move a lease's end date past its unit's last day in Property Management, or clear the end date, and rent and the Service Fee would continue on a unit with no role. It takes a future-dated removal and then an edit. | Refuse it, as a new lease is refused. Shortening or ending a lease is never refused. Small; needs its own ledger review. |
| c | **Owner Invoices already raised** for flats that are not in Property Management are still chased by the overdue reminder. Cancelling them works. None exists in the demo. | Leave; cancel by hand if any exists in client data. |
| d | **The two records still disagree.** Every ownership opens a Management Mandate (ADR-023), so Hodan's and Cali's six flats carry open Mandates and no role. Nothing reads the Mandate for money now. | Decide later whether an ownership should stop opening a Mandate. It changes ADR-023. |

Also found and listed, not fixed (Low): ending a whole Property Management period while a reservation is held is allowed (the deposit can still be refunded or forfeited); changing only the date of an expense keeps its owner charge; a building ticked for a future date disappears from the manager's lists until its first day; a manager can still open one of the six flats by its address, read only.

## 3. The wider check you asked for: who else is charged because they own

`ledger-read-report.md`. Three places could charge by ownership alone. All three are now refused by the same rule and landed:

- An expense ticked "Charge to owner" on a flat that is not in Property Management.
- Supply usage ticked "Charge to Owner" on such a flat.
- A holding-deposit reservation on such a flat.

Seven places only show or count (none charges): for example the administrator's dashboard total still counts all ten flats while its occupancy counts four. Twelve places were checked and are right, among them the levy run: a levy is owed because the unit is in the association, which is the agreed service there.

## 4. The company's own $52,000: confirmed

It appears on NO owner statement, owner ledger, owner portal, payout screen, payables report or message. It is one line on the Balance Sheet, "2060 Owed to Sellers", with no person named. No payout can reach it. Recorded as GAP-1 in `docs/spec/WHAT-WAS-SOLVED.md`.

## 5. Photographs

The cause: with no file store configured, an upload was saved as a link no browser can open. On the real system (with the file store) photographs were never broken. The fix keeps a small photograph loadable where there is no store. **Unit photographs have the same fault and were not changed.** Say if you want them done the same way.

## 6. Found on the payment rail, older than this work, not fixed

1. One missing `await` on the old WaafiPay callback path: an unexpected database error there would crash the API for every company. No money is lost (the approval is stored first and retried). Fixing it changes a pinned test, so it should go in on its own. **Recommendation: fix it next.**
2. A re-post of supplier service bills can overwrite a change made while it runs, leaving a supplier balance wrong with no alarm. **Recommendation: fix it next, with a test of the race.**
3. Reversing an owner charge marks the ledger row deleted, it does not post a reversal. It belongs with the Phase 1 no-delete work.

## 7. Round 10's thirteen: what "default" built and what it did not

Built now: A10 (the sentence), C5, C1 and C3 (the pin and the country on the building form). Already built on their defaults: A11, A13, A14, A15, A16, E2, E5, F18. **Decided, not built: F16, the guided onboarding of a new company** (company, plan, businesses, integrations, an invitation where the administrator sets their own password). It is a piece of work of its own.

One small question from the pin: a new building's country starts as "Somalia" because no call gives the company's country before the building exists. Say if you want it read from the company on a new building too.
