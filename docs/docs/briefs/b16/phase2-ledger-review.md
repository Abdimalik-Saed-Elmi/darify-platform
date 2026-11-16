# Brief 16 Phase 2 (item 4): ledger and correctness review of `spike/b16-int4`

Reviewer: independent ledger review, read-only. Base `phase-0/boundaries` @ 04b582c, tip `origin/spike/b16-int4` @ 0a38c44 (19 commits, 48 files, +4509/-16). I read the diff with git and the tip tree exported with `git archive`. Nothing was run. I formed my view before reading the builders' reports (s, sa, aa, pa) and checked it against them afterwards.

Line references are to the tip unless marked `base`.

## Verdict: ACCEPTED WITH FINDINGS

No money moves. The owner's rule holds: through the building path an association cannot claim a unit outside the building, and it cannot silently detach one. The one change to existing association code behaves byte-identically for every existing caller. Property Management code does not change. PM answers do change, though, through new data: see F4.

Three findings must be fixed before landing: F1 (concurrent ticks), F2 (the sold total is not defensible) and F3 (in-place edits of cost and currency with no before-image). The rest can be named and left.

---

## 1. No money moves

**No money writes.** I scanned every non-test added line for `create`/`update`/`upsert`/`delete` on these delegates: journal, invoice, payment, levy, levyRun, levyPayment, ownerLedgerTransaction, accountTransaction, ownerInvoice, ledgerAccount, deal and participationQuota. There are no matches. The diff calls no posting function. Quotas are written only through the existing `changeMembership` (`areas/assoc/building-attachment.service.ts:332,484`). `costMinor` and `askingPriceMinor` are plain `Int?` fields (`prisma/schema.prisma`, `SalesBuildingAttachment`), are never posted, and contain no Float. All five new models use plain ObjectId scalars, have no `@relation`, and no line is removed from the schema.

**The money reads the diff adds:**

**(a) `readSalesBuildingPeriods` and `soldTotalMinor`** (`areas/sales/building-attachment.service.ts:253-281`). `agreedPriceMinor` from CLOSED deals is the right field. `stateChangedAt` is not a "business date", whatever the comment at :250 says. `transitionDate` returns `occurredAt ?? now`, an instant (`areas/sales/deal-rules.ts:107-116`). It is compared with UTC-midnight period bounds (:263).
- **Double counting:** none. Periods are half-open and disjoint (`core/building-roles.ts:61-67`), except for the duplicate open rows of F1.
- **Missed deals:**
  1. A deal closed on the day the period ends is missed: `stateChangedAt >= to`. This is the normal sequence: close the last flat today, then end the building's sales period today. The end check only refuses unfinished deals (:209), so it lets this through.
  2. A back-dated end loses every deal closed between `to` and the day the end was entered.
  3. In UTC+3, a closing between 00:00 and 03:00 local on the period's first day falls before `from`.
  4. The read uses `unitsOfBuilding`, which returns live units only (`core/building-role.service.ts:54-56`). A soft-deleted flat's sale vanishes from the history.
- **Units that left the building:** the read uses the current `Unit.buildingId`. No route moves a Unit between Buildings today (`buildingId` appears in `UnitCompanyValidation.ts` only as a list filter), so this is latent. If it ever happens, a moved unit's past sales follow it to the new building. **See F2.**

**(b) `endAssocBuilding`'s refusal** (`areas/assoc/building-attachment.service.ts:448-473`).
- **Unpaid levies.** It uses `ownerLevyBalances`, which counts only PAID, non-cancelled payments (`levy-payments.service.ts:93-128`). Amounts are integers, so there is no epsilon. The unit set includes deleted units (:444 has no `isDeleted` filter), which is good.
- **ISSUING runs.** These block, and an interrupted run resumes through `runLevyRun` (`levy-run.service.ts:638-642`), so this is not a permanent block.
- **Reconciliation.** Only the latest reconciliation by `createdAt` is checked. There are three gaps:
  - A reconciliation of an EARLIER period run later and MATCHED hides an unresolved MISMATCH. The right read already exists: the unresolved-MISMATCH list (`reconciliation.service.ts:262`).
  - An association that has never been reconciled passes.
  - Owner credit (unapplied payments, a liability to owners) is not checked at all. Once the schedule is closed no levy will ever absorb that credit, so it is stranded until it is refunded.
