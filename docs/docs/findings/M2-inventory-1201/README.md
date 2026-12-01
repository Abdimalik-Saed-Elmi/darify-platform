# M2 lane `m2-inventory` - 1 December 2026

The 18 GET routes of `admin/inventory` and `manager/inventory`, compared MongoDB side vs PostgreSQL side
by `apps/api/scripts/ab-comparator/run.ts` under `AB_LANE=m2-inventory`. Taken from nothing by
`apps/api/scripts/m2/retake-inventory.sh` (exit code 0; `retake.log`, last line `RETAKE EXIT=0`) on
branch `m2-inventory`, base `main` 88e27335.

## The numbers, and the artifact each is copied from

| | | artifact |
|---|---|---|
| read routes in the served route table | 18 | `comparator-report-run1.json` `routeTable.readRoutes` |
| routes compared | **18** | `perRequest` grouped by `route` |
| routes identical (zero differences in every request) | **4** | the same grouping |
| routes with declared differences | **14** | the same grouping |
| routes unreached | **0** | `coverage.unplanned = []`, `coverage.foreign = []` |
| requests compared | 96 | `coverage.comparisons` |
| differences found / declared | 267 / 267, in 28 classes | `differences`, `judgement.classesDeclared` |
| undeclared, stale, changed | 0, 0, 0 | `judgement` |
| money differences | **0** | `differences[].money`: none tagged |
| verdict, run 1 | PASS, exit code 0 | `verdict` + `retake.log` |
| verdict, run 2, same databases | PASS, exit code 0, `differences` array identical to run 1 | `comparator-report-run2.json` + `retake.log` |

The four identical routes are `items/export` and `items/low-stock` under both prefixes.

**About `low-stock`.** It is reached and compared, but the fixture holds no item at or below its minimum
(`low-stock-premise.txt`: 0 of 3). So both sides answer an empty list, and this comparison shows only
that the empty answer agrees. The same is true of `items/export?lowStock=true` (the header line only).
`items/export` without a filter is the CSV file. `run.ts` captures a non-JSON body as its text, up to
2000 characters. The CSV is shorter than that, so it was compared byte for byte, in full.

## The starting point

- **Source copy:** 21 collections out of `sukaan_b23_test`, each count read back from the target
  (`source-copy.txt`). The shared fixture was only ever read.
- **Load twice, byte-identical:** the migration ran twice into a freshly created `m2_inventory_pg`
  (baseline plus raw DDL, `raw-ddl.json`). Each run was then measured inside PostgreSQL: row count,
  legacy_id count, and sha256 over every row's `to_jsonb(row)::text` (`measure-run1.txt`,
  `measure-run2.txt`). `cmp` exits 0 with 0 bytes of output (`byte-identical-cmp.txt`). legacy_id covers
  every source row in all 21 tables (`legacy-id-coverage.txt`).
- **Money gate:** every Float of the 21 models carries a verdict (`money-verdicts.json`). All are
  carried unscaled.
- **Harness identities:** each side stated its database identity from its live connection before any
  request was made (`harness-identities.txt`): MongoDB 8.2.5 `m2_inventory_mongo` on 27311, and
  PostgreSQL 16.16 `m2_inventory_pg`.
- **Run 2 is a stability proof:** three of these handlers can write on read (`ensureStockSetup`,
  `openLegacySupplyIfNeeded`). After both comparator runs, PostgreSQL re-measures byte-identical to
  load 2, and 0 of 21 MongoDB collections differ from the source copy (`reads-wrote-nothing.txt`).

## What was declared, and why (`expected-differences-inventory.json`; reasons written by hand in `apps/api/scripts/m2/difference-reasons-inventory.json`)

1. **`isSet`: `GET /items` and `GET /items/:itemId` answer 500 on PostgreSQL** (4 routes, 24 + 9
   requests). Both handlers call `ensureStockSetup`, which calls `mapLegacyItemUnits`
   (`services/stock/units-of-measure.service.ts:95`). That function filters `baseUnitId: { isSet: false }`,
   and `isSet` is a filter only MongoDB supports. The PostgreSQL client rejects it with
   `Unknown argument isSet`. **This is a product defect on the PostgreSQL path.** It was not fixed,
   because product source is outside this lane. **The item bodies of these 4 routes, including any money
   in them, were not compared.** A reviewer should read "declared" here as "the PostgreSQL side is broken"
   and not as "equal".
2. **`legacyId` reaches the response body** (8 classes). The handlers return whole rows, so the
   translated schema's `legacy_id` appears on the PostgreSQL side only. This breaks ADR-018. It is the
   same cause the core-manager lane found.
3. **History `rows[].id` is a composite `KIND:<id>` string.** The KIND prefix is equal on both sides,
   and the id half resolves through legacy_id to the same record in 36 of 36 rows.
4. **History `rows[].sourceId` is polymorphic** (StockBatch, InventoryUsage or StockAdjustment). A
   `resolve-id` rule names one model, so this is declared instead. It resolves to the same record in
   36 of 36 rows.

No ordering difference appeared. No money pointer differs on any compared route. Money was compared
exactly, with no epsilon, and is never normalised. The money fields covered are batch `totalCost`,
`costPerUnit` and `enteredCostPerUnit`, the stock `value`, usage `totalCost`, and history `value`,
`costPerUnit` and the draw `cost`.

## Normalisation (`apps/api/scripts/ab-comparator/rules-m2-inventory.ts`)

There are 54 `resolve-id` rules, one per route and pointer, and nothing else. Each one comes from the
recording run. For each, the PostgreSQL value was looked up across all 21 tables, and it was kept only
if it resolves to the named model with a legacy_id equal to the MongoDB id. No rule went unused
(`staleNormalisationRules = []`).

## Decisions

- **Both managers are principals.** Each request carries the manager's real active StaffAssignment
  buildings: hassan has 2 and sahra has 1. The admin is the fixture's one ADMIN user. Inventory reads
  are company-scoped, but `requireManagerScope` still runs in front of them.
- **`migrate-inventory.mjs` reads the lane's own copy (`m2_inventory_src`), never the shared fixture.**
- **The polymorphic opaque id** (`StockBatch.itemId` by `itemKind`, `StockBatchDraw.sourceId` by
  `sourceType`) is this lane's extension of the core-manager migration. `SHOP_SALE_LINE` and
  `SHOP_SALE_VOID` sources are carried untouched (20 rows, `migrate-run2.json` `nulledForeignKeys`):
  no route in this lane reads them.
- **Registration.** The lane is registered in `lanes.ts` and in `postgres-boot/lane-mounts.ts`. The
  harness mounts the application's own `Inventory.Routes.ts` twice, each time under its real
  router-level middleware. No other shared comparator file was changed.
