# Phase 0 questions, round 10: answers (partial)

**Date:** 2026-11-11 (the owner). These are the rulings that unblock the builders. The rest of round 10's 89 questions wait.

**Utility rates for a plot (H review F4): billing is right, the screen is wrong.**
- A plot uses water and power like anything else.
- The screen shows the company-wide rates the plot will actually be billed at.
- In the owner's words: "A screen that says 'no rates' for something that will be charged is the worse of the two."

**Frozen-price message: approved as built** ("Let the offer close or fall through first"). Dropping "withdraw the listing" was correct.
- In the owner's words: "Do not suggest an action the system refuses."

**Manager SMS scope: approved.** Company-wide messages to that manager's own tenants, the same scope the manager already has elsewhere.

**Reservation (D):**
- **R10-D2, a unit with an active lease MAY be reserved.** But the reservation's dates must not overlap the live lease; refuse it if they do.
- **One live hold per unit: a native partial unique index.**
  - In the owner's words: "A rule enforced only in code loses to a race, and this project has been bitten by exactly that twice."
- **R10-D6, conversion: the holding deposit TRANSFERS to the lease's security deposit as one recorded movement.** It is never refunded and re-taken.
- **R10-D7, forfeit:** a forfeited reservation deposit goes to the owner as a payable, the same rule as the sales deposit, never Company income. Revisit when A settles who the owner is.

**R10-D9, daily letting: not now.** Leases are whole months, and adding a daily frequency is a model change. It is a Phase 1 item. The lease-minimum setting does not give it, and is to be described that way.

**R10-C6, the map pin: a pin is NOT location evidence by itself.**
- A pin carries 14 decimals however carelessly it was dropped, so on its own it would pass as evidence and could raise false double-sale holds.
- The pin carries the zoom level or an explicit accuracy. A pin dropped above a stated zoom is not location evidence.
- The picker stays out of the title chain until that rule exists.

**R10-G1 to G3, the timezone:**
- One source only: the Company's own timezone.
- It is validated against a real timezone list (not free text), defaults to Africa/Mogadishu, and is locked once the books have their first posting.
- The server-wide setting (`BUSINESS_TZ`) is retired.
- The earlier "periods are whole UTC days" decision (RUN-DECISIONS E-6) is overridden.

**R10-H1, plots:**
- The 42 places in 18 files are one defect: fix the shared weakness.
- Add a leased plot to the demo seed. The golden master could not see the plot defects because the demo has no plots, which is why the rent-run crash reached a ledger review instead of a test.

**R10-E1, the unit cap:**
- The owner finds out which of the three actually happened on the live site (older code, a plan row of 5 units, or the sixth building) before anything else changes.
- The clearer message lands either way.

**Not decided (the owner's own to give):**
- **R10-E2:** the real plan numbers.
- **The e-mail footer:** the phone, address and contact that replace the predecessor's.

## The sidebar and the Service rename (the owner, 2026-11-11, evening)

**"Utility Charges" becomes "Service Bills", not "Service Charges".**
- "Service Charges" clashed with the owner's existing service charge on Owner Invoices. In the owner's words: "Two different sums of money cannot carry one name."
- The owner's service charge is existing and does not move.
- "Service bills" is what the tenant pages already say.
- Any screen, report, PDF or statement that shows both is reported to the owner, who words the distinction himself.

**Tonight:** the tenant menu "Utility Bills" becomes "Service Bills", and "Transfers" becomes "Bank Deposits" ("the label is simply untrue today").

**Deliberately not tonight (recorded as defects):**
- **"Stock In" and "Usage" open create forms,** which contradicts the rule that a navigation item is a place. They stay until each has a list page behind it, because removing them now would strand the function.
- **Four refusal messages still say "utility":** "Utility company not found", "Bulk Utility Bill not found", "Utility charge not found" and "Choose the Utility Provider". The PM route characterisation fixture pins their wording, so they change after the presentation, together with a deliberate change to that fixture.

**Approved as done:**
- **The 63 "utility" strings left in the API are DATA, not labels.** Account names and journal texts are recorded by the golden master; renaming them would move the baseline. Nobody is to "finish the rename" on them.
- Dropping "All Reports" and "Expenses by Category" from the sidebar; both stay reachable.
- "Payment Methods" under Cash.
- The lock using the nearest existing style: the catalogue rule working.
- Archived Leases staying its own item, because the catalogue has no archived-view pattern.

## Brief 15 (the owner, 2026-11-11, night)
- **The rulings questions R10-R1 to R10-R15:** the owner treats every answer as given. Each "Default proposed" in `docs/questions/r10/RULINGS-GRILL.md` is adopted and built tonight.
- **Profit & Loss:** stays as it is. "Owner Service Charges" and "Service profit" read differently; no wording is needed.
- **Bank Deposits:** the button "Record Transfer" becomes "Record Deposit".
- **U3:** accounts 4300 keep their names until after the presentation (see EXISTING-DEFECTS U3).

## The rulings of Friday 13 November 2026 (the owner, word for word in `docs/questions/b16/RULINGS-2026-11-13.md`)
- **The thirteen milestone questions (A10, A11, A13, A14, A15, A16, C1, C3, C5, E2, E5, F16, F18):** the default on all thirteen. Two with a word added:
  - **A10:** correct, and not an omission. An association building has no single owner, and the screen says so; it does not leave a blank where an owner would be.
  - **C5, the map pin:** yes, a new read is added. Existing responses stay unchanged.
- **R9-25, R9-26, R9-27:** the default (a) on each.
- **R9-24:** the default (a): Property Management keeps the expense category and its link; the books notify it. Estimate first; build only if under a day.
- **"In Property Management"** means the per-unit Property Management role, only in buildings that have a Property Management period: for the manager's lists, the Owner Service Charge run and the lease form. "A charge is owed because a service was agreed, never because someone owns something."
- **The company's own sale deposits in "Owed to Sellers":** left as they are until the trading profit-and-loss; recorded as a named gap; must appear on no owner statement or payable report as money owed to a third party.
- **A "New person" form:** yes; it creates a Person only, never an owner, a tenant or a user.
- **A yearly association budget levied by month:** not now; a named item.
- **March dates in the demo:** a demo company whose books start 1 January 2026.
