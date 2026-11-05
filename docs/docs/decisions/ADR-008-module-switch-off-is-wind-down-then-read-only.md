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