- **Narrowing.** Unpaid levies of units that left the association earlier and are not in this building do not block. That is narrower than the contract's "any levy", but the levies stay collectable because payments do not read membership.
- **Permanent blocks:**
  - A levy that will never be paid blocks forever. Levy has no status and there is no write-off document, so nothing can clear it. Name it.
  - A soft-deleted unit still attached to the association makes the end fail with a 500, forever. `detachUnitRole` → `assertUnit` (`core/unit-role.service.ts:33-36`) throws `UnitNotFoundError`, which no handler maps. `deleteUnit` checks only ownerships and maintenance (`BuildingUnitController.ts:1027-1045`). **See F5 and F6.**

**(c) `endPmBuilding` / `changePmBuildingUnits` → `openLettingsOfUnits`** (`areas/pm/building-attachment.service.ts:132-156`).
- **The lease test:** ACTIVE or PENDING, `isDeleted:false`, the same predicate as the handover. Correct.
- **The invoice test:** `ownerChangeBlockers(on = to)`. `openBeforeTransfer` is already filtered by `balance > MONEY_EPSILON` (`pm/unit-handover.ts:78`). `issuedForLaterPeriods` is filtered at :146. Together they are every non-cancelled invoice with a balance. Correct. The Float comparison uses 0.005, the same as the handover, so there is no float trap.
- **The owner test:** `findActiveUnitOwnerId` + `getOwnerBalance(...) > MONEY_EPSILON` (:148-151).
  - **It wrongly BLOCKS** when the Owner's balance was earned in another building. For an owner with a managed unit elsewhere, the balance is rarely zero between payouts, so ending can be refused almost permanently.
  - **It wrongly PASSES:**
    - a negative balance, meaning the Owner owes the Company (for example unpaid Management Charges; OwnerInvoice is not read at all);
    - every joint owner except the one with the latest active Ownership (`owner-charge.service.ts:24-28`);
    - a security deposit still held on an EXPIRED or TERMINATED lease. Deposits are liabilities, and `securityDepositHeld` exists (`services/financial/deposit-settlement.service.ts:58`).

  None of this moves money, because ending only closes RentalUnit rows. But the test does not do what its name says. **See F7.**

## 2. The one change to existing association code (commit e36e4b4)

`association.service.ts:71,183-184,230`: `closing` is honoured only when `closing === true && attach.length === 0 && attachedOnDay.length === 0 && quotas.length === 0`.

**No existing caller can send it:**
- `changeMembershipHandler` spreads `membershipChangeSchema` output (`AssociationController.ts:111`). That is a non-strict `z.object`, which strips unknown keys, and it has `quotas.min(1)` (`AssociationValidation.ts:33-39`). So `closing` is dropped, and it could not be honoured anyway.
- `createAssociation` (:121) and `unit-handover-target.ts:63` never pass it.

**Existing paths are byte-identical.** With `closing` false, `failures` and the stored-sum invariant run exactly as at base. The only other caller is the new one at `building-attachment.service.ts:484`.

**When the schedule is closed,** `updateMany` sets `effectiveTo` on the open quota rows and no row is written. The returned `version` is never stored.

**An association whose schedule has been closed and that has no units:**
- **Levy run:** for a period starting on or after the end, there are no members (`levy-run.service.ts:266-270`), so `planLevies` refuses with "The association has no Units with a Participation Quota for this period" (`levy-apportionment.ts:82`). That is a 400 before any write. There is no division by zero, and "Units with no Participation Quota" (:281) cannot fire because `missing` is empty.
  - A period starting before the end still uses the old units, with the first-day rule as today.
- **Arrears, owner statements and reconciliation:** none of them reads `AssocUnit` or quotas. They read levies and payments, so they work unchanged.
- **Reading the association:** `readAssociation` returns `units: []`, `quotaSum: 0` and the full history, including the closed schedule.

So a closed association with unpaid history is still readable and still collectable.

## 3. The owner's rule: the tick never claims a unit outside the building

`attachAssocBuilding` (`assoc/building-attachment.service.ts:251-334`) enforces it as follows:

