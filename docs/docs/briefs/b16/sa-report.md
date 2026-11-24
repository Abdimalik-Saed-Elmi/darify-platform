# Brief 16, builder SA (sales building attachment API): report

Branch `spike/b16-sa`, tip **64013d2**, cut from `origin/spike/b16-int4` @ 9b3fb8f. Worktree `C:\dev\sukaan-wt\b16-sa`. Pushed. Five commits, named files only, author abdimalik, no attribution line.

**Nothing was run** (no node_modules: no tsc, vitest, prisma, mongod). Everything was checked by reading. The first compile and run is the orchestrator's slot.

Shape copied: `areas/sales/sales.controller.ts:72-96` (Zod, `prisma.$transaction`, audit after, `fail()`), `inventory-item.service.ts` for the per-unit functions, `TitleController.ts` for the title calls.

## Files
- `src/areas/sales/building-attachment.service.ts`: `attachSalesBuilding`, `updateSalesBuildingAttachment`, `endSalesBuilding`, `readSalesBuildingPeriods`, `SalesBuildingRuleError` (extends AppError, 409, `code`, `details`). Still the only writer of `sales_building_attachments`.
- `src/areas/sales/building-title-chain.service.ts` (new): `createTitleChainsForBuilding`, `addEvidenceForBuilding`.
- `src/areas/sales/sales.validation.ts`, `src/validation/admin/sales/TitleValidation.ts`: new schemas only, appended.
- `src/areas/sales/sales.controller.ts`: four new handlers; `fail()`/`ruleStatus` gain the building errors and an optional `details` key (only new errors carry it; no existing response changes).
- `src/controller/admin/sales/TitleController.ts`: two new exported handlers and one new first branch in `fail` (BuildingNotFoundError, 404 `BUILDING_NOT_FOUND`).
- `src/routes/admin/sales/Sales.Routes.ts`: six routes, all behind the existing `requireModule("sales")`.
- `src/areas/sales/double-sale.ts`: one word, `export` on the existing `isCleared` (so "unresolved hold" has one definition). No behaviour change.
- Tests: `building-attachment-bulk.test.ts` (fake, `toMatchObject`/explicit fields, never a key list), `building-attachment.mongo.test.ts` (own db `b16_sa_sales_building_test`, skipped without `TIER2_INDEX_TEST_URL`).

## Endpoints (all under `/api/v1/admin/sales`, `{ success, data }`, every refusal has a `code`)
- `GET /buildings/:buildingId/attachments` -> `data: { periods: [...] }`. 404 `BUILDING_NOT_FOUND`.
- `POST /buildings/:buildingId/attachment` (201) -> `data: { attachment, attachedUnitIds, alreadyInSalesUnitIds }`. Refusals: `ALREADY_ATTACHED`, `ATTACH_INSIDE_PAST_PERIOD` (core, 409), `UNIT_NOT_IN_BUILDING` (409, `details.units` names each by number), `BUILDING_HAS_NO_UNITS` (409), `BUILDING_NOT_FOUND` (404), 400 on the body. Units that already have an open item are skipped and reported, not refused. Currency defaults to the Company's.
- `PATCH /buildings/:buildingId/attachment`: descriptive fields only (`sellMode, capacity, costMinor, askingPriceMinor, currency, offerTerms, description, viewingArrangements`; `.strict()`, so `effectiveFrom` etc. are a 400). Refusal `NOT_ATTACHED`.
- `POST /buildings/:buildingId/attachment/end` `{ effectiveTo }` -> `data: { attachment, detachedUnitIds }`. Refusals: `BUILDING_HAS_OPEN_SALES` (409; `details.units: [{ unitId, unitNumber, reasons }]`, reasons OPEN_LISTING / UNFINISHED_DEAL / UNRESOLVED_HOLD), `NOT_ATTACHED`, `ALREADY_DETACHED`, `DETACH_BEFORE_ATTACH`. Open listing = `OPEN_LISTING_STATES`; unfinished deal = state not in `TERMINAL_DEAL_STATES`; hold = not RESOLVED+CLEARED (`isCleared`).
- `POST /buildings/:buildingId/title-chain` (201) -> `data: { created: [{unitId, chainId}], skipped: [{unitId, reason}] }`. Refusals: `BUILDING_HAS_NO_UNITS`, `BUILDING_NOT_FOUND`, plus whatever the existing functions refuse (coordinates, person not found, record scope), which roll the whole building back.
- `POST /buildings/:buildingId/title-chain/evidence` (201) -> `data: { attached: [chainId], skipped: [{ chainId, unitId, reason }] }`. Additive: `skipped` also carries `unitId`, and a unit with no chain yet is listed with `chainId: null`. Refusals: `BUILDING_HAS_NO_UNITS`, 404 document not found, the existing `DocumentNotPrivate` refusal, `BUILDING_NOT_FOUND`.
- Dates are `YYYY-MM-DD` strictly (regex plus round-trip check), stored through core's `toUtcDayKey`. Bulk transactions take `{ maxWait: 10s, timeout: 60s }` (the 5 s default is too short for a building).

