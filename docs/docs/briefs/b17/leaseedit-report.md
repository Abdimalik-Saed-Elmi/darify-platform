# Brief 18, builder LEASEEDIT: editing a lease may not put it outside its unit's role

Friday 13 November 2026. API worktree `C:\dev\sukaan-wt\b16-sa`, branch `spike/b18-leaseedit`, cut from the landed tip ef04a06. One commit, **b79ea20**, authored `abdimalik`, no co-author or AI line. Not pushed. Paths are relative to the API's `src/`.

**Nothing was run.** The worktree has no `node_modules`: no `tsc`, no test, no architecture test, no golden master. Everything is from reading. Every test was traced by hand through the fake; none has been executed. The orchestrator does the first compile.

Read first: CONTEXT.md, ADR-001 to ADR-049, `b17/pmscope-report.md`, `b17/pmscope-ledger-recheck.md` (N1 is this task). `RUN-DECISIONS.md` and `ALL-QUESTIONS-CLOSED.md` were searched (renewal, extension, F-13, I-4), not read end to end. `b17/pmscope-ledger-review.md` was not read; the re-check restates its findings.

Module whose shape was copied: `assertLeaseUpdateAllowed` (the hold check on a lease update) and `assertUnitMayBeLet` (the new-lease check), both in `services/lease.service.ts`.

## 1. The rule implemented

**An edit is refused only when it adds days to the lease that lie outside its unit's Property Management role.**