- **The foreign-unit check.** Every quota `unitId` is checked against `unitsOfBuilding`, which requires the same Company, the same `buildingId` and `isDeleted:false`. This check (:271-281) runs before any write. `changeMembership` is only ever given `quotas` from those units, and its `attach` is a subset of them (:304).
- **No detach.** The tick never passes `detach`.
- **A unit open in another association.** It is refused by the core rule (one open ASSOC_UNIT period across all associations), not moved.
- **An existing association with units outside the building.** It is refused with `ASSOCIATION_HAS_OTHER_UNITS` (:292-302).
- **An existing association with only this building's units.** The tick DOES re-quota them: `changeMembership` writes a whole new schedule from `input.quotas`. If `quotas` leaves out one of those units, the result is a refusal ("in the Association but has no quota"), never a silent detach. The re-quota is the caller's stated input and stays in the versioned history. It is legitimate, but the screen must say so.
- **Order of checks and writes.** Every refusal check runs inside the caller's `prisma.$transaction` (`BuildingAttachmentController.ts`, the attach handler). `changeMembership`'s quota refusals and the children's `END_BEFORE_START` / name refusals come AFTER the association, period and children rows are written, and are undone by rollback. The docstring's "before writing anything" (:247) is therefore true of the effect but not of the order.
- **Sales.** `UNIT_NOT_IN_BUILDING` (`sales/building-attachment.service.ts:135-140`) is checked before `openSalesBuildingAttachment` (:142).
- **PM.** `unitsNamedInBuilding` (`pm/building-attachment.service.ts:87-103`) runs before the period row (:173-175). In `changePmBuildingUnits`, every check precedes the first write (:210-216).

All three run inside one transaction.

## 4. Nothing deleted, one open period

**No deletes.** The diff adds no delete or `deleteMany`.

**Dates are set once:**
- Period rows get `effectiveTo` once, through `assertMayDetach`.
- Shared parts and committee rows refuse a second end (`SHARED_PART_ALREADY_ENDED`, :388-389, :417-418).
- `endAssocBuilding` closes only OPEN children (:486-491). A child that starts after `to` is closed at its own `effectiveFrom`.
  - A committee term created with a future `effectiveTo` keeps it past the attachment's end.
  - Children may also start before the attachment.

  Both are small, so they are named only.

**In-place edits of descriptive fields:**
- The sales PATCH overwrites `costMinor`, `askingPriceMinor` and `currency` (:164-179).
- The assoc PATCH overwrites the bylaws, voting rule and quorum (:349-367).
- The audit rows carry `newData` only. Both loggers support `oldData`, but it is not passed. **See F3.**

**Two concurrent ticks on one building.** With no unique index and a read-then-write check, both transactions commit. None of their writes touches a common document:
- per-unit rows are new inserts;
- `UnitEvent` has no unique sequence;
- on the new-association path, each tick creates its own Association.

What follows:
- **Duplicate building rows.** The reads show two periods, and `soldTotalMinor` counts every deal twice. Ending closes one row (`openPeriod` takes the first). A second end closes the other.
- **The per-unit rows ARE corrupted.**
  - PM and sales: two open RentalUnit or SalesInventoryItem rows for one unit. A single detach leaves one open.
  - Two ROLE_ATTACHED Unit Events. These are append-only, so the duplicate is permanent in Unit History.
  - Assoc, new-association path: two Associations, each with an open schedule covering the same units. Each association's levy run would then bill the same owners, in two Books.
  - Assoc, existing-association path: both transactions `updateMany` the same quota docs, the writes conflict, and one aborts.

