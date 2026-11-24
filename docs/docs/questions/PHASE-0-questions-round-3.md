# Phase 0 questions, round 3 (small, raised by the round-2 work)

**Date:** 2026-11-06. Each question has a default, and an unanswered one keeps its default. None of them blocks anything currently runnable.

| # | Question | Default | Blocks | Source |
|---|---|---|---|---|
| R3-1 | **Books writes module records in 10 places** (5 allowlist entries): ExpenseCategory create and update, PayrollLine marked paid, SalaryAdvance repaid or cancelled, FinancialPayment voided or refunded. ADR-041 (h) tolerated *read-only* reads. Do these writes stay on the allowlist under (h) for Phase 0? | Yes, tolerated and tagged. P2-1 inverts them first: each module performs its own state change and books only posts | Merging step 2 | ARCHITECTURE-TEST revision 2 |
| R3-2 | `JournalLine.ownerId` holds a User id, so (g)'s "dimensions pointing at core stay typed" can't be enforced on it. Should it be renamed `ownerUserId`, or repointed at Person in step 5? | Repoint it at Person in step 5, when Owner identity moves (ADR-026). Until then it is unchecked and recorded | Step 5 | same |
| R3-3 | `Company.currentPlan` and `Company.currentMembership` (platform → billing) are tagged (b), but no Phase 0 step removes them. Should step 12 drop them, or move them to Phase 1? | Phase 1, with subscriptions. Step 12 adds Entitlements beside them | Step 12 scope | same |
| R3-4 | **Which database is production?** `upgrade-xamar-demo.ts` refuses the database `skyproperty` as "the production database". The earlier M2/M3 survey found a `skyproperty` database with 1 Company and 2 Invoices, and called it development | — (a fact: the cluster host and database name, no credentials) | All surveys in the cutover plan | UNIQUE-INDEX check |
| R3-5 | The M3 fix's number space. Random 4-digit invoice numbers fill 0000–9999, so a counter can't simply start above the maximum | A wider format for new numbers only (for example `INV-YY-NNNNNN`). Issued numbers are never changed | The Tier 2 build | BASELINE-CUTOVER D3 |
| R3-6 | Step one: five stages, or a single move with staging kept as the fallback? | Five stages | The cutover | BASELINE-CUTOVER D5 |
| R3-7 | The S2 base. No frontend deploy has ever succeeded through GitHub. The branch is cut on `04602d2` (fr-skyproperty main); is that what is live? | Answered by Q1 S6 | The S2 deploy | TIER-1-fixes |
| R3-8 | C4 is LATENT. No UI path omits `isActive`, but any direct API call that omits it disables the Company. It stays off Tier 2 by your rule. Should its one-line fix ride with Tier 2 anyway? | Yes, it is cheap, and it ships with Tier 2 | — | C4 finding |
