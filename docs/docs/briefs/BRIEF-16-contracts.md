# Brief 16 contract: building-level attachments (items 4 to 7)

Written by the orchestrator, Thursday 23:10. Every Phase 2 builder reads this in full, with `docs/briefs/b14/BUILD-RULES.md`, `docs/briefs/b16/ROLE-TABLES-MAP.md` (the map of what exists, with file:line) and, for web, `docs/briefs/b13/SECTION-BRIEF.md` and `docs/ui/PATTERN-CATALOGUE.md`.

**Lines.** API `phase-0/boundaries` @ 04b582c. Web `phase-0/screens` @ 27f8984.

## 0. Rulings this contract rests on (the orchestrator's recommendations; the owner may overturn)

The owner was sent these on Thursday night and had not answered when building started. Each is built so that it can be changed without a rewrite.

- **D1.** No building-level role table exists for Property Management (the brief assumed one). All THREE businesses get one, in one shape.
- **D2.** Existing PM buildings get no rows from a backfill in this run. The demo seed writes them. An upgrade step is a run-book note.
- **D3.** The building-level title chain is entered once and WRITTEN TO EACH UNIT'S OWN CHAIN as a bulk action. `TitleChain` stays one per Unit; the closing rules and the double-sale check are untouched.
- **D4.** Cost is a field on the sales attachment. The sale price shown is the sum of the closed deals' agreed prices. Nothing is posted to the books for the cost (the trading profit-and-loss is deferred, round 6).
- **Open round-10 defaults applied:** A11 (businesses run beside each other), A14/A15/A16 (ending is refused while there is open business), A13 (the tick records the dated attachment; mandates are not touched), C5 (no map pin on the registration screen: listed).

## 1. The law for this build

- **The truth is held per unit.** A building attachment is the dated fact "this building is in this business" plus the data that belongs to the building in that business. Which units are in the business is ALWAYS the existing per-unit role table (`RentalUnit`, `AssocUnit`, `SalesInventoryItem`). A tick is a bulk action over the building's units through the EXISTING per-unit attach and detach functions.
- **An association can never claim a unit that is not in the building it is attached to through this path.** Every unit id in a building-level call is checked: `Unit.buildingId === buildingId`, same Company, not deleted. Refusal `UNIT_NOT_IN_BUILDING` (409), naming the units by number.
- **Nothing is deleted.** No delete route, no `isDeleted` on the new tables. A period ends by `effectiveTo`. A new period is a new row.
- **NOT built, and no field that needs it:** the building-level OWNER, company-owned versus managed, whole-building sale, moving a building (item A, R10-A1..A19). `sellMode: WHOLE` is recorded as a fact only; no flow sells a building as one item.
- **Property Management must not move.** No existing PM response, posting, route or screen changes. Mandates, leases, fee settings and staff assignments are not written by anything here.
- **Frozen responses (ADR-018).** No existing endpoint's response gains or loses a field. Everything new is a new endpoint.

## 2. Schema (one builder writes all of it: section S)

