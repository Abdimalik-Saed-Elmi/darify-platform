# Brief 19 STARTDATE: independent ledger review

Friday 13 November 2026. Reviewer: an independent ledger reviewer, read only. I did not see this work being made. I changed no code and ran no git command in the main repo.

Code: worktree `C:\dev\sukaan-wt\b16-sa`, branch `spike/b19-startdate`, one commit `de098e9` on `6c32d15`. The orchestrator compiled it (tsc clean) and ran the pm, core, routes and architecture tests: 578 passed, 0 failed. I started no servers or databases, and I did not open `copyData.js`.

I read CONTEXT.md and ADR-007, 008, 009, 010, 012, 023, 025, 032, 044, 045 and 046 in full, and searched the rest of `docs/decisions/` for the attachment, start date, back-dating and scope topics. I formed my view from the diff and the code around it before reading `startdate-report.md` and `startdate-contract.md`. Paths below are relative to the worktree's `src/` unless they start with `scripts/`.

## Verdict

**LAND AFTER FIXES: F1 (High), F2 (Medium) and F3 (Medium).**

- F1 is the only one that lets the build break the ruling itself.
- F3 may instead be accepted as a known risk, but only if the owner signs that off explicitly.

Overall the work is careful:
- The boundary arithmetic is right.
- Each kind of document is judged on the same day the scope rule judges it on.
- Nothing is deleted.
- The original Unit Events are left untouched.
- The tests exercise the charge run actually billing a month that the change opened.

Re-dating the period row and the role rows in place goes against the standing rule "nothing is edited". It is acceptable here for two reasons: the owner ordered the correction in so many words, and these rows are role rows, not money documents. That acceptance depends on the record being durable and written in the same transaction, which is F2.

## Findings

### F1 (High). A LATER move leaves a role that was ticked with the building, and ended before the new start, unchecked. Invoices raised on its days stand and are never named.

`areas/pm/building-attachment.service.ts:452`: `return began >= from && began < to && endOf(r.effectiveTo) > to`. The days a move closes (`closing`, :649) are built only from the roles that move, and `documentsOnClosedDays` reads only those Units.

**Scenario.**
1. Dayax is ticked on 1 November with flats 7 and 8.
2. Flat 8 is taken out on 6 November.
3. The November charge run bills flat 8's owner (the line is dated 1 November, inside flat 8's role).
4. The administrator then corrects the start to 10 November, reason "typed 01 for 10".
5. Flat 7 moves. Flat 8's role `[1 Nov, 6 Nov)` is left as it was. Its November Owner Invoice line is never read, and the move is allowed.

**The result.**
- The record now says the service began on 10 November.
- Flat 8 was billed for November under a role created by the same mistyped tick.
- That is exactly the invoice the ruling says must refuse the move and be named.
- The flat 8 role also contradicts `pm-unit-scope.ts`'s own statement of the rule (step 3: "before a period's first day no role is in force yet").
- `readPmBuildingPeriods` drops flat 8 from the period's unit list, because its role no longer overlaps `[10 Nov, ∞)`. Yet a future charge run for any month whose first day falls in that role still bills it.

The test at `building-start-change.b19.test.ts:410` asserts this behaviour, with the comment "Flat 8 was billed for its days ... those days are not closed by the move".