## Exported read (for the building-page composition)
`readSalesBuildingPeriods(db: Prisma.TransactionClient, companyId: string, buildingId: string): Promise<SalesBuildingPeriodView[]>` from `@/areas/sales/building-attachment.service`. Returns the ARRAY (the endpoint wraps it as `{ periods }`). Shape exactly the contract's: `id, effectiveFrom, effectiveTo` (ISO strings, `effectiveTo` null when open), `sellMode, capacity, costMinor, askingPriceMinor, currency, offerTerms, description, viewingArrangements, unitCount, soldCount, soldTotalMinor`. It does not check the Building exists (the composition or the endpoint does); a never-attached building returns `[]`.

## Pins changed deliberately
- `src/routes/admin/module-switch-proof.test.ts`: switched route count 59 -> 65 (six sales routes, all in `Sales.Routes.ts`). The importer-list pin is UNCHANGED (no new route file: `Sales.Routes.ts` was already an importer). The assoc builder's routes will bump the same number: expect a merge conflict on that one line.
- `src/areas/platform/entitlements/catalogue.test.ts`: written sales audit types now `["SALES_BUILDING_ATTACHMENT","SALES_INVENTORY_ITEM","SALES_LISTING"]`. The catalogue row itself already listed it (schema builder).

## Decisions and caveats
- **Title chain wrappers: none needed.** `createTitleChain`, `addTitleLink` and `addTitleEvidence` all take a `Db` (transaction client) and are called per unit unchanged. One addition: a Person given by `identity` is recorded ONCE (core `createPerson`, as `resolvePerson` does) and then named by `personId` for every unit; calling the link function with the identity per unit would have made a copy of the owner per flat.
- The two title routes write no audit row (the existing title calls do not either; each unit's history gets its event). Only the attachment routes audit, as `SALES_BUILDING_ATTACHMENT`, after the transaction.
- A unit already carrying the document is skipped by `documentId` on that chain. `linkSequence` is resolved to each chain's own link id; a chain without that owner number is skipped with a reason.
- **Sold-in-period rule:** a CLOSED deal counts in the period containing its `stateChangedAt` (the business date of the last transition = the closing) AND whose unit had an inventory item overlapping that period. Edge: a sale on the exact day the period is ended falls in the next half-open slot. `stateChangedAt` is compared as stored (no timezone conversion); if the timezone work stores business dates at 21:00Z the boundary day could shift. Flag for the ledger-style review of the sold total.
- The mongo case builds raw `sales_listings`/`sales_deals` rows and closes one inventory item by raw update to stand in for the sale handover.
- Ordering inside `endSalesBuilding`: the period rules are asserted first, then open business, then the detaches, then the close; any refusal leaves nothing written.
- Money is not posted anywhere (D4). `costMinor` can be 0; `askingPriceMinor` must be positive.

## Not built / could not
Everything in 3.1 is built. Left out because they need the building-level owner or the trading P&L: nothing in this section (no owner field, no company-owned flag, nothing posted for the cost). The web's `unitCount` for an association/pm is not mine.

Not verified by running: type-checks (the Prisma enum/`UpdateInput` types exist only after `prisma generate`; zod 4 `.partial().strict().refine` shape), the fake's handling of `notIn`, `in` and the rollback on a thrown refusal, the single-writer regex against my `data: { ...patch }` update (traced by hand: the data group names no forbidden key).