Shape follows `SalesInventoryItem` / `RentalUnit` / `AssocUnit` exactly (map 1.2 to 1.4): `effectiveFrom`, `effectiveTo?` (null or unset = open), half-open `[from, to)`, by-user fields, `createdAt`, `updatedAt`, plain `@db.ObjectId` scalars, NO `@relation`, NO list on `Building` (map section 4). Dates are UTC-midnight day keys (as assoc's `toUtcDay`).

| Model | Collection | Area | Fields beyond the common ones |
|---|---|---|---|
| `PmBuildingAttachment` | `pm_building_attachments` | pm | `buildingId` |
| `SalesBuildingAttachment` | `sales_building_attachments` | sales | `buildingId`, `sellMode` (UNIT_BY_UNIT, WHOLE), `capacity` (PRINCIPAL, AGENT), `costMinor Int?`, `askingPriceMinor Int?`, `currency`, `offerTerms String?`, `description String?`, `viewingArrangements String?` |
| `AssocBuildingAttachment` | `assoc_building_attachments` | assoc | `buildingId`, `associationId`, `foundedOn DateTime?`, `bylawsDatedOn DateTime?`, `bylawsDocumentId String?`, `votingRule` (BY_QUOTA, ONE_PER_UNIT), `quorumBasisPoints Int?` |
| `AssocSharedPart` | `assoc_shared_parts` | assoc | `attachmentId`, `associationId`, `buildingId`, `kind` (LIFT, STAIRS, ROOF, WATER_PUMP, GENERATOR, GUARD_HOUSE, GROUNDS, OTHER), `name`, `note?`, dated like a role row |
| `AssocCommitteeMember` | `assoc_committee_members` | assoc | `attachmentId`, `associationId`, `personId`, `office` (CHAIR, TREASURER, SECRETARY, MEMBER), dated like a role row (the term of office) |

By-user fields: `attachedByUserId` / `detachedByUserId` on pm and sales, `attachedById` / `detachedById` on the three assoc tables (each follows its own business's existing table).

Indexes as the per-unit tables have them (`[companyId, buildingId]`, `[buildingId, effectiveTo]`, assoc also `[associationId, effectiveTo]`). No unique index (the per-unit tables have none); "one open attachment per building per business" is a code check inside the caller's transaction, as it is per unit.

**Core rules.** `src/areas/core/building-roles.ts`, a sibling of `unit-roles.ts`, with the same rule functions over periods (`assertMayAttach`, `assertMayDetach`, the same error codes) and `assertBuilding(db, companyId, buildingId)` plus `unitsOfBuilding(db, companyId, buildingId)` in a sibling of `unit-role.service.ts`. Reuse the existing period rules by import where they are already generic; do not edit `unit-roles.ts` behaviour. No building event stream is added (Unit Events stay per unit and are written by the existing per-unit attach).

**Register and tests.** `area-register.ts` entries; `catalogue.ts` audit entity types (`SALES_BUILDING_ATTACHMENT`, `ASSOC_BUILDING_ATTACHMENT`; pm is not a switched module); a single-writer scanning test per new table following `assoc-single-writer.test.ts`.

## 3. API (all under `/api/v1/admin`; Zod, `prisma.$transaction` in the controller, audit after: follow `sales.controller.ts:72-96`)

Money is integer minor units (ADR-010). Every body takes dates as `YYYY-MM-DD`. Every refusal has a `code`.

### 3.1 Sales (`requireModule("sales")`, mounted beside `Sales.Routes.ts`)
- `GET  /sales/buildings/:buildingId/attachments` → `{ periods: [{ id, effectiveFrom, effectiveTo, sellMode, capacity, costMinor, askingPriceMinor, currency, offerTerms, description, viewingArrangements, unitCount, soldCount, soldTotalMinor }] }`. `unitCount` = units of the building with an inventory item overlapping the period; `soldTotalMinor` = sum of `agreedPriceMinor` of CLOSED deals on those units in the period.
- `POST /sales/buildings/:buildingId/attachment` `{ effectiveFrom, sellMode, capacity, costMinor?, askingPriceMinor?, currency?, offerTerms?, description?, viewingArrangements?, unitIds? }` → 201. Opens the attachment and calls the existing `attachInventoryItem` for each unit (default: every unit of the building) that has no open item. Refusals: `ALREADY_ATTACHED`, `UNIT_NOT_IN_BUILDING`, `BUILDING_HAS_NO_UNITS`.
- `PATCH /sales/buildings/:buildingId/attachment` (the open one; the descriptive fields only).
- `POST /sales/buildings/:buildingId/attachment/end` `{ effectiveTo }` → refuses `BUILDING_HAS_OPEN_SALES` (409, `details` naming units) while any unit has an open Listing, an unfinished Deal or an unresolved hold; otherwise detaches the remaining open inventory items and closes the period.
- `POST /sales/buildings/:buildingId/title-chain` (D3) `{ plotNumber?, parcelNumber?, plotDescription?, latitude?, longitude?, coordinateAccuracyM?, coordinateDecimals?, links?: [L] }`, where the chain fields are those of the existing unit chain create (`TitleValidation.ts`) and each `L` is the body of the existing `POST /sales/title/chains/:id/links`. Applied in one transaction, through the EXISTING title-chain service functions, to every unit of the building that has no chain. → `{ created: [{ unitId, chainId }], skipped: [{ unitId, reason }] }`.
- `POST /sales/buildings/:buildingId/title-chain/evidence` `{ documentId, kind, linkSequence?, person?, issuedOn?, reference?, issuer?, note? }` (the JSON form of the existing evidence call): attaches one existing PRIVATE document to the chain of every unit of the building that does not already carry it. The web uploads the file ONCE with the existing multipart `POST /sales/title/chains/:id/evidence` on the first created chain, reads its `documentId`, and calls this for the rest. → `{ attached: [chainId], skipped: [{ chainId, reason }] }`. (Both calls specified on Thursday 23:50 after W1 found the body keys missing.)

### 3.2 Association (`requireModule("assoc")`, mounted beside `Association.Routes.ts`)
- `GET  /associations/buildings/:buildingId/attachments` → `{ periods: [{ id, buildingId, associationId, associationName, effectiveFrom, effectiveTo, foundedOn, bylawsDatedOn, bylawsDocumentId, votingRule, quorumBasisPoints, unitCount, sharedParts: [{ id, kind, name, note, effectiveFrom, effectiveTo }], committee: [{ id, personId, name, office, effectiveFrom, effectiveTo }] }] }` (`buildingId` and the two item shapes were added on Thursday 23:40 after W3 found them missing; `name` on a committee row is the Person's name).
- `GET  /associations/:associationId/building-attachments` → the same periods for one association (the association page, item 7).
- `POST /associations/buildings/:buildingId/attachment` `{ effectiveFrom, associationId? | association: { name, periodApportionment? }, foundedOn?, bylawsDatedOn?, bylawsDocumentId?, votingRule, quorumBasisPoints?, sharedParts: [{ kind, name, note? }], committee: [{ personId, office, effectiveFrom?, effectiveTo? }], quotas: [{ unitId, basisPoints }] }` → 201. One transaction: creates the Association when none is given (name defaults to the building's name; `propertyId` = the building's Property), opens the attachment, writes the children, and calls the EXISTING `changeMembership` to attach the units in `quotas`. Refusals: `ALREADY_ATTACHED`, `UNIT_NOT_IN_BUILDING`, and `changeMembership`'s own (quotas must sum to 10000). `quotas` must name at least one unit: `BUILDING_HAS_NO_UNITS` otherwise, so the web offers the Association tick in edit mode only (the units do not exist while a building is being created).
- `PATCH /associations/buildings/:buildingId/attachment` (bylaws, voting rule, quorum, founding date).
- `POST /associations/buildings/:buildingId/attachment/shared-parts` `{ add?: [...], end?: [{ id, effectiveTo }] }`; `POST .../attachment/committee` `{ add?: [...], end?: [{ id, effectiveTo }] }`.
- `POST /associations/buildings/:buildingId/attachment/end` `{ effectiveTo }` → refuses `BUILDING_HAS_OPEN_LEVIES` while any levy is unpaid, a levy run is in progress, or the latest reconciliation does not match; otherwise detaches the building's units through `changeMembership` and closes the period and its open children.

### 3.3 Property Management (not module-gated; routes file mapped to pm)
- `GET  /pm/buildings/:buildingId/attachments` → `{ periods: [{ id, effectiveFrom, effectiveTo, unitCount, unitIds }] }` (`unitCount` = units with a `RentalUnit` row overlapping the period).
- `POST /pm/buildings/:buildingId/attachment` `{ effectiveFrom, unitIds }` → 201; opens the attachment and calls the existing `attachRentalUnit` for each unit. `unitIds` is required and may be a subset (four of ten).
- `POST /pm/buildings/:buildingId/attachment/units` `{ effectiveFrom, attach?: [unitId], detach?: [unitId] }`.
- `POST /pm/buildings/:buildingId/attachment/end` `{ effectiveTo }` → refuses `BUILDING_HAS_OPEN_LETTINGS` while any attached unit has an ACTIVE or PENDING lease, an unpaid invoice, or an owner balance not paid out.
- New PM routes are appended to the PM route characterisation fixture (handover section 8), never re-recorded.

### 3.4 The building page read (a composition root: `src/routes/admin/building/**`; map section 4, R1 to R3)
- `GET /buildings/:buildingId/businesses` → `{ building: { id, name }, businesses: [{ business: "sales" | "assoc" | "pm", name, use: "full" | "read_only" | "none", periods: [...] }] }`, each `periods` being that area's read function handed in as a callback. For a switched module at Current Use `none` the entry is returned with `use: "none"` and `periods: []` (the module's data is not reachable; the screen shows it LOCKED). PM is always `full` (ADR-027). No order is imposed; the web sorts all periods by `effectiveFrom`. Every entry carries `name` and every period `unitCount`; sales periods carry `currency`.

## 4. Web (sukaan-web; the UI law of the brief governs)

Every new file opens with `// Follows: app/dashboard/admin/…/X.tsx (catalogue row N)`. Count components created versus reused in each report. Existing files that must be touched are listed per section so the orchestrator can add them to the guard allowlist with a reason; nothing else in an existing file changes.

- **W1, the registration screen (item 5).** A new step "Businesses" at the end of `BuildingFormWizard.tsx` (a declared, named extension: every existing step and field stays byte-identical; the step count text changes). Three rows, one per business, in the wizard's own `Field` / `Switch` vocabulary: a tick, a start date, and the fields of that business's attachment (section 3). A business at Current Use `none` is shown LOCKED (the row stays, with the `Lock` icon and the API's own sentence "This needs the {name} module."; analogue `LockedStep`, `accounting/system-start/page.tsx:181`). On edit the step shows what is in force; clearing a tick asks for the end date and calls `…/end`; a refusal is shown with the API's sentence (pattern 16). The businesses are saved AFTER the building, as the images are today (`BuildingFormWizard.tsx:322,342`). Association quotas use the per-unit quota picker of `AssociationForm.tsx`; PM uses a unit multi-select (`BulkAssignUnitsDialog.tsx`).
- **W2, the building page (item 6).** One `Section` "Businesses" on `BuildingDetailView.tsx` reading `GET /buildings/:id/businesses`: ONE list ordered by start date (not tabs), each row: business name, "Jan 2026 – Mar 2026" or "since Jun 2026", unit count, the business's own summary (sales: cost → sold total), and a status pill ACTIVE (emerald), ENDED (slate), LOCKED (slate with the lock). The section carries `data-module="businesses"` so the harness masks it and every existing building page compares equal.
- **W3, the association screens (item 7).** On `AssociationDetailView.tsx`: the building at the top exactly as `BuildingDetailView` presents one (name, address, photographs, floors, year, units, shared facilities from the attachment's shared parts); the unit roster grouped under its building, with a separate "Plots" group for units with no building, never one flat list; and the three ownership sentences in plain words: the shared parts belong to the ASSOCIATION, which means all owners jointly; each unit belongs to its own owner, named; an original owner who sold the units belongs in the TITLE CHAIN, not as a current owner. Committee and bylaws from `GET /associations/:id/building-attachments`.

## 5. Gates and reports

As `BUILD-RULES.md`: code first, commit named files, push your own branch, reply `READY FOR SLOT <tip>`; the orchestrator runs the gates in the foreground. The golden master must stay 28/31 (the three declared Books Start Date files). Report to `docs/briefs/b16/<section>-report.md`, uncommitted; reply in at most 15 lines. List every field of the brief you left out because it would need the building-level owner or the trading profit-and-loss.
