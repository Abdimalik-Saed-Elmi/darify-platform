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
