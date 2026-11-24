# Track D: the Association Management gap walk

16 November 2026. A list, not a fix: no source file was changed, no server was started, the demo was not run.
Everything below was read in the code unless it says "suspected, not verified".

- API: `/c/dev/sukaan-wt/b15-int` (branch `spike/b19-int`, tip `91b1d9f`), `src/areas/assoc/`, `src/controller/admin/assoc*`, `src/routes/admin/assoc*`.
- Web: `/c/dev/sukaan-wt/b13-land-web` (tip `10114de`), `app/dashboard/admin/associations/`.
- Specification: `docs/spec/SUKAAN-SPECIFICATION.md`, sections 1.2, 3.1 to 3.9, 5.3 to 5.5, 7.2.
- "Off means gone" is taken as the rule. No missing padlock is reported. The one place where it is not yet true is V4.

**Count: 41 gaps. 6 blocking, 22 visible, 13 quiet. Fix first: B3 (the reminder button), three hours, the cheapest blocking one; the API is already there.**

Hours are for one engineer, with tests, without review time.

---

## The walk in short: what each step does today

| Step | Screen | API | Specification |
|---|---|---|---|
| 1. An association exists | Two doors. "New Association" (`associations/new`): name, apportionment, start day, units ticked from every building, quotas typed in percent. The building's Businesses step: the same plus founding date, bylaws date, voting rule, quorum, shared parts and committee. The bank account is given afterwards, in the Edit dialog only. | `POST /associations`, `POST /associations/buildings/:id/attachment` (+ `/committee`, `/shared-parts`, `/end`), `PATCH /associations/:id`, `POST /associations/:id/membership`. The bank account is taken into the association's Book when given, and must never have moved money. | 1.2.1, 1.2.2, 2.7, 3.1.2. Committee and founding facts are not in the specification at all (governance is "not built", 1.2.8). |
| 2. The budget | Budgets list, "Add Budget" dialog (month, months, one total, memo), "Cancel budget" with a reason, "Run levies" link. No edit, no approval. | `POST/GET /assoc/associations/:id/budgets`, `POST .../budgets/:id/cancel` (refused once a run exists). | 1.2.3 "created once and never edited"; 3.7.6 cancellation. No approval anywhere in the specification. |
| 3. A levy run | Pick a month; the roster shows who will be levied; unowned units are flagged; "Exclude units" with a reason; "Run levies" with one confirmation; afterwards each levy with its notice (PDF, print). | `POST /assoc/associations/:id/levy-runs` (idempotent, resumes), `GET .../levies`, `POST/GET .../levy-exclusions`, `GET .../levies/:id/notice`. A unit with no owner refuses the run unless excluded. | 1.2.3, 3.4.1 to 3.4.6, 3.7.5. |
| 4. A levy payment | Payments list; Record Payment (owner, amount, method, date, notes); payment page with allocations, receipt (PDF, print), Cancel with reason, Correct (cancel plus replacement). | `POST/GET /associations/:id/levy-payments`, `POST .../:id/correct`, `GET .../:id/receipt`. Oldest due first; overpayment refused; cancel reverses cash and journal and marks the levies reopened. | 1.2.4, 3.7.3, 3.7.4, 3.9.2. |
| 5. Arrears | Arrears screen: four tiles, the aging bar, per-owner buckets, search, "as of" date, link to the owner statement report. No reminder button. | `GET /associations/:id/arrears?asOf=`, `POST .../arrears/send-reminders` (SMS to every overdue owner), `GET .../owners/:personId/statement`. | 1.2.5, 1.2.6. |
| 6. Reconciliation | Period, "Run reconciliation", the four terms against the previous run, every check passed or failed with its sentence, earlier runs, a banner counting unresolved mismatches. | `POST/GET /associations/:id/reconciliations`, `GET .../unresolved`, `POST .../:id/resolve`. Twelve checks; a row per run. | 1.2.7, 3.8.2 to 3.8.6. |
| 7. Reports and the committee | Association Statement (budgeted, levied, shortfall, received per run), the owner statement report with PDF, the levy register. A committee member has no login and sees nothing. | `GET /associations/:id/statement`. Every association route is admin-only. | 3.4.6, 5.3.5, 5.5 (Role Assignments, decided, not built). |

