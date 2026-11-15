# Brief 19, builder STARTDATE: change the start date of a building's Property Management period

Friday 13 November 2026. API worktree `C:\dev\sukaan-wt\b16-sa`, branch `spike/b19-startdate`, cut from the landed tip 6c32d15. One commit, **de098e9**, authored `abdimalik`, no co-author or AI line. Not pushed. Paths are relative to the API's `src/`.

**Nothing was compiled or run.** The worktree has no `node_modules`: no `tsc`, no test, no architecture test, no golden master. The only mechanical check was a syntax-only parse of the changed files (it reports "syntax ok"; it checks no types). Every test was traced by hand through the fake. The orchestrator does the first compile.

Read first: CONTEXT.md; ADR-001 to ADR-049 in full; `b17/backdate-report.md`, `pmscope-report.md`, `leaseedit-report.md`. `RUN-DECISIONS.md` and `ALL-QUESTIONS-CLOSED.md` were searched (back-dating, start date, correction, role periods), not read end to end; nothing in them bears on this beyond F-1 (role periods are half-open).

Module whose shape was copied: `areas/pm/building-attachment.service.ts` with its controller, validation and route file.

The contract for the web builder is `b17/startdate-contract.md`.

## 1. The rule as built

One new action: `POST /admin/pm/buildings/:buildingId/attachment/start`, body `{ effectiveFrom, reason }`, on the building's **open** period only.

**The body's date is `effectiveFrom`, not `startsOn`.** The other three POST routes of this group name their date `effectiveFrom` / `effectiveTo`, and the brief says to follow their naming.

### What moves

- The period row's start.
- **Earlier:** every role of the building's live units that began ON the period's old start, open or since ended. A role that began on any other day is not touched: a unit added later keeps its date, and so does a unit that came in before the building did (a sale handover's role).
- **Later:** every role that began on or after the old start and before the new one, and that still runs on the new start. That is the units ticked with the building, and the units added later that the new start would pass. Each moves to the new start. A role that began on or after the new start keeps its date.
- **A role that had already ended on or before the new start is left exactly as recorded.** The alternative was to refuse (no remedy exists, so the user would be stuck) or to squash it to an empty row (a fiction). Left alone, its days stay in Property Management, nothing raised on them is stranded, and it is not checked for documents. The cost: that role now begins before its building's period. That already happens for handover roles.
- A role begun and ended on one date holds no day. It is never moved and it blocks nothing.
- Roles are matched to the period by date, as the brief says, not by the tick that made them. A role that came in by another road on the very day of the tick moves with it.

### Earlier: allowed

Refused only for:
- an earlier closed period of the same building that ended after the new start: the core rule, code `ATTACH_INSIDE_PAST_PERIOD`, its own sentence unchanged;
- a unit that would move and has an earlier role of its own that ended after the new start: the same code, naming the unit;
- a date that fails the existing date validation.

No ownership test was added.

**The earliest possible date:** the day the building's last closed period ended, or the day the latest earlier role of a moving unit ended, whichever is later. With neither, there is no floor at all: any real calendar date passes, including one before the Books Start Date, the building's creation or any ownership. The charge run still bills only an owner who held the unit on the period's first day (a test shows this).

### Later: refused while anything raised stands on the closed days

The closed days are per unit: from that unit's role's old first day up to the day before the new start. Code `START_MOVE_STRANDS_DOCUMENTS` (409). The sentence names up to five documents and counts the rest; `details` lists up to 50 and gives the latest start those documents allow, which the sentence also says. If nothing stands there, the move is made.

### The same date

Refused: `START_DATE_UNCHANGED` (409). The codebase's convention is to refuse a change that changes nothing (`ALREADY_ATTACHED`, `ALREADY_DETACHED`), and a no-op would have written a correction record for nothing.

### Reason

Required, trimmed, at most 500 characters. The route answers 400 `VALIDATION_FAILED`; the service checks again (`REASON_REQUIRED`, 409) for a job that bypasses the route.

### Permission

The admin router's chain, as the other four routes. The service checks again that the actor is this company's administrator (`NOT_COMPANY_ADMIN`, 403), in the shape of core's `assertCompanyAdmin`. The four existing actions have no such service check; I did not add one to them.

## 2. Every document kind checked for "later"

These are the kinds the Property Management rule gates (`pm-unit-scope.ts` and its callers in Briefs 17 and 18). Each is judged on the day or days the rule itself judges it on.

| Kind | Read | Stands on the closed days when | Does not count |
|---|---|---|---|
| Owner Invoice (Owner Service Charge) | `OwnerInvoiceLine` by unit, then its `OwnerInvoice` | the first day of the line's period is a closed day (the run's own test) | status CANCELLED |
| Rent invoice (rent, deposit, utility-only) | `Invoice` by unit | its period, first to last day, touches them | status CANCELLED; deleted |
| Lease | `Lease` by unit | its days touch them: first day to the last day rent runs (for ever with no end date; the later of end date and move-out date; for an ended lease with no end date, its move-out or termination date) | status CANCELLED; deleted |
| Reservation | `Reservation` by unit | its held days touch them | state REFUNDED |
| Owner-charged expense | `OwnerLedgerTransaction` OWNER_CHARGE with reference EXPENSE, then the `Expense` | the expense's date (`expenseDate ?? createdAt`), as the Company's business day, is a closed day | ledger row reversed (`isDeleted`); expense cancelled |
| Supply usage charged to the owner | the same ledger rows with reference SUPPLY_USAGE, then `InventoryUsage` | `usedAt`, as the Company's business day, is a closed day | ledger row reversed |
| Any other Owner Charge on the unit | the same ledger rows with another reference | the row's creation day is a closed day | ledger row reversed |
| Rent schedule | `RentSchedule` of the leases above | its period touches them | deleted; schedules of a cancelled or deleted lease |

