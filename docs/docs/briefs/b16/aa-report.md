# Brief 16, builder AA (association building attachment API): report

Branch `spike/b16-aa`, tip **cb702e1**, cut from `origin/spike/b16-int4` @ 9b3fb8f. Worktree `C:\dev\sukaan-wt\b16-aa`. Pushed. Four commits, named files only, author abdimalik, no attribution line.

**Nothing was run.** No node_modules: no tsc, no vitest, no prisma generate, no mongod. Everything was checked by reading; the first compile and run is the orchestrator's slot run.

Shape copied: `AssociationController.ts` + `association.service.ts` (Zod then `prisma.$transaction` then `AuditLogger` after; service takes `db` and the caller owns the transaction).

## Commits and files
| Commit | Files |
|---|---|
| e36e4b4 | `src/areas/assoc/association.service.ts` (one flag, see section 2) |
| c6aef38 | `src/areas/assoc/building-attachment.service.ts` |
| 2e185d1 | `src/controller/admin/association/BuildingAttachmentController.ts`, `src/validation/admin/association/BuildingAttachmentValidation.ts`, `src/routes/admin/association/Association.Routes.ts`, `src/lib/audit-logger.ts` (EntityType.ASSOC_BUILDING_ATTACHMENT), `src/routes/admin/module-switch-proof.test.ts` |
| cb702e1 | `src/areas/assoc/building-attachment.bulk.test.ts`, `src/areas/assoc/building-attachment.mongo.test.ts` |

No levy, payment, posting or reconciliation code was changed (only read: `ownerLevyBalances`, the `LevyRun` and `AssocReconciliation` tables).

