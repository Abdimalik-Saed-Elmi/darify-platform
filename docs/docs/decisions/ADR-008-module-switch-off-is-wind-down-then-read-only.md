# ADR-008 — Switching a Module off starts a Wind-down Period, then the Module is read-only

**Date:** 2026-11-05
**Status:** accepted

**Question.** What happens to a Company's data, scheduled jobs and money when one of its Modules is switched off?

**Answer.** Switching a Module off starts a **Wind-down Period** (60 days by default, set in the module catalogue).
- **During the Wind-down Period:** collections against existing documents, Owner payouts, deposit refunds and reversals are allowed. New documents, new Leases, new Mandates and every scheduled generation job (invoicing, reminders) stop immediately.
- **After it ends:** the Module is read-only. Its data stays visible.
- **Throughout:** the other Modules keep working. Cross-module views show the switched-off Module's portion as frozen at the switch-off date. Unit History stays complete. Switching the Module back on resumes from where it stopped.

This extends the existing whole-Company read-only mode (`Backend/src/middlewares/auth.ts:126`) to each Module, and enforcement moves into the service layer so it also covers jobs.

**Considered options.**
- An immediate freeze was rejected, because it strands trust money (deposits, Owner balances) with no lawful way to pay it out.
- Hiding the Module was rejected, because Owners would lose sight of their own money.

**Amendment (Brief 11, 2026-11-07; round 7 R7-SW-2). "Shown locked, not hidden" is about the module, not its data.**

The rule that a switched-off module is "shown locked, not hidden" is a commercial affordance: a Company can see that the module exists and is locked, so it knows there is something to buy.

It does **not** extend to the module's data. Another business line's money (an association's bank account, its statements, its journal rows, a sales deposit) is **not reachable at all** by a Company without that module's entitlement. The Brief 9 switch built it this way: data is hidden at Current Use none and readable in `read_only`.

Once that distinction is written down there is no conflict, only a distinction that had not been recorded before.

**Amendment (Brief 13, 2026-11-10; the owner's ruling). In the web app, a switched-off module is hidden, not shown locked. This departs from the letter of the amendment above, on purpose.**

The rule above says a switched-off module is "shown locked", and that its data is not reachable at all. The second half stands unchanged. The first half does not describe the screens, and this records why:

- **There has never been a locked-module pattern in the web app.** No screen, menu entry or component renders a module as locked. Brief 13 searched `sukaan-web` for one before building and found none.
- **What the web app does today is hide.** The admin menu gains the in-house utility section only when the company setting is on (`app/sidebar/_components/SidebarRoutes.tsx`, `withInHouseUtilityRoutes(adminRoutes)`). When the setting is off the section is absent.
- **Brief 13's law forbids inventing a pattern.** So the Association and Real Estate menu sections follow that precedent:
  - **Current Use none:** absent.
  - **read_only:** present, with every write action removed.
  - **On:** present in full.

**"Shown locked" waits for a design.** It returns only when the owner approves a locked-module design. Until then the API and the screens agree on one thing: a Company without a module's entitlement cannot reach that module's data, by menu or by URL.
