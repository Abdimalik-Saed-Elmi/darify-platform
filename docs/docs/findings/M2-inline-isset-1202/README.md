# M2 ticket 59: port the inline `isSet` sites the helpers cannot see

Baseline ref: `a786a51a` (origin/main after PR #35 and PR #36). Every figure below comes from a committed artifact in this directory.

## 1. The sweep (`sweep/`)

Run with `node apps/api/scripts/m2/sweep-inline-isset.mjs [--out=] [--expect=N]`. It scans 705 `.ts` files under `apps/api/src`, excluding `*.test.ts` and `utils/mongo-filters.ts`, with comments blanked by TypeScript's scanner. Its exit code is the verdict.

| Search shape | Sites | Files |
|---|---|---|
| S1 literal: `isSet\s*:` per line | 13 | 12 |
| S2 object form: `{ <key>: { isSet: … } }`, where the key may be bare, quoted or computed, across newlines | 13 | 12 |
| S3 AST: every property whose name resolves to `isSet` (identifier, quoted, computed) | 13 | 12 |

All three searches agree, exit 0 (`sweep-baseline.json`). A reference search (R) lists every spread or use of a binding that holds an `isSet` arm, including its imports in other files: `activeInventoryItem` in 3 sales files, and `NOT_VOIDED_SALE` in `PosController.ts:346`.

`alarm-feed.service.ts` (3 sites) and `hidden-traces.ts` were already ported, so they show up as helper sites and are not targets. 17 − 3 − 1 = 13, which agrees with the 17-site sample in BROKEN-81-CAUSES.

**N+1 plant.** One site was appended to `shop-account.service.ts`:
- `--expect=14` exits 0, and S1, S2 and S3 all count 14 (`plant-A-expect14.json`).
- `--expect=13` exits 1.
- After the revert, `git hash-object` equals HEAD and `--expect=13` exits 0.

**Disagreement plant.** A computed `["isSet"]` key is found by S3 only. The sweep exits 1 and names the site as missing from S1 and S2 (`plant-B-computed-key.json`), so a search that misses a site turns the verdict red.

**A defect in the sweep, found by the sweep.** After the port, with origin/main merged, the sweep exited 1: S1 and S2 counted 8 and S3 counted 7 (`before-fix-comment-false-positive.json`). The extra site was a `//` comment in `reservation-link.service.ts:167`. Comments had been blanked with a bare scanner, and a bare scanner has no parser context. It read the regex literal `/^[0-9a-f]{64}$/` above that line as division and mis-tokenized the comment as code. Comments are now blanked from the parsed tree's comment ranges. Everything was re-run with the fixed script (`sweep/after-fix/`):
- After the port: **7 sites, S1 = S2 = S3, exit 0** (`--expect=7`).
- With the six ported files temporarily set back to `a786a51a`: 13 sites, all three agree, exit 0. The files were restored with hashes equal to HEAD.
- N+1 plant: `--expect=8` exits 0, `--expect=7` exits 1, reverted with the hash equal to HEAD.
- Computed-key plant: exits 1.
- New plant C, an `isSet` arm inside comments that follow a regex literal: not counted, `--expect=7` exits 0.

The baseline numbers above (13 in 12 files) are unchanged by the fix; the old scanner had no false positive at `a786a51a`.

## 2. The columns, measured before any helper reads them (`measure-clean/`)

Run with `bash apps/api/scripts/m2/measure-inline-isset.sh <outdir>`. Its resources:
- mongod 27411, replica set `m2iis`, dbpath `C:/dev/m2-iis-mongo`;
- PostgreSQL `m2_iis_pg`;
- 16 collections copied read-only from `sukaan_b23_test`.

The fixture holds **no** document lacking any of the four ticket columns, so `plant-isset-source.mjs` plants ABSENT, NULL and value states, each asserted by value (`05-plant-source.json`: PLANTED). `fixture-lane.ts` then loads from the planted copy into an emptied database (baseline plus raw DDL), and `measure-isset-fields.mjs` exits **0**.

| Column | Source states (planted) | Became on PostgreSQL | Verdict |
|---|---|---|---|
| ExpenseCategory.ledgerAccountId | 1 ABSENT, 1 NULL, 4 set | NULL, NULL, set | CLEAN |
| SaleProduct.baseUnitId | 1 ABSENT, 1 NULL, 2 set | NULL, NULL, set | CLEAN |
| InventoryItem.baseUnitId | 1 ABSENT, 1 NULL, 1 set | NULL, NULL, set | CLEAN |
| PosSale.status | 1 ABSENT, 1 NULL, 8 set | NULL, NULL, set | CLEAN |
| ReservationLink.usedAt | 1 ABSENT (1 row in the fixture) | NULL | CLEAN |
| ReservationLink.revokedAt | 1 ABSENT (1 row in the fixture) | NULL | CLEAN |
| Company.currentPlanId | 1 ABSENT (1 row in the fixture) | NULL | CLEAN |

`PosSale.status` was also checked by value (`10-possale-status-by-value.json`, exit 0): COMPLETED → COMPLETED 6, VOIDED → VOIDED 2, nothing changed value.

The column is `DEFAULT COMPLETED` on PostgreSQL. This loader wrote an explicit NULL for the absent sale. An import that omits the key would land COMPLETED instead. The ported filter keeps both the NULL arm and the COMPLETED arm, so it counts either landing.

The ReservationLink and Company rows observed ABSENT only, because each table has one document, so the "value → NULL" check was not exercised there.

## 3. The port

Each site now goes through `nullOrUnsetArms(field, model)`. `ABSENT_BECAME_ON_POSTGRES` gains 7 rows, `NULL_COLUMNS` gains 7 rows, and the call-site pin goes from 33 to 40 calls.

| Site | Now |
|---|---|
| `services/books/books.service.ts:321` UNLINKED | `nullOrUnsetArms("ledgerAccountId", "ExpenseCategory")` |
| `services/stock/units-of-measure.service.ts:56` baseUnitNotSet, used at :96 and :108 | removed; the two queries call `nullOrUnsetArms("baseUnitId", "SaleProduct")` and `nullOrUnsetArms("baseUnitId", "InventoryItem")` |
| `services/shop/shop-account.service.ts:37` NOT_VOIDED_SALE | `[...nullOrUnsetArms("status", "PosSale").reverse(), { status: COMPLETED }]`, where `.reverse()` keeps the Mongo arm order (`isSet` first) |
| `areas/pm/reservation/reservation-link.service.ts:164-165` NOT_USED / NOT_REVOKED | `nullOrUnsetArms("usedAt" / "revokedAt", "ReservationLink")` |
| `prisma/seed.ts:216` | `nullOrUnsetArms("currentPlanId", "Company")` |

**The Mongo arm is byte-identical.** `mongo-filters.test.ts` compares `JSON.stringify` of each new call on MongoDB with the literal it replaced. For NOT_VOIDED_SALE it compares the **exported constant itself**, loaded under each provider (PR #41 review F4), so its three-arm order is pinned on the object the services actually spread. A source pin fails if a ported file regains an `isSet:` or loses the `.reverse()`.

`reservation-link.service.mongo.test.ts` runs against a real mongod (27411): its "absent is not null" cases pass, 8 of 8.

**Pin plant (`null-columns-plant/`).** The test is `mongo-filters.test.ts`.
- With the row present: exit 0, 39 of 39.
- With `["PosSale.status", "null"]` deleted from `ABSENT_BECAME_ON_POSTGRES`: exit 1. The two failures are `nullOrUnset PosSale.status is { status: null } alone` and `NOT_VOIDED_SALE on PostgreSQL: NULL or COMPLETED`, and both messages name `PosSale.status`.
- Restored: exit 0, and `git hash-object` equals its pre-plant hash.

**Other checks.**
- `tsc --noEmit` exits 0.
- vitest over books, stock, shop, reservation, admin/pos, the architecture suite and mongo-filters: exit 0, 810 of 810.
- Mongo-backed tests (reservation-link, reservation, repost-guard): exit 0, 26 of 26.

**The full local gate, `suite-shards`, is RED on this machine. Every red item is a timeout in a test this branch does not touch** (`suite-shards/`):
- Run 1, mongo undeclared: exit 1. The `optionalFieldNotIn` walk in `mongo-filters.test.ts` timed out at 5.6 s. `detached-promises.test.ts` passed 10 of 10 but exited 1 on a vitest worker "Timeout calling onTaskUpdate". The 28 mongo suites skipped because they were undeclared.
- Run 2, `--no-mongo`: exit 1. The same walk timed out (7.7 s). `bulk-invoice-m14.test.ts` F1 timed out (16.5 s) and F2 failed after it (409 vs 201). `detached-promises` hit the same worker RPC timeout.
- The machine was shared with other sessions. Total wall time was 722 s, then 781 s, and the two runs time out in different places.
- **Control for the one red test in a file this branch edits.** The `optionalFieldNotIn` test, run alone 3 times on each version, took 0.6–1.1 s on the branch and 0.5–3.3 s with origin/main's test file. The cost is load, not this change.
- Not re-run a third time here. CI on Linux certifies the gate (ADR-053).

## 4. The harness boots one affected mount (`harness-boot/`)

`serve-both.sh` ran with `HARNESS_LANE=m2-inventory` against `m2_iis_mongo` and `m2_iis_pg` (4811/4812, both identities stated, exit 0). It served `GET /api/v1/admin/inventory/items`, which reaches `ensureStockSetup → mapLegacyItemUnits` (cause A2).

| Run | Mongo | PostgreSQL | "No base unit" rows (2 SaleProduct + 2 InventoryItem planted) after the request | Probe exit |
|---|---|---|---|---|
| Ported (`probe-items.json`) | 200 | **200** | Mongo 0, PostgreSQL 0: the filter selected every planted row on both | 0 |
| Control: `units-of-measure.service.ts` at `a786a51a`, databases reloaded (`control-unported/`) | 200 | **500** `Unknown argument isSet` | Mongo 0, PostgreSQL 2 + 2, untouched | 1 |

After the control, the file was restored and its hash matches HEAD (`control-unported/control-file.txt`).

`first-attempt-lane-m1c/` holds the first boot. It set `HARNESS_MOUNTS` instead of `HARNESS_LANE`, so it mounted the default m1c lane and the route answered 404 on both sides. It made no writes; the counts before and after are equal.

## 5. Excluded: 7 sites with no rows to measure

These columns hold 0 rows in `sukaan_b23_test`, so nothing can be planted and the measurement can only answer NOT-OBSERVED. The sites stay inline and are filed as **issue #40**:

| Site | Column(s) | Exposure (PR #41 review) |
|---|---|---|
| **`controller/utility/UtilityPortalController.ts:162`** `utilityBillPeriodWhere` | UtilityBill.billingPeriodStart | **A live 500 behind a counted route.** `GET /api/v1/utility/dashboard` reaches it with `periodMode=month\|year\|custom`. The route counted in COVERED on 403-only comparisons, so main now HOLDS it (`ebc3bfd2`, COVERED 359, 7 held). Closing it needs the column measured and the site ported. |
| `areas/assoc/association.service.ts:47` | AssocUnit.effectiveTo, ParticipationQuota.effectiveTo | reachable only from write paths |
| `areas/assoc/building-attachment.service.ts:88` | AssocUnit, AssocSharedPart, AssocCommitteeMember `.effectiveTo` | reachable only from write paths |
| `areas/assoc/levy-run.service.ts:264` | AssocUnit, ParticipationQuota `.effectiveTo` (field passed in) | reachable only from write paths |
| `areas/platform/onboarding/user-invitation.service.ts:72` | UserInvitation.acceptedAt | reachable only from write paths |
| `areas/sales/inventory-item.service.ts:40` | SalesInventoryItem.effectiveTo | reachable only from write paths |
| `areas/sales/title/title-chain.service.ts:375` | TitleLink.relinquishedOn | reachable only from write paths |

The reviewer verified the six write-path-only rows. My first report described all seven as merely waiting on a measurement and missed the dashboard exposure.

**The sweep is now a gate** (`apps/api/src/utils/inline-isset-sweep.test.ts`, so the suite always runs it). It runs the sweep with `--expect=7`. Its message explains how to change the number legitimately: lower it by one when a site is ported, and never raise it to admit a new inline site. It was proven both ways (`sweep-gate/`):
- expect 7: exit 0, 41 of 41;
- expect 8: exit 1, and the failure names "S1 7, S2 7, S3 7, expected 8";
- a planted 8th site: exit 1;
- restored: exit 0, with the hashes equal.

## 6. Ticket 54

`reservation-link.service.ts:164-165` is now covered. The create and revoke paths behind 54's ObjectId regex will reach a measured arm, not `isSet`, when 54 lands. 54 may land its reservation-link change after this branch merges, or together with it.

## 7. What ticket 60 must re-run

These lanes are not re-run here; that is ticket 60's wave. These are the 19 routes of causes A1 to A3:
- **A1 (accounting lane):** `admin/accounting/chart`, `ledger-accounts`, `opening-balances`.
- **A2 (inventory lane, and the POS products routes):** `admin|manager/units-of-measure`, `admin|manager/inventory/items` and `items/:itemId`, `admin|manager/pos/products` and `products/:productId`.
- **A3 (POS):** `admin|manager/pos/ledger`, `ledger/:tenantId`, `sales` (`?status=COMPLETED`).

After 54 lands, also re-run the reservation-link create and revoke routes. Money to compare on those runs: chart debit and credit, opening balances, shop-account balances (`amountOwed`, `grandTotal`, `amountPaid` under NOT_VOIDED_SALE), and product prices and stock on hand.