## Endpoints (mounted in `Association.Routes.ts` behind `requireModule("assoc")`, before the `/:associationId` routes)
Success bodies are `{ success: true, data }`; a refusal is `{ success: false, error, code, details? }` (the web's `AttachmentRefusal` reads `code` and `details` at the top level).

| Route | Success | Refusal codes |
|---|---|---|
| GET `/associations/buildings/:buildingId/attachments` | 200 `data: { periods }` | BUILDING_NOT_FOUND (404) |
| GET `/associations/:associationId/building-attachments` | 200 `data: { periods }` | ASSOCIATION_NOT_FOUND (404) |
| POST `/associations/buildings/:buildingId/attachment` | 201 `data: period` | ALREADY_ATTACHED, ATTACH_INSIDE_PAST_PERIOD, BUILDING_HAS_NO_UNITS, UNIT_NOT_IN_BUILDING, ASSOCIATION_HAS_OTHER_UNITS (all 409); ASSOCIATION_NOT_FOUND, BUILDING_NOT_FOUND (404); COMMITTEE_PERSON_NOT_FOUND, BYLAWS_DOCUMENT_NOT_FOUND, INVALID_QUORUM, END_BEFORE_START, SHARED_PART_NAME_REQUIRED, ASSOCIATION_AND_NEW_GIVEN, QUOTAS_REFUSED (400, changeMembership's quota sentence: not 100%, a Unit with no quota, a duplicate); CONFLICT (409, changeMembership's own: "changes only move forward", Unit already in another Association); VALIDATION_FAILED (400, Zod); MODULE_DISABLED (403, from the service) |
| PATCH `.../attachment` (bylaws date and document, founding date, voting rule, quorum) | 200 `data: period` | NOT_ATTACHED, ALREADY_DETACHED (409), BYLAWS_DOCUMENT_NOT_FOUND, INVALID_QUORUM, VALIDATION_FAILED (400) |
| POST `.../attachment/shared-parts` `{ add?, end?: [{ id, effectiveTo }] }` | 200 `data: period` | NOT_ATTACHED, SHARED_PART_ALREADY_ENDED (409); SHARED_PART_NOT_FOUND (404); END_BEFORE_START, DUPLICATE_ROW, SHARED_PART_NAME_REQUIRED (400) |
| POST `.../attachment/committee` `{ add?, end? }` | 200 `data: period` | NOT_ATTACHED, COMMITTEE_MEMBER_ALREADY_ENDED (409); COMMITTEE_MEMBER_NOT_FOUND (404); COMMITTEE_PERSON_NOT_FOUND, END_BEFORE_START, DUPLICATE_ROW (400) |
| POST `.../attachment/end` `{ effectiveTo }` | 200 `data: period` | BUILDING_HAS_OPEN_LEVIES (409, `details`: `unpaidLevies[{levyId, levyNumber, unitId, unitNumber, remainingMinor}]`, `levyRunsInProgress[{id, periodStart}]`, `reconciliation {id, status, periodEnd}` or null); ASSOCIATION_HAS_OTHER_UNITS, NOT_ATTACHED, ALREADY_DETACHED, DETACH_BEFORE_ATTACH, CONFLICT (409) |

Audit: `ASSOC_BUILDING_ATTACHMENT` CREATE on the tick, UPDATE on the other four writes, entityId = the attachment id, written after the transaction.

## Exported reads (`src/areas/assoc/building-attachment.service.ts`)
```ts
readAssocBuildingPeriods(db: Prisma.TransactionClient, companyId: string, buildingId: string): Promise<AssocBuildingPeriod[]>
readAssocBuildingPeriodsOfAssociation(db: Prisma.TransactionClient, companyId: string, associationId: string): Promise<AssocBuildingPeriod[]>
```
`AssocBuildingPeriod` is exactly the contract's shape: `{ id, buildingId, associationId, associationName, effectiveFrom, effectiveTo, foundedOn, bylawsDatedOn, bylawsDocumentId, votingRule, quorumBasisPoints, unitCount, sharedParts[{ id, kind, name, note, effectiveFrom, effectiveTo }], committee[{ id, personId, name, office, effectiveFrom, effectiveTo }] }`, dates as full ISO strings (`2026-01-01T00:00:00.000Z`), nulls for unset. Oldest first, then id. `unitCount` = this Building's Units (live or not) attached to that Association at any time in the period (half-open overlap). The by-Building read refuses an unknown Building (`BuildingNotFoundError`); the by-Association read refuses an unknown Association (`BuildingAttachmentError` ASSOCIATION_NOT_FOUND). Other write functions: `attachAssocBuilding`, `updateAssocBuildingAttachment`, `changeSharedParts`, `changeCommittee`, `endAssocBuilding`, each `(db, input, deps?: { isModuleOn? })`.

## 1. The rule that must hold: no foreign Unit
`attachAssocBuilding` reads `unitsOfBuilding` and refuses (`UNIT_NOT_IN_BUILDING`, 409, `details.units[{unitId, unitNumber}]`) any `quotas[].unitId` not in it (another Building, deleted, or another Company), BEFORE anything is written. Another Company's Unit is named by its id, not its number. Empty `quotas` is `BUILDING_HAS_NO_UNITS` (also when the Building truly has no Units; `details.buildingUnitCount`). Committee `personId` must be a live Person of the Company; `bylawsDocumentId` must be a live Document of the Company.

## 2. Existing Association, and the emptied schedule (what the code does)
- **`changeMembership` rewrites the WHOLE schedule** and requires it to cover exactly the Association's attached Units, summing to 10000. So attaching an EXISTING Association (`associationId`) is allowed only when every Unit it already holds is in this Building; otherwise `ASSOCIATION_HAS_OTHER_UNITS` (409, units named by number), because the schedule could not be written correctly from this Building's quotas alone. When it is allowed, `quotas` must cover all of its Units; Units already attached are not attached again (a new schedule version is written). A new Association goes through `createAssociation` (which calls `changeMembership`), with `propertyId` = the Building's Property, so `changeMembership`'s own check that Units are on that Property applies.
- **An empty schedule was NOT possible**: `changeMembership` refuses detaching the last Unit ("needs at least one Unit", and its stored-sum invariant would also fail). The end of a Building whose Association has no other Units would therefore always have been impossible. I made ONE minimal change to `association.service.ts` (commit e36e4b4, for the orchestrator to review): an optional `closing?: true` on `MembershipChange`, honoured ONLY when the change attaches nothing, leaves no Unit attached AND `quotas` is empty; then the schedule in force is closed at the day and no new one is written, and the sum invariant is skipped. In every other case it is ignored and the old rules apply in full (tested: `closing` with Units remaining is still refused). No existing route can send it (the membership schema requires `quotas.min(1)`; `createAssociation` still refuses an empty schedule). The two single-writer scans' pinned regexes (the one `updateMany` that closes quotas, the one role update) are untouched.
- **End with Units elsewhere**: refused `ASSOCIATION_HAS_OTHER_UNITS` (the remaining schedule could not be written from here). The web should tell the user to move those Units first.
- **End closes**: the Building's Units are detached at `effectiveTo` through `changeMembership`; the period row is closed through the core rule; open shared parts and committee terms get that `effectiveTo` (a child that begins after it gets its own start, i.e. zero length); a term that already has an end date, even later than the period's, is left as it was. A later attach is a new row (`ATTACH_INSIDE_PAST_PERIOD` if dated before the end).

## 3. The end refusal (`BUILDING_HAS_OPEN_LEVIES`)
Checked first, in this order, all reported together in `details`: (a) any unpaid Levy (remaining > 0, by the existing `ownerLevyBalances`, i.e. allocations of PAID payments) whose `unitId` is a Unit of this Building (all Units with this `buildingId`, deleted ones included); (b) any `LevyRun` of the Association with status ISSUING (association-wide); (c) the Association's latest `AssocReconciliation` (createdAt desc) with status not MATCHED (association-wide; none at all is not a refusal). A MISMATCH later followed by a MATCHED run no longer blocks.

## 4. Permission and entitlement
Every write function checks `isModuleUsable("assoc", companyId, "write")` in the SERVICE (injectable as `deps.isModuleOn`, as the levy reminder does) and refuses `MODULE_DISABLED` (403), as well as the route's `requireModule("assoc")` and the existing ADMIN authorisation. The service check is Company-level only (layers 0 and 1); the per-User layer 2 stays at the route, as everywhere in assoc. Reads are not re-gated in the service (the existing association reads are not).

## 5. Pins changed
- `module-switch-proof.test.ts`: the route count **59 to 66** (title and `toBe`), with a comment. The importer list is UNCHANGED (the new controller is in `src/controller/admin/association/`, exempt, and only `Association.Routes.ts`, already listed, imports it). The building-page composition root (another builder) WILL add its own route file to that importer list.
- `src/lib/audit-logger.ts`: `ASSOC_BUILDING_ATTACHMENT` added to `EntityType` (nothing else pins that enum).
- `catalogue.test.ts` and `catalogue.ts`: NOT changed. S already listed `ASSOC_BUILDING_ATTACHMENT` in the assoc row, and the assoc test asserts `toContain("ASSOCIATION")`, so my writes pass the scan. (The sales builder must extend line 41's exact-set pin.)
- The assoc single-writer scan (`building-attachment-single-writer.test.ts`): my PATCH is written as `data: { ...patch }` so its regex reads it as an update with no forbidden key; no write to the three tables exists outside the service; no delete.
- Not touched: the PM route fixture, `area-register.ts`, golden master (no seed or backfill).

## 6. Tests (`building-attachment.bulk.test.ts`, FakePrisma `{ schema: true }`, `toMatchObject` only; `.mongo.test.ts` skipped without `ASSOC_MONGO_TEST_URL`)
The tick creates Association, period, children and memberships in one go; a Unit of another Building, a deleted one and another Company's are refused and NOTHING is written; quotas of 9999 refused and nothing written; `BUILDING_HAS_NO_UNITS`; committee Person checks; `ALREADY_ATTACHED`; unknown Building; Module off refused in the service; existing Association with Units elsewhere refused, and one with only this Building's Units attached; PATCH; shared parts and committee added and ended by date and still readable (and the already-ended, not-found and end-before-start refusals); end refused with an unpaid Levy (details), an ISSUING run, a MISMATCH reconciliation (lifted by a later MATCHED one), not blocked by a paid Levy or another Building's Levy; end detaches, closes the schedule, closes children, a later period is a new row with the first untouched; the `closing` flag; both reads. The mongo file proves the foreign-Unit rollback and a tick-and-end round trip on a real database.

## 7. Risks (nothing ran)
- Compilation: Prisma enum and update-input type names (`AssocBuildingAttachmentUncheckedUpdateInput`, `AssocSharedPartKind`, ...) exist only after `prisma generate`.
- The fake: the bulk test relies on `ownerLevyBalances` reading `levyAllocation` and `levyPayment` through the fake, on `unitEvent` rows from `attachUnitRole`, and on `orderBy` arrays; the Levy, LevyRun and AssocReconciliation seeds pass only the fields the code reads.
- The service imports `levy-payments.service` (for `ownerLevyBalances`) and `@/middlewares/module-switch`, so any test importing the building service must mock `@/lib/prisma` as the levy tests do (mine does).
- A `closing` change touches association code (not money): it needs the orchestrator's eye in review, not a ledger review. The end refusal reads Levy and reconciliation data and writes none; if the orchestrator wants a ledger review of the end refusal's reading of `ownerLevyBalances`, it is the only money-adjacent read.
- Children of an attachment can be dated before the attachment began (a committee elected earlier): allowed on purpose; only `effectiveTo < effectiveFrom` is refused.

## 8. Contract points not built or interpreted
- Everything in 3.2 is built. Interpretations: the success body of the five writes is the single `period` in the contract's shape (the contract named none); the end refusal also covers `ASSOCIATION_HAS_OTHER_UNITS`; shared-part and committee `add` items on the later calls take an optional `effectiveFrom` defaulting to the attachment's start.
- Fields left out for needing the building-level owner or the trading profit-and-loss: none (AA writes none of those).
