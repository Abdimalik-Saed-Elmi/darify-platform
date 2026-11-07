# Brief 9 — progress

Clock times are local (EAT). Each row is written when the thing it records closes.

| Time | What closed | Result |
|---|---|---|
| 10:26 | Read BRIEF-9, round 6 answers, the Brief 8 integration report | Base for the run: `spike/three-lines-integration` @ `9fad621` |
| 10:30 | A reviews A1–A4 launched (two ledger, two independent reviewers); contract written and sent for independent review before any section branches; ADR-004/045/046/048 amended for round 6 (R6-C-1, R6-E-1, R6-0b, R6-0e) | Running |
| 10:37 | **A4 review (runbook and plan edits) closed** | **15 defects** (7 Medium, 8 Low); 3 touch the live server (R-1: the temp write user is left alive on Bad paths; R-2: readWrite on every collection; R-3: the Vercel check misses a third-party project). Also found: the seed upserts a GLOBAL_ADMIN login with a repo-written password, not covered by N2.0. Fixer agent dispatched; the A4 reviewer re-checks |
| 10:44 | **A2 review (E's reconciliation) closed** | **11 defects** (5 high, 4 medium, 2 low). The identity is REJECTED: a legitimate cancel gives a false MISMATCH (E-1), and four real errors pass (cash with no journal, a levy deleted with its journal, a duplicate payment, bank and fund posted together). Sources are REJECTED: THREE_WAY follows algebraically from the other three ties (E-3). Company Book is REJECTED: moving the Company's start date reverses 5 association entries (E-4); the PM pickers still offer the association account (E-11). The statement lift is ACCEPTED (31/31). **E-7: E's mongo test fails on the integrated tip, which the Brief 8 integration report did not catch** (mongo tests were skipped in the 1,260). Routed to section AS |
| 10:46 | **A4 fixes re-checked by the original reviewer** | 14/15 FIXED on first pass, 1 new Low (N-1); R-4 and N-1 then closed by the orchestrator (wording only). Global admin login: a stranger may own the Gmail address, so a password reset could take it over (for the owner) |
