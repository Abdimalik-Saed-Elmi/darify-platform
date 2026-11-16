# Brief 18 LEASEEDIT: independent ledger re-check of 0783bcd

Friday 13 November 2026. This was a read-only review of worktree `C:\dev\sukaan-wt\b16-sa`, branch `spike/b18-leaseedit`, commit `0783bcd`, against the first review (`leaseedit-ledger-review.md`, of `b79ea20`). The worktree has no `node_modules`, so I compiled and ran nothing. I relied on the orchestrator's run: tsc clean, 2221 passed. Paths are relative to the API's `src/`.

## Verdict

**LAND.** F1 and F2 are closed. I found no new High or Medium. All five findings below are Low and can follow.

## (1) Is F1 closed?

Yes.

**What `leaseBilledLastDay` returns** (`services/lease.service.ts:90-96`):
- null (open-ended) when there is no `endDate`, whatever the move-out date says;
- otherwise the later of `endDate` and `moveOutDate`.

So the days judged always include the days billed. Billed days run from start to `endDate`, or two years for schedules and for ever for invoicing when the end date is null.

**Every place that judges the role uses it, on both sides:**
- the edit (`:824-826`);
- the never-ran bring-back (`:822`);
- `leaseDaysFromToday` (`:111`), used by the move (`:955`) and the swap (before the transaction, `:1030-1031`, and inside it, `:1068-1069`).

**`leaseLastDay` remains only in the right places:**
- the reservation hold (`:883`, `:913`, `:973`, `:1071-1072`, and `reservation.service.ts:189`);
- create (`:283`, `:331`). Create takes no move-out date (`LeaseValidation.ts` has `moveOutDate` only on update and terminate), so its result equals `endDate` there.

**Combinations I tried against the new code. Each is refused or adds nothing billed:**
- move-out date plus end date cleared;
- move-out date plus end date moved later;
- end date extended or cleared under an earlier move-out date;
- move-out date removed;
- move-out date set after the end date (judged, which is too strict but safe);
- inverted spans;
- open-ended before and after;
- an open-ended lease with a move-out date, moved or swapped.

**The unit cannot change in the PUT.** `leaseUpdateSchema` has no `unitId`, and the update data writes none (`LeaseController.ts:494-561`).

## (2) What must stay allowed

All of these still pass:
- **Ending:** the early return at `:814`.
- **Shortening, and the same dates sent back:** `leaseDaysAdded` returns `[]`. The tests at `pm-lease-edit.b18.test.ts:425-445` cover this.
- **Edits that name no date:** no PM read at all. The recording test at `:417-423` checks this.
- **Buildings with no PM period:** unchanged, apart from one extra `rentSchedule.count`, and only when an ended lease is brought back.
- **The reservation hold:** still uses `moveOutDate ?? endDate`.

## (3) The F2 "never ran" test

`CANCELLED || count(rentSchedule, isDeleted:false) == 0` (`:821`) is correct.

- **It matches the side effect.** `applyLeaseStatusSideEffects` (`:642-648`) writes whole-term schedules exactly when that same count is 0. The count is read in the same transaction, before the update.
- **It does not block ordinary renewals.** A lease that went ACTIVE got schedules at create (`:458-459`) or on activation. Termination and expiry do not delete schedules. So an expired or terminated lease that ran, and is renewed by PUT, is judged from today.
- **The strictness is warranted for leases with no schedules.** One example is a lease imported as EXPIRED with no schedules. Going ACTIVE would write schedules from its old start, so judging it from its first day is the honest reading.
- **The strict corners are in L2.**

## (4) Are the new tests honest?

Yes.
- **They fail on the parent.** On `b79ea20`, `leaseLastDay` gives a last day of 31 December, so it allows each F1 case; and the bring-back is judged from today, so it allows each F2 case.
- **The F7 hook is genuine.** It is mocked at the module that `lease.service.ts:8` imports. It runs after the pre-check's PM rule (`:876`), and the test asserts that it fired. The inside re-check (`LeaseController.ts:636`) is now exercised, and the test checks the rollback through `notes`.
- **The old test was reversed correctly.** The test at `:305` (removing an earlier move-out date) changed from REFUSED to ALLOWED, which is correct under F1.

## Findings (all Low)

**L1. Low. The swap has no F1 test.**
- **Where:** `pm-lease-edit.b18.test.ts`.
- **Gap:** only the move has a test for an open-ended lease with a move-out date. The swap uses the same `leaseDaysFromToday`.
- **Fix:** add one swap case.

**L2. Low. Too strict in two rare corners.**
- **Where:** `services/lease.service.ts:821`.
- **Corner 1:** a lease that ran and was set CANCELLED by PUT keeps its schedules, but is judged from its first day.
- **Corner 2:** a lease that ran but never had schedules (no billing period or frequency, so `buildScheduleRows` returns `[]`) is also judged from its first day.
- **Effect:** either is refused when its role began after its start. For corner 1, the strictness is arguably right, because its old schedules come back to life.
- **Fix:** none needed. State it in the comment at `:792`.

**L3. Low. A legacy lease whose move-out date is later than its end date can have its end date extended up to the move-out date unjudged.**
- **Where:** `:825-826`.
- **Why:** the before side already counts the move-out date through the max.
- **Reachable only on pre-rule data.** Every live path that sets a move-out date later than the end date is judged, and create cannot set one.
- **Smallest fix (optional):** judge on `endDate` alone on both sides, since no rent path reads `moveOutDate`. This also removes the F6 corner.

**L4. Low, carried over and outside this commit. A PENDING lease from before the rule, already outside the role, goes ACTIVE unjudged.**
- **Where:** test `:447-451`.
- **Effect:** it receives whole-term schedules on the days outside the role.
- **Why it is noted now:** F2's reasoning now sits alongside it.

**L5. Low, outside this commit. A lease that ran, ended, and is brought back revives its old unpaid schedules.**
- **Why:** termination does not delete the original term's schedules.
- **Effect:** the old schedules between the end and today, possibly on days outside the role, reappear in the overdue report (`report/overdue.service.ts:86`).
- **Books:** no posting is involved. Invoicing is current-period only (`auto-invoice.service.ts:65-110`).

First-review F3, F4 and F5 are still open as follow-ups. They are not landing conditions.