**How I decided what counts.** A document counts if it happened on those days and has not been withdrawn. So a lease that ran and is now TERMINATED or EXPIRED counts, a paid invoice counts, a WAIVED schedule counts, and a FORFEITED or CONVERTED reservation counts (the Company kept or used the deposit for those days). A REFUNDED reservation does not: the hold was undone and the money went back.

Not checked, because the rule does not gate them: utility charges on their own, maintenance requests, payments (their invoice is checked), owner payouts.

## 3. The record

- **Unit Event, inside the transaction.** One per role that moved, type `CORRECTION` (an existing value of the enum; ADR-012: "an error is fixed by a later Correction event"). It sits in the role's own stream (`sourceKind` `PM_RENTAL_UNIT`, `sourceRef` the role row). Its text reads "Correction: attached as rental unit from 2026-11-01, not from 2026-12-01. Reason: ...". `summary.facts.correction` holds the field, the old date, the new date, the reason, and the user's id and name. The original `ROLE_ATTACHED` event is not touched. `occurredOn` is the day the correction was made, as other corrections are dated.
- **Audit row, after the transaction** (the group's pattern). Action `CORRECTION` instead of `UPDATE`, entity type `PM_BUILDING_ATTACHMENT`, the old start in `oldData`, the result in `newData`, and `metadata` with `correction: true`, from, to, reason, direction and the unit ids. User id, email, role and name as on the other routes.
- **No schema change.** `CORRECTION` already exists on `UnitEventType`; the audit action is free text.
- **Existing reads keep their shape.** `GET .../attachments` is unchanged in shape and shows the new start. `GET /units/:unitId/history` has the same keys; its `roles` show the corrected start, and its `events` gain the correction entry. For that, core's `rolesFromEvents` now reads a `CORRECTION` on a role kind as the period's start. No such event existed before, so no existing answer changes.

## 4. Transaction and guards

All writes are in the caller's one transaction. The period row is written first, then each role.

- A concurrent **end** of the period, or a second correction, writes the same period row: a write conflict.
- A concurrent **removal** of a unit that moves writes the same role row: a write conflict.
- A concurrent **lease or reservation** on a unit whose days close (later only): the unit's letting guard is claimed in the transaction before the documents are read, the same document every lease and reservation writer claims. The guard documents are made sure of before the transaction, as the lease writers do.
- A write conflict is answered 409 `CONCURRENT_CHANGE` on this route. It is not retried, as the other routes of the group are not.

## 5. Other businesses (read only)

Real Estate and Association are not read or written. **The same hole exists for both.** `PATCH /sales/buildings/:id/attachment` and `PATCH /association/buildings/:id/attachment` amend descriptive fields only; their comments say the dates never change. Neither has a route that moves a saved start, and their unit role tables (`sales_inventory_items`, `assoc_units`) are written only by create and close. Ending and re-ticking earlier is refused there by the same shared rule.

## 6. Files

Changed:
- `areas/pm/building-attachment.service.ts`: `changePmBuildingStart`, `preparePmBuildingStartChange`, the plan, the document check, three refusal codes, the 403 error class.
- `areas/pm/rental-unit.service.ts`: `correctRentalUnitStart`, the one write that moves a role's start. It holds the two role invariants again (ends after it begins; overlaps no other row).
- `areas/core/unit-history.service.ts`: `recordUnitRoleCorrection`.
- `areas/core/unit-history-rules.ts`: `rolesFromEvents` reads a role correction.
- `areas/pm/building-attachment.controller.ts`: `changePmBuildingStartHandler`. The four existing handlers and `fail` are untouched.
- `areas/pm/building-attachment.validation.ts`: `pmBuildingStartSchema`, `PM_START_CHANGE_REASON_MAX`.
- `routes/admin/building/PmBuildingAttachment.Routes.ts`: the route.
- `areas/pm/building-attachment-single-writer.test.ts`: it forbade any write of a period's start. It now allows exactly one, whose data is `{ effectiveFrom: to }`, and still forbids the building and the company. I evaluated its patterns against the new service text by hand: two updates found, the close and the correction.
- `routes/admin/__fixtures__/pm-routes-at-b12-integration.json`: one entry appended for the new route (447 existing entries unchanged, checked by parsing before and after). See doubt 1.

New:
- `areas/pm/building-start-change.b19.test.ts`.

No allowlist entry was added. New imports in `building-attachment.service.ts`: core (`unit-roles`), platform (`company-time-zone`), kernel (`business-timezone`), and pm's own letting guard and validation. New models it reads: pm's own, and stock's `InventoryUsage` (pm may read stock, ADR-041 (d)). Not run.

## 7. Tests written (not run)

`areas/pm/building-start-change.b19.test.ts`: Dayax, flats 7 to 10, Zahra owns 7 and 8, Faarax 9 and 10; each test ticks through the real service; clock pinned to 13 November 2026.

- **Earlier:** a building ticked from 1 December is moved to 1 November; November billed nobody before and bills flats 7, 8 and 9 after, through the real run and the recorded posting; flat 10, added on 10 December, keeps its date and is not billed. A handover role older than the tick does not move. A role ticked with the building and since ended moves and keeps its end. Refused into a closed period with the existing code and words, nothing written; the day that period ended is accepted. Refused by unit for a unit's own earlier role. A start earlier than any ownership is accepted and the run still bills only owners who held the unit.
- **Later:** refused with Owner Invoices, naming each by number, with the exact sentence and `details`; allowed once they are cancelled. An invoice for a month beginning on the new start does not block, and one day later it does. A rent invoice named by number; a cancelled one and one for later days are not. A lease named, the refusal's "on or before" date then accepted; a cancelled lease does not count; a terminated lease that ran does. Every kind at once: six documents, five named and "1 more", in order. Nothing in the way: allowed; a unit added later keeps its date, then moves when a further move passes it; letting guards claimed. An ended role before the new start is left alone.
- **Either direction:** the same date; no period; an ended period; reason empty, blank, too long, in the body and in the service; a manager and another company's administrator refused in the service.
- **The record:** through the handler, one `CORRECTION` event per unit moved with the exact summary, the original events byte-identical, the audit row with action `CORRECTION`, old date, new date, reason and who. The two existing reads keep their keys. The role fold, pure.
- **Handler:** 403 for a manager; 400 bodies; 409 body for a lease in the way with no audit row; 404; a later move made.

**Test risk, most to least likely to need a touch:**
1. The exact 400 bodies (`toEqual`), which depend on how zod 4 words a missing string when given `{ error }`.
2. The tests that run `generateOwnerInvoices` in my smaller world (the Brief 17 world has more seeded).
3. The test that takes a unit out through `changePmBuildingUnits` with an owner on the unit (it reads the owner's balance).
4. `readUnitHistory` on the fake.

## 8. Doubts

1. **The route fixture entry was written by hand, not recorded.** The characterisation test requires an entry for every admin route. I appended what the handler should answer to an empty body (400, the two field messages, in field order). If the first run differs, re-record that one entry.
2. **The durable record is per unit.** If a correction moves the period but no role (every unit was added later), no Unit Event is written, and the only record is the audit row, which is written after the transaction and can be soft-deleted. There is no building event stream to write to, and the period row has no column for it; a schema change was ruled out.
3. **An audit failure after the commit answers 500 although the change was made.** This is the group's existing pattern on all four routes; I followed it.
4. **Races not closed.** A unit ADDED at the same moment under the open period inserts a new role row and conflicts with nothing here; a later move could then leave that role before the new start. An Owner Invoice, an expense charge or a supply usage raised at the same moment on a closing day claims no guard, so it can pass the document check. Both are the class of Brief 17's F6. Closing them needs a write on the existing paths, which the brief forbids here.
5. **`ensureUnitLettingGuard` is also called inside the transaction**, as a fallback for a caller that skipped the prepare step. Through the route it only reads there. For such a caller, a first-use insert racing another could abort the transaction.
6. **The step 7 backfill checker** (`scripts/phase0-step7-unit-history-up.ts`) counts every `CORRECTION` in the database and would report "the backfill wrote a CORRECTION" if run after a start has been corrected. Live lease corrections already trip it the same way; it is a one-time script. The Ownership and Lease fold ignores the new event.
7. **A closed role moved earlier** now covers days that may never be billed unless someone runs those months. That is what "opens days" means, but it also applies to units that have since left.
8. **Soft-deleted units** of the building are not read, so their roles do not move. They are not billed either.
9. **Compile points:** `z.string({ error })` (zod 4); the `Map` built from `moving.map(...)` typed `Map<string, ClosedDays>`; `state: { in: [...] }` on the reservation; `prisma` passed where a transaction client is typed (as `readPmBuildingPeriods` already is); the test's `Partial<ChangePmBuildingStart>` spread.

## 9. Found and not fixed

- **Real Estate and Association have the same hole** (section 5).
- **`endPmBuilding` still does not refuse a held reservation** (noted in the Brief 17 report); untouched.
- **A zero-length closed period of the building** (begun and ended on one date) blocks an earlier start through the shared core rule, though it holds no day. I did not relax the shared rule.
- **The lease picker and the manager's lists are today-based** (Brief 17); after an earlier move they need no change, and I changed none.

## After the ledger review (written by the orchestrator from the builder's hand-back; the harness refused the builder's own write)

Commit a29fa5c on spike/b19-startdate, on de098e9. Compiled clean by the orchestrator; pm, core, routes and architecture tests 596 passed.

- F1 (High), fixed. On a later move every role of this period with a day before the new start is judged, including roles already ended. A document on such days refuses the move and is named (START_MOVE_STRANDS_DOCUMENTS). With nothing standing the move is still refused (START_MOVE_CLOSES_ENDED_ROLE), the orchestrator's holding rule until the owner decides. An ended role is never deleted or re-dated. A handover role that began before the period is not judged.
- F2 (Medium), fixed, no schema change. recordBuildingPeriodCorrection appends one CORRECTION Unit Event per unit of the period inside the transaction, in every case: who, old start, new start, reason, whether the unit's own role moved. rolesFromEvents ignores it. A building with no live unit is refused (START_CHANGE_CANNOT_BE_RECORDED). The audit row is written inside the transaction. The period row itself carries no mark: that needs a column.
- F3 (Medium), detection built. After a later move commits, the stranding check runs again; anything found raises a company alarm (PM_START_CHANGE_STRANDED_DOCUMENTS) and the 200 answer carries warnings. Prevention (the three writers claiming the unit guard) is not built: half a day to a day plus a ledger review, and it adds a write to existing paths.
- Low: F9 fixed. Left: F4, F5, F6, F7, F8, F10.
- Doubt for the owner: the holding rule can leave a period that cannot be moved later at all, with no remedy on any screen.
