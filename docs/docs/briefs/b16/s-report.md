# Brief 16, builder S (schema): report

Branch `spike/b16-s`, tip **95f57cf**, cut from `origin/phase-0/boundaries` @ 04b582c. Worktree `C:\dev\sukaan-wt\b16-s`. Pushed. Four commits, named files only, author abdimalik, no attribution line.

**Nothing was run.** No node_modules: no `prisma generate`, no `prisma validate`, no tsc, no vitest, no mongod. Everything below was checked by reading. The orchestrator's slot run is the first time any of it compiles or executes.

## 1. What was built

| Commit | Files |
|---|---|
| e947054 | `prisma/schema.prisma` (the `// ----- brief 16 -----` block at the end), `src/architecture/area-register.ts` |
| d9e7bfb | `src/areas/core/building-roles.ts`, `building-role.service.ts`, and their two `.test.ts` |
| 0397db6 | `src/areas/{pm,sales,assoc}/building-attachment.service.ts` and a `.service.test.ts` beside each |
| 95f57cf | `src/areas/{pm,sales,assoc}/building-attachment-single-writer.test.ts`, `src/areas/platform/entitlements/catalogue.ts` |

### 1.1 Models (as the contract's table, field for field)

Common to all five: `id`, `companyId`, `effectiveFrom DateTime`, `effectiveTo DateTime?`, by-user pair, `createdAt`, `updatedAt`. No `@relation`, no `isDeleted`, no unique index, nothing added to `Building` or any other model.

| Model | Collection | Area | Own fields | Indexes |
|---|---|---|---|---|
| `PmBuildingAttachment` | `pm_building_attachments` | pm | `buildingId`; `attachedByUserId`/`detachedByUserId` | `[companyId, buildingId]`, `[buildingId, effectiveTo]` |
| `SalesBuildingAttachment` | `sales_building_attachments` | sales | `buildingId`, `sellMode SalesSellMode`, `capacity SalesCapacity`, `costMinor Int?`, `askingPriceMinor Int?`, `currency String`, `offerTerms?`, `description?`, `viewingArrangements?`; `...ByUserId` | same two |
| `AssocBuildingAttachment` | `assoc_building_attachments` | assoc | `associationId`, `buildingId`, `foundedOn?`, `bylawsDatedOn?`, `bylawsDocumentId String? @db.ObjectId`, `votingRule AssocVotingRule`, `quorumBasisPoints Int?`; `attachedById`/`detachedById` | the two, plus `[associationId, effectiveTo]` |
| `AssocSharedPart` | `assoc_shared_parts` | assoc | `attachmentId`, `associationId`, `buildingId`, `kind AssocSharedPartKind`, `name`, `note?`; `...ById` | `[companyId, buildingId]`, `[attachmentId, effectiveTo]`, `[associationId, effectiveTo]` |
| `AssocCommitteeMember` | `assoc_committee_members` | assoc | `attachmentId`, `associationId`, `personId`, `office AssocCommitteeOffice`; `...ById` | `[companyId]`, `[attachmentId, effectiveTo]`, `[associationId, effectiveTo]`, `[personId]` |

Enums (the contract gives values, not type names; the names are mine, prefixed by area like `SalesDealState` and `PmReservationState`): `SalesSellMode` (UNIT_BY_UNIT, WHOLE), `SalesCapacity` (PRINCIPAL, AGENT), `AssocVotingRule` (BY_QUOTA, ONE_PER_UNIT), `AssocSharedPartKind` (LIFT, STAIRS, ROOF, WATER_PUMP, GENERATOR, GUARD_HOUSE, GROUNDS, OTHER), `AssocCommitteeOffice` (CHAIR, TREASURER, SECRETARY, MEMBER).

Deviations from the contract, all small:
- `bylawsDocumentId` is `String? @db.ObjectId` (the contract wrote `String?`): it is a core Document id and every other link is an ObjectId scalar.
- `currency` is required on the sales row (as `Listing.currency`); the API's `currency?` must be defaulted by the sales builder before calling `openSalesBuildingAttachment`.
- The two child tables' indexes are my choice (the contract names none for them).
- No rename was needed: `attachmentId` and `bylawsDocumentId` both pass the implied-link rule (section 3).