**Smallest fix.**
- For LATER, also put into `closing` every role that holds days, began on or after the old start and ended on or before the new start, with the span `{ from: r.effectiveFrom, to: r.effectiveTo }`.
- Then any document on its days is named and refuses the move, as the ruling requires.
- What to do with such a role when nothing stands on it is the owner's call:
  - leave it as it is (today's behaviour);
  - refuse, naming the Unit;
  - or collapse it to a zero-length row with a CORRECTION. This would need `correctRentalUnitStart`'s `from >= end` guard relaxed for that case.
- Add a test where flat 8 holds an Owner Invoice line and the move is refused, naming it.

### F2 (Medium). The correction of the period row has no durable record written in the transaction, and neither row is marked.

- `areas/pm/building-attachment.controller.ts:168-171`: the audit row is written after `$transaction` commits, through the global client.
- `AuditLog` is soft-deletable (`isDeleted`). ADR-012 rejects the audit log as the permanent record for exactly that reason.
- `createAuditLog` rethrows. If it fails, the handler answers 500 "could not change" although the change was committed. A retry then gets `START_DATE_UNCHANGED`.
- The ruling: "mark the row as a correction, so a reader can tell a back-dating from an original entry." Neither the `PmBuildingAttachment` row nor any `RentalUnit` row carries a mark. Contract line 11 confirms that the period read "does not say that a start was corrected".

**When the period's own old start survives only in the audit row:**
- **When no role moves.** The tick needs at least one unit (`pmBuildingAttachSchema`), but every named unit may be "already in" through a handover role, or all ticked units may have left before a LATER start.
- **When only roles added later move** (LATER). Their CORRECTION events record each role's own from-date, not the period's.

**Smallest fix.**
- Write one append-only record of the period correction inside the transaction: who, from, to, reason, at. Either option works:
  - a small `pm_building_attachment_corrections` collection;
  - or a `startCorrections` array pushed by the same `update`. The single-writer test's pattern would then admit `{ effectiveFrom: to, startCorrections: ... }`.
- Move the audit write inside the transaction (`tx.auditLog.create`), or at least stop answering 500 after a commit.
- The per-unit CORRECTION Unit Events are good as they are. They are the row-level mark for the role rows.

### F3 (Medium). The race the builder names is real: an Owner Invoice, an owner-charged expense or a supply usage raised at the same moment as a LATER move can be stranded despite the check.

The LATER transaction writes the period row, the role rows and the Units' letting guards. The other side's writes do not touch any of those:
- The charge run judges scope outside any transaction: `owner-invoice.service.ts:296/312`, `unitIdsOutsidePm(prisma, …)`.
- The expense and usage owner-charge writers re-check scope inside their transactions (`owner-charge.service.ts:167`, `stock/supply-usage.service.ts:182`), but they write only ledger, expense and usage rows.

MongoDB snapshot isolation detects write-write conflicts, not read-write ones. So this is a textbook write skew:
1. The charge run reads flat 7's role as in force on 1 December.
2. The move reads no Owner Invoice line, re-dates the role to 10 December and commits.
3. The run commits a December line for flat 7.

Both transactions succeed, and the December invoice now stands on a day that is outside Property Management. The window is short and the move is admin-only, but it fails silently.

Leases and reservations are not affected: both claim the letting guard (`lease.service.ts:338/875/904`, `reservation.service.ts:250`).

**Smallest fix.** Either option closes or covers it:
- **Detect.** After the commit, the handler runs `documentsOnClosedDays` again over the closed spans. If anything appears, it raises an alarm (an ADR-045 control-3 style check) and reports it in the response.
- **Prevent.** Have the charge-run invoice transaction and the two owner-charge writers call `claimUnitLetting` for each Unit they charge, with the scope re-check inside the transaction.

### F4 (Low). EARLIER moves a role that began on the old start by another road.

`:451` matches by date only. A sale-handover role whose transfer date happens to equal the tick date (both on the 1st of a month) moves earlier with the building. The charge run then bills the seller (the owner on the period's first day) for months before a handover into Property Management that they were never part of.

The report says this is deliberate ("a role that came in by another road on the very day of the tick moves with it"). In the owner's words, a charge is owed only because a service was agreed.

**Fix:** move only roles whose `ROLE_ATTACHED` event's `context.buildingAttachmentId` is this period's id, or name such roles in the response.

### F5 (Low). EARLIER does open days, but an opened month cannot be billed where the Owner already has an invoice for it.

`owner-invoice.service.ts:447` (`ALREADY_INVOICED`, a unique `(ownerId, periodKey)`): the newly covered Unit joins that Owner's invoice only by cancelling it and issuing it again.

This is not an invalidation. Historical runs are correctly not recomputed. But the response does not tell the administrator.

I checked "invalidates nothing" against everything else and it holds:
- No scheduled job reads the scope (`jobs/registry.ts`: the auto-invoice, reminder and overdue jobs do not), so nothing back-bills by itself.
- Occupancy, vacancy, the dashboard and the manager's reach are all judged on today. They widen only if the old start lay in the future.
- An Owner Service Charge posts on its issue date, so a start before the Books Start Date does not post into the Opening Balances.

**Fix:** list the opened months already invoiced in the success response.

### F6 (Low). EARLIER has no lower bound.

A typo such as "2016" for "2026" opens ten years of billable months, limited only by Ownership. That is legal under the ruling, but an EARLIER move that would cross the Books Start Date or the Building's `createdAt` should at least be warned about.

### F7 (Low). The step 7 backfill checker now counts role corrections.

- `recordUnitRoleCorrection` puts `type: "CORRECTION"` into `summary.facts` (`core/unit-history.service.ts:319`). Role events had no `facts.type` before.
- `scripts/phase0-step7-unit-history-up.ts` folds all events of a Unit unfiltered, so `neededTypes` now counts these.
- Run after any start correction, it reports "the backfill wrote a CORRECTION" (:94), and, where no lease correction exists, "CORRECTION written but not needed" (:96).

It is a one-time script, and lease corrections already trip :94. `readUnitHistory` and `recordSourceStates` filter by `sourceKind` and are unaffected. The `rolesFromEvents` change alters no existing answer: Ownership and Lease CORRECTIONs carry no `facts.effectiveFrom` and are not role kinds. Event order is by `createdAt`, so a correction dated "now" always folds after its attach.

**Fix:** filter `checkUnitHistory`'s events to `OWNERSHIP` and `LEASE`.

### F8 (Low). The race of a unit added at the same moment.

`changePmBuildingUnits` reads the period row but does not write it. A unit added at day D, with D between the old start and a concurrent LATER new start, keeps a role that begins before the period.

No money is stranded at that moment, but it is the F1 inconsistency again.

**Fix:** have `changePmBuildingUnits` write the period row (a version bump) so that it conflicts.

### F9 (Low). The refusal wording.

- "Cancel or reverse it first" is offered for documents that can do neither: a terminated lease that ran, or a paid invoice whose payment is not reversible here.
- When the first standing document begins on the old start, "choose a start date on or before {old start}" names the unchanged date, which is itself refused. The sentence should then say that no later start is possible.

### F10 (Low). Who authorised it, and the role row's single writer.

- ADR-044: `authorisedByPersonId` is not set, although the acting User's Person is normally known.
- No test pins `correctRentalUnitStart` as the only writer of `RentalUnit.effectiveFrom`. The building-row single-writer test does not cover the role table.

## Answers to the hunt

1. **LATER coverage.**
   - Every kind of document that the scope rule gates is checked: Owner Invoice lines, rent Invoices (including deposit and utility-only), Leases, Reservations, owner-charged Expenses and Supply usages, other Owner Charges, Rent Schedules.
   - The kinds it does not check either follow from a checked document, or are not gated by the scope rule:
     - Payments, Service Fee and OTHER_FEE rows, damage deductions and deposits follow from invoices and leases.
     - Owner payouts and owner statements are not tied to a Unit and a day.
     - `UtilityBill` belongs to the Utility Provider portal, not to Property Management.
     - Maintenance requests carry no charge.
   - Each kind is judged on the same day as the scope rule:
     - the Owner Invoice line on its `periodStart`, which equals the run's `period.start`;
     - Leases and Rent Schedules by `utcDayOf` spans;
     - Reservations from `holdFrom` to `holdUntil`;
     - Expenses on `expenseDate ?? createdAt` and usages on `usedAt`, as the Company's business day.
   - The boundaries are half-open and correct: the old start counts as closed, the day before the new start counts, and the new start itself does not.
   - Open-ended and terminated leases are handled conservatively.
   - The gap is F1. The race is F3.
2. **EARLIER: "invalidates nothing" holds** (F5, F6). Nothing back-bills automatically, and no past report or issued statement changes.
3. **Which roles move.** See F1, F4 and F8. Before this change, roles could already begin before their Building's period, through handover roles that predate the tick. F1 adds the new case of a role ticked with the building that now begins before it.
4. **The core change.** No existing answer changes (F7).
5. **The record.** Who, from, to, reason and the CORRECTION mark are all present per unit, durably. The period row's own record is not durable (F2).
6. **Races.** Both are real. The second can strand an invoice (F3).
7. **The relaxed single-writer test and the fixture entry.**
   - The single-writer test is honest and minimal: it allows exactly one start edit, whose data is exactly `{ effectiveFrom: to }`.
   - The fixture entry was hand-written, but the characterisation test compares it with the real answer, and it passed. It is append-only and follows the Brief 15 and 16 precedent.
8. **The tests.** They would fail without the code (new imports; the `rolesFromEvents` case). They include the November charge run billing the opened month through the real run and the posting. Missing:
   - a test for F1, whose current test asserts the opposite;
   - a MongoDB-backed test of the claimed write conflicts.