---

## Blocking: a client cannot do the job

**B1. Money that is not a levy cannot be recorded.** 32 to 40 h.
Where: `src/services/financial/cash-and-bank-posting.service.ts` (an account in an association's Book refuses every reference but a levy payment and its cancellation); `src/areas/assoc/reconciliation.service.ts` (`FOREIGN_CASH`).
Missing: the association cannot pay its guard, its electricity or its lift repair, and cannot record bank interest, a refund or a transfer in. There is no document, no posting and no screen. The specification says this itself (1.2.9, 7.2.4: "An Association cannot go live holding levy money only") and marks it a release gate. It is listed first because every later figure (fund, bank, reconciliation, the committee's statement) is half a picture until it exists.

**B2. An association that already exists cannot be brought in.** 16 to 24 h (shares its document with B1).
Where: `src/services/books/association-accounts.ts` `ensureAssociationBank` (the account must have no journal line, a balance of exactly 0 and no movement but the empty opening line); `reconciliation.service.ts` ("an Opening Balance of one cent is still foreign").
Missing: no opening bank balance, no opening fund, no opening arrears per owner. A building whose association has run for years, with money in the bank and owners behind, has no way in. The specification is silent on it.

**B3. Reminders cannot be sent.** 3 h. **Fix first.**
Where: API `POST /associations/:id/arrears/send-reminders` exists and works (`src/areas/assoc/levy-arrears.service.ts`). Web `app/dashboard/admin/associations/[id]/_components/LevyArrearsPanel.tsx` has no button, and no file in the web app calls the route.
Missing: the button, a confirmation saying how many owners, and the per-owner result the API already returns (sent, no phone, failed). The specification marks reminders built (1.2.5).

**B4. Units and quotas cannot be changed after the association is created.** 8 to 10 h.
Where: API `POST /associations/:id/membership` (`association.service.ts` `changeMembership`) exists. No web file calls it. The association page shows the roster and the quota schedules read-only.
Missing: a quota typed wrong at creation stays wrong for every levy run; a unit added to the building cannot join; a unit cannot leave except by ending the whole building attachment. Needs one screen: the day, the units in and out, the complete new schedule summing to 100%.

**B5. An owner who has sold cannot be found to pay what they still owe.** 3 h.
Where: `[id]/_components/RecordLevyPaymentForm.tsx` and `reports/association-owner-statement/page.tsx` both build the owner list from `GET /associations/:id` as of today, which is current owners only (`levy-api.ts` `useOwnerOptions`).
Missing: a former owner with unpaid levies appears on the Arrears screen but is not in the Record Payment list, so the payment cannot be recorded. The API accepts any Person of the Company. The statement opens for them only through the Arrears row link, with an empty owner box. Fix: add the owners named on open levies (the arrears read already has them) to both lists.

**B6. An interrupted levy run cannot be finished from the screen.** 2 h. Rare, but total when it happens.
Where: `levy-runs/_components/RunLevies.tsx`: `issued = levyList.length > 0`, `canRun = !!budget && !issued`.
Missing: a run that stopped after its first levy leaves the button disabled with "This period's levies were already issued". The API would resume on the same call (`RESUMED`). The screen never learns the run's status because there is no read of a run (see V8).

---

## Visible: they can, but it looks wrong or confuses

**V1. Two doors to create an association, and one is a dead end.** 3 h.
Where: `associations/new` (`AssociationForm.tsx`) creates an association with units from any building and no building attachment. The committee, founding date, bylaws, voting rule, quorum and shared parts all hang off the attachment (`building-attachment.service.ts`), and the building step always sends a new association named after the building (`buildings/_components/businesses-state.ts`, `association: { name }`), never an existing one.
Missing: an association made through "New Association" can never be given a committee. Attaching its building afterwards would try to put the same units in a second association; that refusal is suspected, not verified. The API can attach an existing association (`associationId`); the web never sends it. Either remove the door or make it the building's.

**V2. The association's bank account is not asked for, not shown and not missed.** 2 h.
Where: neither creation form sends `moneyAccountId`. `AssociationDetailView.tsx` never names the account. Only `EditAssociationDialog.tsx` shows it.
Missing: an association can be created, budgeted and levied with no bank account; the first sign is the refusal of the first payment ("This association has no Cash & Bank Account to receive levies"). The page should name the account and warn when there is none.

**V3. "Owner Statements" in the sidebar opens the Association Statement.** 2 h.
Where: `app/sidebar/_components/SidebarRoutes.tsx` item 8121 points at `associations/statements`, which renders `AssociationStatementView`. The owner statement is `reports/association-owner-statement`, linked only from an Arrears row and from an "Owner statement" button that carries no association. It is not on the reports index.
Missing: a label that says what opens, and a direct way to an owner's statement (the owners list has no statement link either).

**V4. The owner statement page is outside the module guard.** 0.5 h.
Where: `app/dashboard/admin/reports/association-owner-statement/page.tsx`. `ModuleGuard` is in `associations/layout.tsx` only; `reports/` has no layout.
Missing: with the module off, a typed URL shows the page's frame and two empty pickers instead of going back to the dashboard. The API still refuses the data. This is the one place "off means gone" is not yet true.

**V5. The levy register has no way in.** 0.5 h.
Where: `associations/[id]/levies` (`LevyRegister.tsx`) exists; `levyHref.levies` is defined in `levy-api.ts` and used nowhere.
Missing: a link. It is the only screen that lists every levy with its reopened mark.

**V6. The association's own page does not lead to its own work.** 1 h.
Where: `AssociationDetailView.tsx` links to Owners and Edit only.
Missing: links to its budgets, levy run, payments, arrears, statement and reconciliation. Today the user leaves for the sidebar and picks the same association again on each screen.

**V7. A levy run is committed blind.** 6 h.
Where: `RunLevies.tsx` (its own header: "There is no preview endpoint"); `levy-run.service.ts` has no dry run.
Missing: the amounts each owner will be charged, before the button. The confirmation says the server will work them out afterwards. With Q1, this is a one-way door walked through with eyes closed.

**V8. A run has no record anyone can read back.** 4 h.
Where: there is no `GET` for levy runs (`src/routes/admin/assoc/Levy.Routes.ts`). The run (status, due date, exclusions applied, who carried the odd cent) comes back only in the answer to the `POST` and lives in "Last result" until the page reloads.
Missing: the specification says the shortfall "is shown on the run's record" (3.4.6). The screen rebuilds part of it from the levies and the statement; the status and the due date it cannot rebuild. Also what B6 needs.

**V9. Levy notices are one click each, and none is sent.** 4 h for print-all; sending is more.
Where: `LevyNoticeDialog.tsx`, one levy at a time.
Missing: forty units means forty dialogs. No bulk print, no SMS or email of the notice. The specification asks only that a notice exist per levy (1.2.5), so this is a gap in use, not against the text.

**V10. Recording a payment shows nothing of what is owed, and staff cannot name the levies.** 4 h.
Where: `RecordLevyPaymentForm.tsx` sends owner, amount, method, date, notes.
Missing: the owner's open levies and the total, so the amount is not a guess that the API then refuses as an overpayment; and the choice of levies, which the specification gives staff (1.2.4) and the API accepts (`levyIds`).

**V11. A cancelled payment does not say who cancelled it or show its reversal.** 2 h.
Where: `LevyPaymentDetailView.tsx` shows the date and the reason. The API returns `cancelledById`; the web type (`levy-types.ts` `LevyPaymentRow`) drops it. Nothing names the reversing journal entry or the cash movement out.
Missing: the name, and a line saying the money left the account on that date. The receipt does say CANCELLED with the date and reason.

**V12. The Arrears "as of" date shows figures that never existed.** 3 h (or 0.5 h to remove the date).
Where: `levy-arrears.service.ts` `levyArrears`: balances are today's (`ownerLevyBalances` has no date); only the aging uses `asOf`.
Missing: a past date still counts levies issued after it and payments made after it, merely aged differently. The as-of readers already exist for the statement (`owner-balances.ts`).

**V13. The reconciliation's "From" date changes nothing.** 1 h.
Where: `reconciliation.service.ts`: every side is read as at `periodEnd`; `periodStart` is only stored and printed. The screen asks for both and labels the second "To (month end)" while filling it with today.
Missing: one date, honestly labelled "as at".

**V14. A mismatch cannot be resolved from the screen, so the red banner never clears.** 3 h.
Where: API `POST /associations/:id/reconciliations/:id/resolve` exists (`resolveMismatch`: reason, correcting document, a later matched run). No web file calls it. `LevyReconciliationPanel.tsx` counts unresolved mismatches in a banner.
Missing: the action. After a corrected, matched run the old mismatch still counts as unresolved for ever.

**V15. What the mismatch screen shows, and what it cannot.** 4 h for the first item.
It shows: the four terms beside the previous run's, the difference, and each of the twelve checks with its own sentence and figures.
It cannot show:
- which movement is foreign: `FOREIGN_CASH` is a count (`foreignCashCount`), with no date, amount or reference;
- which levy or payment caused a failed tie: no check links to a document;
- the position as it was: `CASH` and `FOREIGN_CASH` are read "now", so a run for March can fail because of something in June;
- a payment keyed twice or as 20,000 for 2,000: document, cash and journal come from the same input and agree (stated in `reconciliation-rules.ts`). Only a bank statement would catch it, and there is no import (specification 3.8.6);
- anything about non-levy money except that it is foreign (B1).

**V16. A budget is never approved.** 4 h for a record of who approved and under which decision; the owner's call.
Where: `AssocBudget` holds a period, one total, a memo and who created it.
Missing: no approval step, no approver, no reference to the committee's decision, no budget lines (guard, electricity, reserve). Neither the specification nor the code has it. "Changed" means cancelled and re-made, and only before the run.

**V17. A committee member can see nothing.** 16 h or more; waits on Role Assignments.
Where: every association route is on the admin router. `AssocCommitteeMember` is a name, an office and a term.
Missing: no login, no read-only view, no treasurer role. The specification says as much (5.3.5, 5.5 decided). The committee is a list on a page; the Association Statement "the committee reads" reaches them only if staff show it.

**V18. Four of the reports cannot be printed or exported.** 6 h.
Where: PDF and print exist for the levy notice, the receipt and the owner statement only.
Missing: the Association Statement, the arrears list, the reconciliation and the levy register have no PDF, print layout or export. These are the ones a committee meeting asks for.

**V19. The Association Statement leaves out the fund, the bank and the arrears.** 4 h.
Where: `association-statement.service.ts`: budgeted, levied, shortfall, not yet issued, payments received in the period.
Missing: what the association holds and is owed at the period end. The reconciliation has those figures, on another screen, in another vocabulary.

**V20. The Arrears screen offers no step from "owes" to "pay".** 1 h.
Where: `LevyArrearsPanel.tsx`: each row links to the statement only.
Missing: "Record payment" for that owner, pre-filled. Small, and it is the next thing the user does.

**V21. The budget list does not say which budgets have been levied.** 1 h.
Where: `budgets/_components/BudgetColumns.tsx`: Status is Active or Cancelled; "Cancel budget" is offered on every active budget and refused by the API once a run exists.
Missing: a "Levied" state, with the cancel action withheld. Needs V8's read.

**V22. Committee and founding facts are edited on the building, shown on the association.** 1 h.
Where: editors in `buildings/_components/OpenAttachmentEditors.tsx`; read-only tables in `AssociationDetailView.tsx`.
Missing: a link from the committee table to where it is changed. The building block links to the building page, not to its editor.

---

## Quiet: nobody notices until the numbers are compared

**Q1. A levy run cannot be taken back.** 12 h. (Money path with no return; one line for the other track.)
`levy-run.service.ts`: no cancel, no void of a levy, no credit note; the budget's cancellation is refused once a run exists; a supplementary levy is Phase 2 (7.5.2). A budget of 50,000 keyed as 500,000 is permanent.

**Q2. An exclusion cannot be withdrawn, and its shortfall is never recovered.** 2 h for the withdrawal before the run.
`recordLevyExclusion`: "Never edited or deleted", no route to remove one. After the run the excluded amount is levied on nobody for good; an owner found later cannot be billed for that period. (Money path with no return.)

**Q3. The levy due day is Property Management's rent due day.** 2 h.
`levy-run.service.ts` lines 725 to 726: `companySettings.invoiceDueDay`. It is not a setting of the Association, against the principle of 3.5.2 (each charge configured where it belongs). Changing the rent due day silently moves every association's next levy due date and therefore its aging.

**Q4. The specification says a levy payment dated before the Books Start Date moves cash and skips the journal; the code refuses it.** 0.5 h, in the specification.
`levy-payments.service.ts` calls `assertBooksOpenFor`. The code is better. 3.7.5a is wrong as written.

**Q5. The specification speaks of a "levy reminder job"; there is none.** 0.5 h in the specification; 2 h for the guard below.
5.3.4 against 1.2.5 (manual only). The code is manual only. Related: the send has no memory, so a second press sends every overdue owner a second SMS, and there is no choosing which owners.

**Q6. A zero budget cannot be created on the screen.** 0.5 h.
`BudgetList.tsx` disables Save when the total is 0. The specification (3.4.4) and the API allow it.

**Q7. "Give a reason" means four different lengths.** 0.5 h.
Payment cancellation: 1 character in the API, 3 in the Correct dialog. Budget cancellation, exclusion and mismatch resolution: 10.

**Q8. The API lets the bank account be swapped or cleared after money has landed in it.** 1 h.
`association.service.ts` `amendAssociationDetails` writes whatever `moneyAccountId` is sent, null included, and checks only the new account. The screen prevents it (the field is read-only once set). What the reconciliation makes of the old account afterwards is suspected, not verified.

**Q9. A payment dated in the future is accepted.** 0.5 h.
`recordLevyPayment` checks only the Books Start Date. The form sets no latest date.

**Q10. "Owner credit" and "Credit held" are figures that can only ever be zero.** A decision, not hours.
A manual overpayment is refused and there is no gateway (3.2.4, 3.7.12), so nothing can create owner credit. The Arrears tile, the statement field and the reconciliation term are shown all the same. The same rule means an owner cannot pay a quarter in advance.

**Q11. Any Person of the Company can sit on a committee.** 1 h, or a line in the specification.
`building-attachment.service.ts` checks the Person exists and is not the Company itself; not that they own a Unit in the association. Possibly right (a spouse, a lawyer), but nowhere decided.

**Q12. Voting rule and quorum are stored and used by nothing.** No hours until governance is built (1.2.8).
They are asked for at creation as if they did something.

**Q13. The payments list loads every payment of the association, with every allocation, every time.** 3 h.
`listLevyPayments` has no paging; the payment page finds its one payment by loading them all. Unnoticed at forty units, slow after three years.

---

## Hours, summed

| Rank | Count | Hours |
|---|---|---|
| Blocking | 6 | 64 to 82 (B1 and B2 are 48 to 64 of it; the other four are 16 to 18) |
| Visible | 22 | about 73, of which V17 is 16 |
| Quiet | 13 | about 25 |

The cheap and visible, in the order I would take them: B3 (3 h), B5 (3 h), B6 (2 h), V4 (0.5 h), V5 (0.5 h), V6 (1 h), V3 (2 h), V2 (2 h), V13 (1 h), V14 (3 h), V20 (1 h). About nineteen hours, and the module stops having screens that lead nowhere.

Not done on this walk: nothing was run. Every finding is from reading; the two marked "suspected, not verified" (in V1 and Q8) are the ones where the reading stopped short of the outcome.

---

Walked by Claude (a Claude Code agent), on the model Fable 5.2 (`claude-fable-5-2`).