### 1.2 Register

Five entries in a `// ----- brief 16 -----` block. Basis is "judgement: Brief 16 item 4 ..." on all five (no ADR names a building-level role; ADR-007 is the per-unit Mandate), with ADR-041(c), ADR-014, ADR-010 and ADR-003 cited where a field rests on them.

### 1.3 Catalogue

`assoc.auditEntityTypes` gains `ASSOC_BUILDING_ATTACHMENT`; `sales.auditEntityTypes` gains `SALES_BUILDING_ATTACHMENT`. Nothing writes either yet.

## 2. Exported signatures (the fixed base for the three service builders)

`Db` is `Prisma.TransactionClient` everywhere; the caller owns the transaction.

### `src/areas/core/building-roles.ts` (pure)
```ts
export { activePeriod, isActiveAt, openPeriod, type RolePeriod } from "@/areas/core/unit-roles"; // re-exported, not copied
export const BUILDING_ROLE_KINDS: { PM_BUILDING_ATTACHMENT, SALES_BUILDING_ATTACHMENT, ASSOC_BUILDING_ATTACHMENT } // each { module, label }
export type BuildingRoleKind = keyof typeof BUILDING_ROLE_KINDS;
export type BuildingRoleModule;                       // "pm" | "sales" | "assoc"
export type BuildingRoleRuleCode = UnitRoleRuleError["code"]; // ALREADY_ATTACHED | NOT_ATTACHED | ALREADY_DETACHED | DETACH_BEFORE_ATTACH | ATTACH_INSIDE_PAST_PERIOD
export class BuildingRoleRuleError extends Error { readonly code: BuildingRoleRuleCode }
export function toUtcDayKey(date: Date): Date;
export function assertMayAttach(kind: BuildingRoleKind, periods: readonly RolePeriod[], from: Date): void;
export function assertMayDetach<T extends RolePeriod>(kind: BuildingRoleKind, periods: readonly T[], to: Date): T;
```