The per-unit tables already have this race on the per-unit routes (S's report, map 1.6), but the tick widens it: one double-submit from the wizard does it. **A guard is needed before landing (F1).**

## 5. Property Management must not move

**Who reads `RentalUnit`.** Only the unit handover reads it: the pm target `attach` (`pm/unit-handover.ts:193-197`) and the listener D5 (:206-215). The diff added the building read. Unit History shows the ROLE_ATTACHED and DETACHED events written by `attachRentalUnit` / `detachRentalUnit`, with `context.buildingAttachmentId`. Rent runs, mandates, fee settings, owner statements and invoices do not read RentalUnit. PM code is unchanged apart from `export` on `MONEY_EPSILON`. The PM fixture is append-only: 48 added lines, 0 removed.

**What ticking PM on a building does change:**
1. **Unit History.** It gains "attached to Property Management" events for the ticked units. That is new data, as intended.
2. **A later sale handover.** It is NOT refused `ALREADY_ATTACHED`. The pm target finds the open row and answers `outcome: "CONTINUED"` instead of `"ATTACHED"`, with `ref` set to the tick's row.
3. **Joint buyers.** The existing D5 listener runs on every handover, whatever the target. It now refuses `JOINT_OWNERSHIP_WHILE_IN_PM` for any ticked unit, with no lease and no mandate needed. Before the tick, those units passed. No builder report mentions this. It bears directly on the walkthrough if any of the four buyers buys jointly. **See F4.**
4. **Back-dated handovers.** After `endPmBuilding` closes a RentalUnit at T, a handover with a transfer date before T is refused `ATTACH_INSIDE_PAST_PERIOD` by the core rule.
5. **Ending detaches more than the tick attached.** Ending detaches EVERY open RentalUnit of the building's live units, including units that entered PM by a handover before or outside the tick (:246-257). Sales does the same with inventory items (:215-219). Defensible as "the building leaves", but it should be stated. **See F8.**

**Sales.** A bulk `attachInventoryItem` on ten units, followed by per-unit handovers that close the items, is consistent. The end skips units with no open item (:216), and `unitCount` still counts the sold units, because their items overlap the period. The default tick also re-inventories flats already sold (any unit with no open item). The double-sale check catches a real resale at closing, so I note it only.

**Assoc.** `changeMembership` writes no Unit Event itself. Events come from core `attachUnitRole`, the same as on the per-unit route.

## 6. `GET /buildings/:buildingId/businesses`

**At Current Use `none`, no module data is reached.**
- `core/building-businesses.ts:60-62`: when `use === "none"`, `periods = []` and `source.periods` is NEVER called. Only the catalogue name and `use` are returned.
- `use` comes from `checkModuleAccess(..., "read")` (`platform/access/module-use.ts`), which runs the same layers 0-3 as `requireModule` on a GET. Every refusal folds to `none`.
- At `read_only` the reader is called, which ADR-008 permits.
- PM is always called (ADR-027).
- The route mount (`routes/admin/index.ts:150`) shadows no existing building route.

**The composition is legal by the existing rules.**
- The core file and its controller import only core.
- `module-use.ts` imports only platform.
- The meeting point is `routes/admin/building/BuildingBusinesses.Routes.ts`. It imports three module readers plus the platform catalogue and `moduleUseFor`, and names no Prisma delegate.

It is legal because `src/routes/**` is CODE_UNCHECKED_GLOBS (ADR-041(k)), the same tolerated mechanism `UnitHandover.Routes.ts` and `Sales.Routes.ts` use. The architecture test therefore cannot see what this file imports. That is the documented loophole, and P1-T1 closes it. It hides nothing extra here. The route is correctly excluded from the PM characterisation (`NOT_PM`) and listed in the module-switch importer list.

A note for the owner, not a ledger finding: "shown LOCKED" on the building page is the locked-module design that ADR-008's Brief 13 amendment held back until the owner approves it.

## 7. The building-level title chain and the double-sale check

`building-title-chain.service.ts` is a loop over the existing `createTitleChain`, `addTitleLink` and `addTitleEvidence`. A new Person is created once (:44-48) and then named by id. `double-sale.ts` gained only `export` on `isCleared`.

The check is not weakened. Naming one Person row makes a shared-owner match certain (`sameHuman` by id) where ten copies would have matched loosely by name.

What a sale of flat 1 does when flats 2-10 have identical chains, plot number and coordinates:

- **Not compared.** Coordinates, plot and address are never compared within one Building (`double-sale.ts:519,535`, R6-H-1, existing). The plot number or precise coordinates matter only to avoid NO_TITLE_CHAIN (`emptyChainReason`, :372-381; under N-1, coordinates count only if precise).
- **Compared.** Distinction stays null, so SHARED_PRIOR_OWNER (:602-638) runs on every link pair, with three exceptions:
  - pairs where both links are sequence 1 (:605, "the developer");
  - the Company's own Person (`isCompanySelf`, :604);
  - links written by a system sale (:606).

So:
- **The seller is owner 1 on the chain, or the Company's own Person.** No match. Each closing relinquishes the seller's link and appends the buyer as a system-written link (`title-chain.service.ts`, `recordSaleOnTitleChain`). Those links are skipped. Every later flat also closes clean, so the walkthrough closes.
- **The chain records an earlier owner and the seller sits at sequence 2 or later and is not the Company's own Person.** For example: "original owner, then the seller".
  - Flat 1 is HELD with nine SHARED_PRIOR_OWNER matches: the same Person, identical `acquiredOn`, which falls inside `datesClose` (:615-619). If `acquiredOn` was left empty, flat 1 alone passes.
  - Once flat 1 closes, the seller's link on flat 1 is relinquished. From then on, every later flat matches every sold sibling "whatever the dates" (`gaveUp`, :618).
  - The walkthrough CAN close, but only after up to ten attributed hold clearances. Each must be made by a user who neither raised nor worked on that deal (`assertMayClear`, :864-887).

## 8. Anything not what its commit says

Every commit touches only the files its message names. e36e4b4 is the association service only. 0a38c44 is append-only on the fixture. The small mismatches:
- the comment calling `stateChangedAt` "the business date" (F2);
- the assoc tick docstring's "before writing anything" (section 3);
- the assoc controller's transactions running on the 5 s default where sales and PM use 30-60 s bulk options. A large building may time out.

---

## Findings

| # | Sev | Finding | Fix | When |
|---|---|---|---|---|
| F1 | High | Two concurrent ticks on one building both commit (section 4). The result is duplicate open per-unit rows, permanent duplicate Unit Events, and on the assoc new-association path two Associations claiming the same units, each able to levy them. | Make the second tick abort. Add `openSlot String` to the three attachment tables: `"OPEN"` on create, set to the row's own id in the same update that sets `effectiveTo`. Add `@@unique([companyId, buildingId, openSlot])`. This is Prisma-native, so no partial filter is needed. The second transaction's insert conflicts and its per-unit writes roll back. Alternatively, a partial unique index through `src/lib/partial-unique-indexes.ts`, proved on mongod. | Before landing |
| F2 | Medium | `soldTotalMinor` misses a deal closed on the end day or after a back-dated end, compares an instant with UTC day keys, and drops soft-deleted flats (section 1a). | Count a deal by the business day of `stateChangedAt` in the Company time zone. In `endSalesBuilding`, refuse an end dated on or before the business day of any CLOSED deal closing on the building's units since the period began (or define the end day as inclusive for closings). Read the units including deleted ones (`buildingId` without `isDeleted`). Fix the comment at :250. | Before landing |
| F3 | Medium | The PATCH overwrites `costMinor`, `askingPriceMinor` and `currency` (and the assoc bylaws, voting rule and quorum) in place, and the audit stores only `newData`. The shown cost has no history. `currency` may also be any 3-letter code, against ADR-010's one currency per Company. | Pass `oldData` (the open row before the update) to both audit calls. Refuse a `currency` different from the Company's on attach and PATCH. | Before landing (cheap) |
| F4 | Medium | A PM tick makes the existing D5 rule bite: joint-buyer handovers are refused `JOINT_OWNERSHIP_WHILE_IN_PM` for every ticked unit, and the handover outcome becomes CONTINUED (section 5). No code is wrong; the behaviour change comes from new data. | Tell the owner and the walkthrough. The web should not default to ticking every unit. Record it in the run-book. | Name |
| F5 | Medium | The assoc end lets through owner credit (unapplied payments) that will be stranded once the schedule is closed. The reconciliation test reads the latest by `createdAt`, not "no unresolved MISMATCH". An association never reconciled passes. | Refuse while owner credit > 0. Use the unresolved-MISMATCH list (`reconciliation.service.ts:262`). Consider requiring a MATCHED reconciliation through `to` when levies exist. | Name |
| F6 | Low | The assoc end fails with a 500, permanently, when a soft-deleted unit is still attached (`UnitNotFoundError` from `assertUnit`, not mapped). A levy that will never be paid also blocks the end forever, because no levy write-off exists. | Map the error to a 409 naming the unit, and decide how a deleted member unit is detached. Name the levy write-off gap. | Name |
| F7 | Medium | The PM end test reads money per Owner, not per Unit. It wrongly blocks on balances earned in other buildings. It wrongly passes negative balances and unpaid Management Charges, co-owners other than the one with the latest Ownership, and deposits still held on ended leases (section 1c). | Use the ledger's `unitId` (sum of the Owner Ledger lines for the unit), every active Ownership, unpaid OwnerInvoice lines for the unit, and `securityDepositHeld > MONEY_EPSILON` for any lease of the unit. | Name (owner's question) |
| F8 | Low | Ending PM or sales detaches every open per-unit row of the building's live units, including units that entered by a handover or a per-unit attach outside the tick. Deleted units' rows are left open. | Document it, or limit the detach to units whose row overlaps the period. Decide what happens to deleted units. | Name |
| F9 | Low | The assoc tick docstring overclaims "refuses before writing anything". The assoc transactions use the 5 s default. Committee or shared-part terms can start before the attachment, or outlive its end when created with a future `effectiveTo`. | Correct the docstring. Use bulk transaction options. Clamp child terms to the attachment's period. | Name |