- **The days a lease holds** are its first day to `moveOutDate ?? endDate` (no last day means for ever), while it is PENDING or ACTIVE. Those are the two statuses Property Management already counts as a letting when a unit is ticked in or taken out. A TERMINATED, CANCELLED or EXPIRED lease holds no days.
- **The days an edit adds** are the days of the lease as it would be that are not days of the lease as it stands:
  - a start moved earlier adds the days from the new first day to the day before the old one;
  - a last day moved later, or cleared, adds the days from the day after the old last day on. This covers the end date, a move-out date moved later, and a move-out date removed from before the end date;
  - an ended lease brought back to PENDING or ACTIVE adds every day it would run from today (the Company's day), or from its first day if that is later, through its last day. This is how a lease moved onto a unit is already judged.
- **Each stretch of added days is judged exactly as the days of a new lease are**: the same function (`assertUnitMayBeLet`), the one predicate (`unitIdsOutsidePm` through `assertUnitsInPm`), the same code `UNIT_NOT_IN_PROPERTY_MANAGEMENT`, 409. A role must be in force on the stretch's first day and still in force on its last; an open-ended stretch needs an open role.
- **Never refused:**
  - a lease left ended, or being ended by this edit, whatever dates the edit carries;
  - a lease shortened at either end;
  - an edit whose dates are the dates the lease already has (the comparison is by calendar day, so a form that sends every field back is not a date change);
  - an edit that names no date: rent, notes, parties, PENDING to ACTIVE.
- **A lease already outside the role** (let before the rule, or its unit's role later removed) is therefore refused only for the days an edit would add outside the role, never for the days it already has.
- **A building with no Property Management period** behaves as before. The predicate answers after its one empty read, and that read happens only when the edit adds days at all.

The refusal's words, for an edit: "Unit 7 is not in Property Management for the days this change would add to the lease, so the lease cannot be changed to run on them. Add the unit to Property Management on its building's page for those days first. Nothing was changed." The new-lease sentence is unchanged, word for word.

## 2. Every path that changes a lease's dates or unit

The administrator's and the manager's routes mount the same routers (`routes/admin/index.ts:108, :132`; `routes/manager/Manager.Routes.ts:70, :86`), so each handler below serves both.

| Path | Where | Check |
|---|---|---|
| Lease update, `PUT /leases/:leaseId` | `updateLease`, through `assertLeaseUpdateAllowed` before and again inside its transaction | **Added.** The rule above. Answers 409 `{ success: false, error, code }` |
| Swap two leases' units, `POST /leases/swap-units` | `swapLeaseUnits` | **Added.** Each lease is judged on the other's unit as a lease moved onto a unit is, before and inside the transaction. Answers 409 with the code |
| Move a lease to another unit, `PUT /leases/:leaseId/unit` | `changeLeaseUnit` | Already checked by Brief 17. Behaviour unchanged; its inline day calculation became the shared helper `leaseDaysFromToday` |
| New lease, `POST /units/:unitId/leases` | `runCreateLeaseTransaction` | Already checked by Brief 17. Untouched |
| Renew or extend | none | There is no separate renewal action. A renewal is a date change through the lease update (R5-C-5), so it is covered there. `autoRenew` is a stored flag that no job reads |
| Terminate, `POST /leases/:leaseId/terminate` | `processLeaseTermination` | **No check, on purpose.** It ends the lease. It writes `endDate = moveOutDate`, which can be later than the old end date, but the lease is TERMINATED in the same write and holds no days |
| Expire job | `expireLease` | No check. Status only, and it ends the lease |
| Delete, archive, unarchive | `deleteLease`, `archiveLease`, `unarchiveLease` | No check. No date or unit is written. There is no path that restores a deleted lease |
| Lease tenants added, changed, removed | `withLeasePartiesChange` | No check. Parties only |
| Reservation converted | `reservation.service.ts:505` | No check. It writes `updatedAt` only, to conflict with a concurrent writer |
| Demo seed | `prisma/demo-company.ts:589` | Goes through `runCreateLeaseTransaction` |
| Bulk import, webhook | none | No bulk or import path writes a lease. Searched for every `lease.update`, `updateMany`, `upsert`, `create`, `createMany` in `src/` and `scripts/` |
| `scripts/phase0-step7-renewal-proof.ts` | a proof script | Writes `endDate` directly on its own disposable data. Not a product path; left alone |

## 3. Files changed

- `services/lease.service.ts`
  - `assertUnitMayBeLet` gained an optional last argument that picks the edit's sentence. Default wording unchanged.
  - `leaseDaysAdded` (new, exported, pure): the stretches an edit adds.
  - `leaseDaysFromToday` (new): the later of today and the first day, through the last day. Used by the move, the swap and an ended lease brought back.
  - `assertLeaseEditStaysInPm` (new): the rule. Called first in `assertLeaseUpdateAllowed`, as the Property Management refusal is first for a new lease.
  - `swapLeaseUnits`: two checks before the transaction, two inside it.
- `controller/admin/lease/LeaseController.ts`: `updateLease` and `swapLeaseUnitsHandler` answer `UnitNotInPropertyManagementError` with 409 and the code, in the same shape as create and move. No existing answer changed.
- `areas/pm/pm-lease-edit.b18.test.ts` (new).

No import crosses a boundary that the file did not already cross. No allowlist entry was added.

## 4. Tests written (not run)

`areas/pm/pm-lease-edit.b18.test.ts`, in Brief 17's world (Dayax ticked from 10 August with flats 7 to 10; Waberi the control; an ACTIVE lease on flat 7 from 1 September 2026 to 31 August 2027; today 13 November 2026). The fake hands out 24-hex ids.

- **Pure:** same days, later start, earlier end add nothing; later or cleared last day; earlier start; both ends; a lease moved wholly off its old days.
- **Refused:** end extended past the last role day, and to the role's own end day; end cleared when the role has an end; move-out date past the role; a move-out date removed; start moved before the first role day; a building ticked for the future.
- **Future-dated removal then edit (N1's own scenario):** flat 10 taken out from 1 January, a December lease made through the real create, then extended and open-ended: both refused.
- **Allowed:** shorten; extend inside the role; extend and open-end on an open role; an extension onto a second role that follows the first with no gap (and refused when there is a gap).
- **Lease already outside the role:** no-date edit (and it makes no read at all); the same dates sent back, also at another time of day; shortened at either end; terminated, cancelled, expired, including a termination that carries a later end date; PENDING to ACTIVE; one more day at either end refused; a lease on a flat that never held a role.
- **Ended lease brought back:** refused when the flat has no role for its remaining days; allowed when it ends in time; days already lived not asked about; left ended, never judged.
- **Control:** Waberi and a never-ticked Dayax extend, open-end and back-date as before.
- **Swap:** refused onto a flat with no role, and onto a flat whose role ends first, neither lease moving; made between two flats in Property Management; the control.
- **Handlers:** `PUT` answers 409 with the exact body for the administrator and the manager, nothing written; a note saved and a lease shortened then terminated on a lease already outside the role; the swap's 409.

**Test risk, most to least likely to need a touch:**
1. The three handler tests that succeed (note, shorten, terminate). They run the whole `updateLease` transaction in the fake, which no existing test does. The audit log and the utility billing of an ended lease are stubbed. A failure there may be the world's seeding, not the change.
2. The two successful swaps (they run `syncUnitsOccupancy`).
3. The test that seeds a second `rentalUnit` row for flat 7, if the fake enforces an index on that model for seeded rows.

## 5. What I am unsure about

1. **PENDING to ACTIVE is not judged.** Ledger re-check N1 suggested checking on `datesMove || activating`. I did not, because the task says an edit that touches no date is never refused, even on a lease already outside the role, and a PENDING lease already holds its days for Property Management (the tick and the removal both refuse on it). After this change a PENDING lease can only be outside the role if it predates the rule. If the owner wants activation refused too, it is one condition in `assertLeaseEditStaysInPm`.
2. **An ended lease brought back is judged, although its dates do not change.** Without it the hole stays open: end the lease, take the unit out (allowed, it is no longer let), set the lease ACTIVE again. I read that as adding days, since an ended lease holds none. It is the one place the rule refuses an edit that names no date. Say if this reading is wrong.
3. **Only the added days are judged, not the whole lease.** So an extension onto a second role row that follows the first is allowed, where a new lease over the same span would be refused (a new lease needs one row to cover both ends). This follows "refused only if it adds days outside the role". The effect is that an edit can be slightly more permissive than a create.
4. **A swap between two flats that are both outside the role is refused.** Each lease gains days on a unit with no role. That follows the move rule, but it does block one edit on leases that predate the rule.
5. **Order of refusals.** In a ticked building, the Property Management refusal now comes before the minimum-term and reservation refusals on an update, as it does on create. No existing refusal's wording changed.
6. **Compile points.** The `DbClient` passed to `assertUnitMayBeLet` (typed `Prisma.TransactionClient`; the existing move passes the global client the same way); the test's `fake.nextId` assignment; the `importOriginal` stubs.

## 6. Found and not fixed

- **The race from the earlier review (F6) stands.** The inside-transaction re-check reads roles on the transaction's snapshot, but a concurrent removal of a role claims no letting guard, so the two can still pass each other. The update's inside check also judges the lease as it was read before the transaction, as the hold check does.
- **`processLeaseTermination` can write an end date later than the old one** (`endDate = moveOutDate`). The lease is ended in the same write, so no rent runs. Bringing it back is then judged from today (point 2 above).
- **An update can set an end date before the start date.** The update schema does not refuse it. Not part of this task.
- **The web was not read.** The lease edit form and the swap screen must show the new 409 sentences; they arrive in `error` with `code`, like the create and move refusals.
- N2 to N5 of the re-check and F6 to F9 of the review are untouched.

## After the ledger review

Friday 13 November 2026. The review is `leaseedit-ledger-review.md` (verdict: land after fixes, F1 and F2). Fixed on the same branch. The orchestrator's integration commit 8803b94 was cherry-picked first (it landed as e48381b), then one commit of mine on top: new tip **0783bcd**, authored `abdimalik`, no co-author or AI line, not pushed. **Again nothing was run** (no `node_modules`): the code and every test below were traced by hand, not compiled or executed. The orchestrator's run of b79ea20 does not cover 0783bcd.

### The rule as it now stands

An edit is refused only when it adds days to the lease that lie outside its unit's Property Management role, and **the days a lease holds are now the days rent runs on it**:
- no end date: for ever, whatever the move-out date says;
- otherwise first day to the later of the end date and the move-out date.

Section 1 above said `moveOutDate ?? endDate`. That sentence is superseded.

### F1 (High): fixed

**The reviewer's claim, checked before relying on it. It is true.**
- The rent run selects ACTIVE leases on `endDate` null or not yet passed (`services/financial/auto-invoice.service.ts:72`).
- Schedules end at `lease.endDate`, or two years from the start when it is null (`services/rent-schedule.service.ts:110-112`).
- The expiry job fires on `endDate` before today, and never on a null one (`services/jobs/lease-auto-expire.job.ts:41`).
- I searched every use of `moveOutDate` in `src/`. Outside the lease writers it is read only by the reservation hold (`reservation-rules.ts`, `reservation.service.ts`) and by the books opening-balance adapter as a settlement date. No rent, invoice or schedule path reads it.

**What changed** (`services/lease.service.ts`):
- New `leaseBilledLastDay`: null when there is no end date; otherwise the later of the end date and the move-out date.
- `assertLeaseEditStaysInPm` uses it for the lease before and after the edit.
- `leaseDaysFromToday` uses it, so the move (`changeLeaseUnit`) and the swap are judged the same way. This makes the Brief 17 move check stricter for a lease that has a move-out date: it is now judged to its end date, or for ever when it has none.
- `leaseLastDay` (`moveOutDate ?? endDate`) is untouched. The reservation hold and the new-lease check still use it; a new lease has no move-out date, so the two agree there.

**Tests:**
- The test that called a lease "inside the role" on the strength of its move-out date is rewritten. A move-out date before the end date now adds nothing and removes nothing.
- One PUT with a move-out date and the end date cleared: refused. The same with the end date moved a year on: refused.
- An end date extended, or cleared, under an earlier move-out date left in place: refused.
- A lease with an end date in August and a move-out date in December is treated as already outside: it keeps its days, is shortened freely, and is refused one more day.
- N1's own flat 10, made through the real create, then the single PUT: refused.
- A lease with a move-out date and no end date is not moved onto a flat whose role ends at the move-out date; onto an open role it moves.
- The single PUT through the handler: 409 with the exact body, nothing written.

### F2 (Medium): fixed

When an ended lease is brought back to PENDING or ACTIVE, it is judged from its **first day** when it never ran: it was CANCELLED, or it has no live rent schedule. Otherwise it is judged from today, as before. The reason is the reviewer's: going ACTIVE with no schedule writes schedules for the whole term.

This costs one `rentSchedule.count`, and only when an ended lease that is not CANCELLED is brought back.

**Tests:** a cancelled lease whose flat's role began after the lease's first day is refused, and allowed when its start is moved to the role's first day; a terminated and an expired lease with no schedule are refused; with a schedule the terminated one is allowed; a cancelled one with a schedule is still refused. The earlier "brought back" test now seeds a schedule, because it tests a lease that ran.

### F7: one handler test reaches the check inside the transaction

It was cheap. The unit's letting guard is ensured at the end of the checks before the transaction, so the test wraps `ensureUnitLettingGuard` (as Brief 17's test does for a new lease) and ends the flat's role there. The first check passes on an open role, the role is ended, and the check inside the transaction answers 409 with nothing written. The test also asserts that the hook ran.

The rest of F7 stands: the file still fails on the parent at import, and the swap's inside check has no test of its own.

### Left, as instructed

- **F3** A rent schedule can be created by hand for any period on any lease (`RentScheduleController.ts:150`) without the role being consulted.
- **F4** Write skew between a role removal and a lease brought back or moved; `changeLeaseUnit` has no check inside its transaction.
- **F5** The check inside the transaction judges the lease as it was read before the transaction, on a retry too. The swap's inside check has the same staleness.
- **F6** Too strict in two corners: a stretch that crosses two abutting role rows, and a move-out date after the end date. Both are now written in the rule's comment.
- **F8** On an update in a ticked building the Property Management refusal comes before the minimum-term refusal. The web must show the 409.

### Doubts

1. **A buildings-with-no-period edit gains one read in one case.** Bringing back a TERMINATED or EXPIRED lease now counts its rent schedules before the predicate's empty period read. Nothing is refused there, but "exactly as before" is no longer true of the reads on that one path.
2. **"Never ran" is read from the schedules.** A lease that went ACTIVE and whose schedules were all later deleted counts as never having run, and is judged from its first day. That errs on the strict side.
3. **A CANCELLED lease that did run is judged from its first day**, as the reviewer asked. If its early days predate the role it cannot be brought back without moving its start.
4. **The move check changed for leases with a move-out date** (see F1). No Brief 17 test has such a lease, so I expect none to move; not run.
5. **Compile points in the new code:** `db.rentSchedule.count` on the `DbClient` union (the same call exists in `applyLeaseStatusSideEffects`); the comparison of `lease.status` (a string) with `LeaseStatus.CANCELLED`; the `ensureUnitLettingGuard` wrapper's parameter type in the test.