### `src/areas/core/building-role.service.ts`
```ts
export type BuildingRoleTable<T extends RolePeriod> = { periods: () => Promise<T[]>; create: (effectiveFrom: Date) => Promise<T>; close: (id: string, effectiveTo: Date) => Promise<T> };
export class BuildingNotFoundError extends Error;      // name "BuildingNotFoundError", message "Building not found"
export type BuildingFacts = { id: string; name: string; propertyId: string | null };
export type BuildingUnit = { id: string; unitNumber: string };
export async function assertBuilding(db: Db, companyId: string, buildingId: string): Promise<BuildingFacts>;
export async function unitsOfBuilding(db: Db, companyId: string, buildingId: string): Promise<BuildingUnit[]>; // live Units, by unitNumber then id
export async function attachBuildingRole<T extends RolePeriod>(db: Db, args: { companyId: string; buildingId: string; kind: BuildingRoleKind; effectiveFrom: Date }, table: Pick<BuildingRoleTable<T>, "periods" | "create">): Promise<T>;
export async function detachBuildingRole<T extends RolePeriod>(db: Db, args: { companyId: string; buildingId: string; kind: BuildingRoleKind; effectiveTo: Date }, table: Pick<BuildingRoleTable<T>, "periods" | "close">): Promise<T>;
export { BuildingRoleRuleError };
```
Behaviour to rely on:
- attach and detach call `assertBuilding` first, take `toUtcDayKey` of the date, apply the rule, then call the module callback with the day key. **No Unit Event is written**, and there are no `authorisedByPersonId` / `context` arguments (they exist on the unit functions only to feed the Unit Event).
- `assertBuilding` returns the Building's `name` and `propertyId`, which the assoc builder needs for the default Association name and `Association.propertyId`.
- `unitsOfBuilding` does not check the Building. It is the list behind `UNIT_NOT_IN_BUILDING`: an id not in it is not in the Building (or is deleted, or another Company's). It returns `unitNumber` for the units that ARE in the Building; to name a unit that is NOT, the builder must read that Unit's number itself (in sales and assoc with an explicit `select`, the occupancy-boundary rule).

### `src/areas/pm/building-attachment.service.ts`
```ts
export type OpenPmBuildingAttachment = { companyId: string; buildingId: string; effectiveFrom: Date; byUserId?: string | null };
export type ClosePmBuildingAttachment = { companyId: string; buildingId: string; effectiveTo: Date; byUserId?: string | null };
export const listPmBuildingAttachmentPeriods: (db: Db, companyId: string, buildingId: string) => Promise<PmBuildingAttachment[]>; // effectiveFrom asc, id asc
export async function openPmBuildingAttachment(db: Db, args: OpenPmBuildingAttachment): Promise<PmBuildingAttachment>;
export async function closePmBuildingAttachment(db: Db, args: ClosePmBuildingAttachment): Promise<PmBuildingAttachment>;
```

### `src/areas/sales/building-attachment.service.ts`
```ts
export type OpenSalesBuildingAttachment = { companyId: string; buildingId: string; effectiveFrom: Date; sellMode: SalesSellMode; capacity: SalesCapacity; costMinor?: number | null; askingPriceMinor?: number | null; currency: string; offerTerms?: string | null; description?: string | null; viewingArrangements?: string | null; byUserId?: string | null };
export type CloseSalesBuildingAttachment = { companyId: string; buildingId: string; effectiveTo: Date; byUserId?: string | null };
export const listSalesBuildingAttachmentPeriods: (db: Db, companyId: string, buildingId: string) => Promise<SalesBuildingAttachment[]>;
export async function openSalesBuildingAttachment(db: Db, args: OpenSalesBuildingAttachment): Promise<SalesBuildingAttachment>;
export async function closeSalesBuildingAttachment(db: Db, args: CloseSalesBuildingAttachment): Promise<SalesBuildingAttachment>;
```

### `src/areas/assoc/building-attachment.service.ts`
```ts
export type OpenAssocBuildingAttachment = { companyId: string; buildingId: string; associationId: string; effectiveFrom: Date; foundedOn?: Date | null; bylawsDatedOn?: Date | null; bylawsDocumentId?: string | null; votingRule: AssocVotingRule; quorumBasisPoints?: number | null; byUserId?: string | null };
export type CloseAssocBuildingAttachment = { companyId: string; buildingId: string; effectiveTo: Date; byUserId?: string | null };
export const listAssocBuildingAttachmentPeriods: (db: Db, companyId: string, buildingId: string) => Promise<AssocBuildingAttachment[]>; // every Association's rows for the Building
export async function openAssocBuildingAttachment(db: Db, args: OpenAssocBuildingAttachment): Promise<AssocBuildingAttachment>;
export async function closeAssocBuildingAttachment(db: Db, args: CloseAssocBuildingAttachment): Promise<AssocBuildingAttachment>;
```

What the three files do NOT do (the next builders add it, in these same files, because the single-writer scans name them as the only writer):
- no per-unit bulk work, no routes, no Zod, no audit rows, no PATCH of the descriptive fields;
- no refusal beyond core's: `openAssocBuildingAttachment` does **not** check that the Association exists in the Company; the "by association" read (`GET /associations/:associationId/building-attachments`) has no function yet; shared parts and committee members have no functions yet; closing an assoc attachment does not close its children.
- pm and sales record `detachedByUserId` only when `byUserId` is given (as `rental-unit.service.ts` and `inventory-item.service.ts`); assoc writes `detachedById: byUserId ?? null` (as `association.service.ts`).

## 3. Architecture rules, read from `src/architecture/**`

1. **Register, both directions** (`schema-check.ts:108-127`, `architecture.test.ts:44-48`): five models, five entries, each `collection` equal to its `@@map`; `AREA_REGISTER.length === models.size` holds. None is a reserved placement.
2. **Collection prefix** (ADR-021): `pm_`, `sales_`, `assoc_` x3. No test enforces the prefix itself; the register comparison only checks that the name matches.
3. **Implied-link rule** (`schema-check.ts:83-92, 187-203`; a field ending in `Id`/`Ids` with `@db.ObjectId` resolves to the longest trailing run of camel-case words that names a model):
   - `buildingId` -> `Building` (core). pm, sales and assoc all read core: passes on all four models that carry it.
   - `associationId` -> `Association` (assoc). Only assoc models carry it: same area, passes. (It is deliberately absent from the pm and sales rows.)
   - `personId` -> `Person` (core), on `AssocCommitteeMember` (assoc): passes.
   - `attachmentId` -> tries `Attachment`; no such model, so it is an **unresolved id field**: recorded in `unresolvedIdFields`, which nothing asserts on, and not a link. Passes, no rename. (If a model named `Attachment` were ever added outside assoc, core or platform, these two fields would start to fail.)
   - `bylawsDocumentId` -> tries `BylawsDocument`, then `Document` (core). assoc reads core: passes, no rename.
   - `attachedByUserId` / `detachedByUserId` -> `User` (platform); pm and sales read platform: passes (as on `RentalUnit`).
   - `attachedById` / `detachedById` -> `AttachedBy`, `By`: no model, unresolved (as on `AssocUnit`).
   - `companyId` is the tenancy key and is skipped.
4. **Mirror snapshot**: no relation field anywhere in the block, so no core, platform or books model gains a mirror; `mirror-snapshot.json` is untouched.
5. **Code-area map**: every new file is under `src/areas/<area>/**` (first rule). No new file outside it, so no `r(...)` line and nothing for `unmapped-files.test.ts` (still 54).
6. **Code check** (`code-check.ts`): core's service touches only the `building` and `unit` delegates (core) and imports only core. Its object keys (`where`, `select`, `id`, `name`, `propertyId`, `unitNumber`) name no core mirror list. Each module file touches only its own delegate and imports only core.
7. **Occupancy boundary** (sales, assoc): the two module files never touch the `unit` or `ownership` delegate.
8. **`unit-building-assertion.test.ts`** scans tests too: no `building!`, `buildingId!` or `NonNullable<...building` in any new file.
9. **`architecture.test.ts:144-195`** (assoc reads only assoc, core, platform, books, kernel): the assoc file imports core only; the three assoc models' links are core or assoc.
10. **`module-switch-proof.test.ts`**: its delegate lists come from the register, so the new assoc and sales delegates are picked up; no file outside assoc and sales names them.
11. **`catalogue.test.ts`**: listing a type nobody writes yet is allowed (the test fails only on a written type that is not listed).

## 4. Risks I could not rule out by reading

- **Compilation.** Nothing was type-checked. The likeliest places: the inline `type` re-export in `building-roles.ts`; generic inference of `T` in the three module files (same shape as `rental-unit.service.ts`, which compiles); the Prisma enum type names, which exist only after `prisma generate`.
- **`FakePrisma({ schema: true })`** in the five new service tests: they follow `sales.service.test.ts` (seed, `runner.$transaction`, `fake.direct`, `fake.all`), but I could not confirm the fake handles the new models' enum fields and `select` on `building` without running it.
- **The single-writer regexes** were traced by hand against the three service files, not executed. They are written to keep passing when the builders add a PATCH update or child-table writes to the same file, but they will fail (as intended) if a builder writes any of the five tables from a controller, a route, or a seed script: `scripts/**` is scanned, so the demo seed (ruling D2) must write through the services.
- **Golden master.** No row is written, so no label shifts. `prisma db push` will create five empty collections with their indexes; Brief 14 D added three collections the same way and the line stayed 28/31, so I expect no change, but I did not read how `manifest.json` treats empty collections.
- **The existing index convention.** `openPeriod` treats null and unset `effectiveTo` alike in memory; the list queries return every row, so no query depends on the null-or-unset Mongo trap. A builder who adds an "open row" query must use `OR: [{ effectiveTo: null }, { effectiveTo: { isSet: false } }]`.

## 5. Where my own rules and the contract disagree (for the orchestrator and the owner)

- **"One active role per unit per module, enforced by a partial unique index, not by application code" (my standing rule; ADR-001: "never by application code alone").** The contract says no unique index, because the per-unit tables have none, and I built it that way. So "one open attachment per Building per business" is a read-then-write check inside the caller's transaction, with no database guard: two concurrent attaches of one Building can both commit. This is the same gap the per-unit tables already have (map 1.6). Closing it is a deliberate addition (an entry in `src/lib/partial-unique-indexes.ts` with the createdAt cutoff, or a raw index like `mandate-index.ts`) that needs a live mongod to prove, including whether a partial filter can express "effectiveTo null or unset". I did not add it; it should be a named follow-up, not forgotten.
- **"Every migration is reversible and tested in both directions."** There is no data migration here: no backfill (ruling D2), no change to any existing collection. Up is `prisma db push` (five empty collections and their indexes); down is dropping those five collections. This matches how Brief 8 F and Brief 14 D added collections (up/down script pairs exist only for backfills). Neither direction was run: I have no slot.
- **ADRs.** I read CONTEXT.md and ADR-001 to 029 in part (the output was truncated at the tool limit) and ADR-001, 007, 012, 014, 020, 021, 041 and 044 in full. I did not read ADR-030 to 040, 042, 043, 045 to 049, RUN-DECISIONS.md or ALL-QUESTIONS-CLOSED.md beyond a search for "building".

## 6. What the contract got wrong, or left open

1. **"Reuse the existing period rules by import where they are already generic."** Only `RolePeriod`, `isActiveAt`, `activePeriod` and `openPeriod` are generic. `assertMayAttach` / `assertMayDetach` take a `UnitRoleKind` (a closed list that is also the Unit Event vocabulary) and say "this unit", so they are written again in `building-roles.ts` with the same codes. `unit-roles.ts` is untouched.
2. **"Dates are UTC-midnight day keys (as assoc's `toUtcDay`)."** `toUtcDay` lives in assoc, which pm and sales may not import. Core now has `toUtcDayKey` and applies it inside attach and detach, so the three businesses cannot differ. Note the handover's standing item: RUN-DECISIONS E-6 ("periods are whole UTC days") was overridden by the timezone landing. A `YYYY-MM-DD` body parsed as UTC midnight is unaffected, but a controller that defaults to `new Date()` will store the UTC day, not the Company's business day.
3. **Section 2 lists `assertBuilding` and `unitsOfBuilding` but not the `UNIT_NOT_IN_BUILDING` check itself**, which section 1 makes law for all three businesses. Three builders will each write it. A single core helper would be the better home; I did not add one because it was outside my list.
4. **Audit entity types.** The assoc controller writes audit rows through `AuditLogger` with the `EntityType` enum in `src/lib/audit-logger.ts` (kernel). `ASSOC_BUILDING_ATTACHMENT` is not in that enum; the assoc builder must either add it there or use `createAuditLog` with the string. `catalogue.test.ts:41` pins the exact set of sales types WRITTEN (`SALES_INVENTORY_ITEM`, `SALES_LISTING`): the sales builder must extend that line when the first `SALES_BUILDING_ATTACHMENT` row is written.
5. **`module-switch-proof.test.ts` pins 59 assoc and sales routes and the exact list of files that import assoc or sales code.** Every new route file in section 3 of the contract, and the building-page composition root, changes both pins. The contract does not mention it.
6. **`AssocCommitteeMember` has no `buildingId`** in the contract (the shared part has one). I followed the contract; the committee is reached through `attachmentId`.
7. **Fields of the brief left out because they need the building-level owner or the trading profit-and-loss:** none in the schema. Per the contract, there is no owner field on any attachment, no company-owned flag, and `costMinor` posts nothing.

---

# Review fixes (ledger review of `spike/b16-int4` @ 0a38c44: F1, F2, F3)

Branch `spike/b16-fix`, tip **f5ac044**, cut from `origin/spike/b16-int4` @ 0a38c44, pushed. Worktree `C:\dev\sukaan-wt\b16-s`. Seven commits, tests first each time, named files only, author abdimalik, no attribution line. F4 to F9 are untouched.

**Nothing was run.** No node_modules: no `prisma generate`, tsc, vitest or mongod. Every test below is unexecuted, and the schema change was checked by reading only.

| Commit | What |
|---|---|
| 58258c3 | F1 tests: core guard, three module guard tests, two real-mongod concurrent tests (sales, pm) |
| 23e4cd3 | F1 fix |
| 203b79b | F2 tests |
| 26b0af1 | F2 fix |
| 786a728 | F3 tests (sales, through the real handlers) |
| 41aacdf | F3 tests (association PATCH) |
| f5ac044 | F3 fix |

## F1: one open attachment per Building per business, held by the database

**Schema** (`prisma/schema.prisma`, the brief 16 block). `PmBuildingAttachment`, `SalesBuildingAttachment` and `AssocBuildingAttachment` each gain a required `openSlot String` and `@@unique([companyId, buildingId, openSlot])`. For assoc the unique has no `associationId`: one Association at a time per Building. The block comment and each field comment say the field exists only for the index and is never read as data.

**Core** (`src/areas/core/building-roles.ts`, `building-role.service.ts`). New exports: `OPEN_SLOT = "OPEN"`, `alreadyAttached(kind)`, `isOpenSlotConflict(err)`. `attachBuildingRole` now catches a failed `table.create` and, when `isOpenSlotConflict` says so, throws the rule's own `BuildingRoleRuleError("ALREADY_ATTACHED")`. All three controllers already answer that class with 409, so no controller changed for F1. The mapping is in one place rather than three.

`isOpenSlotConflict` is true for: Prisma P2002 naming `openSlot` (in `meta.target` or the message), a raw E11000 naming it, and a write conflict (P2034, or the driver's WriteConflict text). The write conflict is included on purpose: see "what I could not prove" below.

**Services.** Each `open…Attachment` writes `openSlot: OPEN_SLOT`; each `close…Attachment` writes `openSlot: id` in the same update that sets `effectiveTo`. The three single-writer scans pin both writes and that `openSlot:` appears exactly twice in each service.

**The period row is the first write of the tick:**
- `attachPmBuilding` and `attachSalesBuilding`: already so (only reads precede it). Unchanged.
- `attachAssocBuilding`: it was NOT so on the new-association path (`createAssociation`, which also writes the memberships and quotas, ran first). Now the id of the new Association is chosen up front (`new ObjectId().toHexString()`, as `stock.service.ts:75` does), the period row is written naming it, and `createAssociation` is then given that id.
- **This needed a second small change to existing association code:** `createAssociation` (`src/areas/assoc/association.service.ts`) takes an optional `id`. Every existing caller leaves it out and behaves as before. The HTTP create cannot pass one: `associationCreateSchema` is a non-strict `z.object` with no `id` key, so zod strips it. It should still get the ledger reviewer's eye, as e36e4b4 did.

**Does `FakePrisma({schema:true})` enforce `@@unique`?** Yes (`src/test-support/fake-prisma.ts:516-528`): P2002 with `meta.target` `<Model>_<fields>_key`, when every field of the index is set. So the fake-based tests exercise the index, and existing fake tests that open, close and reopen still fit (a closed row holds its own id). The fake's `seed` does not enforce it, and no test seeds these three tables directly.

**Is the `@@unique` created by `prisma db push`?** By reading, yes: it is how every other schema unique gets there (`scripts/deploy.sh:35`, the golden master's `scripts/golden-master/local-mongo.ts:122`, and five mongo suites including `reservation.service.mongo.test.ts` and `bulk-invoice-m14.mongo.test.ts`). Three things to know:
- The two EXISTING b16 mongo tests (`sales/building-attachment.mongo.test.ts`, `assoc/building-attachment.mongo.test.ts`) do NOT run `db push`: they create their collections by hand, so they run without the index. By reading they still pass (the services write `openSlot`), but they prove nothing about the guard.
- My two new mongo tests DO run `db push` in `beforeAll`, and their first case asserts the index exists by name with the right key and `unique: true`. That case is the proof; until it runs, "db push creates it" is a reading.
- **The demo:** its reset script is not on this branch (no `demo:reset` in `package.json` at this tip), so I could not read whether it runs `db push`. The orchestrator must confirm it. Any database that already holds attachment rows written by 0a38c44 (the demo database, if a tick was made) will fail to read them, because `openSlot` is required and those rows lack it: rebuild it. No migration script is written, because the tables have never landed and ruling D2 says nothing is backfilled.

**Tests.**
- `src/areas/core/building-role-guard.test.ts`: the predicate, and that a refused insert becomes `ALREADY_ATTACHED` with the business's sentence while any other failure passes through.
- `src/areas/{pm,sales,assoc}/building-attachment.guard.test.ts`: the slot is `OPEN` then the row id; a second open row written past the service is P2002; and a second tick whose read of the period rows is made to miss the first is refused `ALREADY_ATTACHED` with no per-unit row, no Unit Event and (assoc) no second Association. That last case runs outside a transaction, so it proves the ORDER of the writes, not a rollback.
- `src/areas/{sales,pm}/building-attachment.concurrent.mongo.test.ts`: `Promise.allSettled` of two ticks on one Building, five rounds on five Buildings. One wins, the other's `code` is `ALREADY_ATTACHED`, and there is one attachment, one open per-unit row per Unit and one Unit Event per Unit. Database names `b16_fix_sales_guard_test` and `b16_fix_pm_guard_test`.

**What I could not prove by reading.**
- How MongoDB answers the loser. If the winner has committed, the loser's insert is a duplicate key (P2002). If the winner has not yet committed, I expect MongoDB to answer the insert with a write conflict (P2034), not to wait. That is why a write conflict raised BY THE INSERT OF THE PERIOD ROW is also answered `ALREADY_ATTACHED`: that insert can conflict with nothing else, the table having no other unique. The cost: if the winner then fails and rolls back, the loser was told "already attached" about a tick that did not happen, and must simply try again. If the mongo test shows the loser failing some other way (a P2034 surfacing from `$transaction` itself rather than from the insert), the fix is a retry around the transaction, as `reservation.service.ts` does.
- The pm mongo test does not exercise `endPmBuilding` (it reads PM's money and I could not tell by reading that it runs on a bare database); the freed slot is proven on the in-memory client instead.

## F2: what a sales period sold

`src/areas/sales/building-attachment.service.ts` only.

- **The day.** A CLOSED deal is counted by the business DAY of `stateChangedAt` in the Company's zone. The resolver is the one the reservation code uses: `companyTimeZone` (`src/areas/platform/company-time-zone.ts`) and `businessDateOf` (`src/utils/business-timezone.ts`). Sales may import both (platform and kernel), so no fallback was needed. Sales had no day-of-a-deal helper of its own.
- **The end day is inclusive for a closing.** A flat closed on the day the period ends is in it.
- **No double count.** When one period ends and the next begins on the same day, a closing on that day is counted once, in the period that ended (periods are read oldest first; a deal is claimed once). The rare reverse case (a new period, and a sale closed in it the same day) is attributed to the old period. I judged that the lesser error and did not add a tie-break.
- **Deleted flats.** The read uses every Unit with this `buildingId`, deleted or not. This also changes `unitCount`, which now includes deleted Units and any Unit sold in the period, so `soldCount` can never exceed `unitCount`. That goes slightly beyond the review's wording; say if `unitCount` should stay live-only.
- **The refusal.** `endSalesBuilding` refuses `END_BEFORE_LAST_CLOSING` (409) when the end day is BEFORE the day of the latest closing in the open period. The sentence names the date and the unit; `details` is `{ lastClosingOn, unitId, unitNumber, effectiveTo }`.
- The comment that called `stateChangedAt` "the business date" is corrected.

**Where I did not follow the instruction's wording.** The task said "refuse an end dated on or before a closing" and also "the end day INCLUSIVE for a closing on that day" and "a deal closed on the end day is counted". Those cannot all hold. I built the second and third: an end ON the closing day is accepted and that sale is counted; only an end BEFORE it is refused. This is the reviewer's second alternative ("or define the end day as inclusive for closings").

**Tests:** `src/areas/sales/building-attachment.sold.test.ts` (seven cases): the end-day closing is counted; the day is the Company's (22:30Z on 31 December is 1 January in Mogadishu); an end before a closing is refused with the date and nothing changes, and the closing day is accepted; 21:30Z on the 20th is the 21st; a deleted flat's sale counts in the read and in the refusal; the same-day tie is counted once; a closing before the period is not in it and does not hold its end.

Not fixed, as the review left it: a Unit moved between Buildings takes its past sales with it (latent: no route moves a Unit).

## F3: the PATCH audits, and currency

- **Before-image.** `updateSalesBuildingAttachment` now returns `{ before, attachment }` (it returned the row). The sales controller passes `before` as `oldData`; the response body is still the row. The association PATCH reads the open row inside the same transaction and passes it as `oldData`. Both `audit` helpers gained an optional last argument. No neighbouring sales audit passed `oldData` before this (the listing update does not); `BuildingController.ts:719` is the precedent I followed, passing the whole row.
- **Cost and asking price ARE patchable.** The validation already allowed them (`buildingAttachmentFields`, shared by the tick and the PATCH), although the contract said "the descriptive fields only". As instructed, they stay patchable and are now audited with the before-image. `sellMode` and `capacity` are patchable the same way.
- **Currency.** Removed from `buildingAttachmentFields`, from the tick's schema and from `SalesBuildingPatch`. The tick takes `company.currency` exactly as `createListing` does (`sales.controller.ts`), and nothing else sets it. The tick's schema is non-strict, so a `currency` sent to it is silently dropped. The PATCH's schema is strict, so a `currency` sent to it is a 400.
- **For the web builders:** a PATCH body that includes `currency` is now refused. If W1's form sends it, it must stop.
- The association half was in the reviewer's F3 but not in the task's wording ("sales PATCH"). I did it because the reviewer's table says "both audit calls"; it is one controller and one test.

**Tests:** `src/routes/admin/sales/building-attachment-audit.test.ts` (through `salesController`, as `unit-two-roles.test.ts`): `oldData` on the first and second change; the tick ignores a body currency; the PATCH refuses one and changes nothing; the schemas. `src/controller/admin/association/building-attachment-audit.test.ts`: `oldData` on the association PATCH.

## What must be re-run

1. `prisma generate` (the client must know `openSlot`), then tsc.
2. Architecture tests: no new model, no new file outside mapped folders; `src/areas/sales/building-attachment.service.ts` now imports platform and kernel, both allowed.
3. Full vitest. New files: the four guard tests, `building-attachment.sold.test.ts`, the two audit tests. Changed: the three single-writer scans and one case of `sales/building-attachment-bulk.test.ts`.
4. Live mongo suites, including the two new `*.concurrent.mongo.test.ts` files (they run `prisma db push`, so allow for that time) and the two existing b16 mongo tests.
5. Golden master: expected unchanged at 28/31 (the five collections are empty; one more index on each of three empty collections).
6. The module-switch proof and the PM route characterisation: no route was added or removed.
7. A ledger re-look at `createAssociation`'s optional `id`, the write-conflict mapping in `isOpenSlotConflict`, and the same-day tie rule in F2.