## Before landing / named

- **Must change before landing:** F1 (the concurrency guard on the three attachment tables), F2 (the sold total by business day, the end-day and back-dated-end refusal, deleted units included) and F3 (`oldData` on the PATCH audits; currency fixed to the Company's).
- **Named and left:** F4 (tell the owner before the walkthrough), F5, F6, F7, F8 and F9.

---

## Re-look @ fac1d3e (fixes for F1, F2, F3)

Read-only. I read `git diff 0a38c44..origin/spike/b16-int4` (8 commits, 23 files) and the tip files. Nothing was run. I relied on the orchestrator's gate results for fac1d3e.

### Verdict: ACCEPTED WITH FINDINGS. F1, F2 and F3 are closed. It may land.

The two new findings below are low and can be named.

### F1: closed

**The guard.** `openSlot String` and `@@unique([companyId, buildingId, openSlot])` are on all three models (`prisma/schema.prisma`, PmBuildingAttachment, SalesBuildingAttachment, AssocBuildingAttachment). The assoc index has no `associationId`, so it allows one Association at a time per Building.

**The open and close writes.**
- Create writes `openSlot: OPEN_SLOT` ("OPEN"). See `pm/building-attachment.service.ts:49`, `sales/building-attachment.service.ts:78` and `assoc/building-attachment.service.ts:115`.
- Close writes `openSlot: id` in the same `update` as `effectiveTo` (pm :58, sales :98, assoc :132).
- So one open row fits per Building and any number of closed rows fit. No partial filter is needed.

**The period row is now the first write in all three bulk functions.**
- **Sales.** `attachSalesBuilding` does only reads (building, units, `UNIT_NOT_IN_BUILDING`) before `openSalesBuildingAttachment`. Its per-unit `attachInventoryItem` calls and their Unit Events come after.
- **PM.** `attachPmBuilding` reads `unitsNamedInBuilding` and `unitsWithOpenRentalUnit` before `openPmBuildingAttachment`. The `attachRentalUnit` calls come after.
- **Assoc, by reading.** Every check before :318 is a read:
  - building and period rules;
  - `unitsOfBuilding` and the foreign-unit check;
  - Persons and the bylaws Document;
  - the existing Association and its open AssocUnits.

  On the new-association path, the id is only chosen in memory (`new ObjectId().toHexString()`). `openAssocBuildingAttachment` is the first write. Then come `createAssociation({ id })`, which writes the Association, its AssocUnits, their Unit Events and the quotas, then the children, then `changeMembership` on the existing-association path. So when the index refuses the loser's insert, the loser has written nothing, and the rollback leaves no Association, AssocUnit, quota or Unit Event behind.

  There is no real-mongod concurrency test for assoc, but the ordering is right. A real-mongod run would still be worth adding because it costs little.

**`createAssociation({ id? })` cannot be reached from an existing route** (`assoc/association.service.ts:106-120`).
- Its only other caller, `AssociationController.ts:63`, spreads `associationCreateSchema` output. That is a non-strict `z.object` with no `id` key, so Zod strips any `id` sent.
- The handover target never calls `createAssociation`.
- With `id` undefined, the spread `...(input.id ? { id } : {})` adds nothing, so every existing path is byte-identical.

**The P2034 mapping is slightly too wide (N1, Low).** `isOpenSlotConflict` (`core/building-roles.ts`) wraps only the period-row insert (`core/building-role.service.ts`, the `attachBuildingRole` try/catch). Because that insert is the transaction's first write, it cannot carry a conflict from another write in the same transaction, so it does not swallow one. But it answers ALREADY_ATTACHED to two things that are not "already attached":
- (a) Any P2034 or message labelled `TransientTransactionError` on that insert. That includes transient aborts with nothing to do with the slot, such as a primary step-down or a lock timeout.
- (b) The case where the winning transaction later aborts, for example on `changeMembership`'s quota refusal. Then no open row exists, and a retry would have succeeded.

Both are retryable conflicts reported as a business refusal. The fix: keep the P2002/E11000-naming-`openSlot` match as ALREADY_ATTACHED. On P2034 or a transient label, either retry the transaction once (the existing `isRetryableWriteConflict` pattern) or answer a distinct retryable 409. Nothing is corrupted either way, so this can be named.

### F2: closed

**The closing's business day** (`sales/building-attachment.service.ts`, `closingsOnUnits`). It is `businessDateOf(stateChangedAt, companyTimeZone(...))`, a UTC-midnight date label of the business day in the Company's zone. That is the same form as `effectiveFrom`, so the comparison is like for like. `businessDateOf` lives in `utils/business-timezone.ts:101-104`.

**The read** (`readSalesBuildingPeriods`).
- A closing counts in a period when `from <= closedOn <= to`, so the end day is inclusive.
- Periods are read oldest first, and the `counted` set takes each deal once. A same-day tie between a period that ended and one that began on that day goes to the period that ended.
- The units are `everyUnitOfBuilding`, which has no `isDeleted` filter, so deleted flats count. `unitCount` is now inventory overlap plus units sold in the period, so sold and deleted units are included.

**Double counting or missing across an ended period and a later one.**
- No double count: the set guarantees it.
- A closing in a gap between periods (after one ends, before the next begins) is counted nowhere. That is correct: the building was not in sales that day.
- A closing dated before the period began is not the period's sale, and is not counted.

**`END_BEFORE_LAST_CLOSING`.** It refuses `to < last closedOn` among closings on or after the period's start. **I agree with "before", not "on or before".** My original text offered two alternatives: refuse an end on or before the last closing, or make the end day inclusive for closings. The builder took the second, and with an inclusive end day an end ON the closing day is exactly the "close the last flat today, end today" case that must be allowed. Refusing it would contradict the counting rule.

One residual is stated in the code: inventory items still end half-open at `to`, while closings count on `to`. The two rules are deliberately different, and that is documented.

### F3: closed

- **Sales.** `updateSalesBuildingAttachment` returns `{ before: open, attachment }`. The controller passes `before` as `oldData` (`sales.controller.ts`, `updateBuildingAttachment`; the audit helper's `oldData`).
- **Assoc.** The controller reads the open row in the same transaction before the update, and audits it as `oldData` (`BuildingAttachmentController.ts`, `updateBuildingAttachmentHandler`).
- **Currency.** `currency` is gone from `buildingAttachmentFields`. The PATCH schema is `.strict()`, so a PATCH sending `currency` is a 400. The tick takes `company.currency`. `SalesBuildingPatch` no longer has `currency`.
- **N2 below.** The tick schema is not strict, so a tick sending `currency: "EUR"` is silently ignored and the Company's currency is stored. That is harmless, but the web gets no signal. Consider `.strict()` on `buildingAttachSchema` too.

### New findings from the fixes

| # | Sev | Finding | Fix | When |
|---|---|---|---|---|
| N1 | Low | P2034 or a transient label on the period-row insert is answered ALREADY_ATTACHED. That includes unrelated transient aborts, and a winner that later rolled back. Both are retryable conflicts reported as a refusal. | Map only the P2002/E11000-on-`openSlot` match to ALREADY_ATTACHED. Retry once on P2034 or a transient label, or answer a retryable 409 with its own code. | Name |
| N2 | Low | `openSlot` is a required String with a unique index. Any database holding rows written at 0a38c44 or earlier (a demo seed) has rows without the field. Prisma reads of a required field then fail, and the index build sees duplicate nulls when one Building has more than one such row. The tick schema also silently strips a sent `currency`. | Reseed, or backfill `openSlot` ("OPEN" if open, else the id) before `db push`, and say so in the run-book. Make `buildingAttachSchema` strict, or name it. | Name |

**Landing.** F1, F2 and F3 are closed. Nothing new blocks. F4 to F9, N1 and N2 stay named. F4, the joint-buyer refusal on ticked PM units, should still go to the owner before the walkthrough.
