# core-admin FAILED: 33 declared classes on GET /api/v1/admin/units moved

**Reported, not re-declared.** `core-admin` exit **1**, comparator verdict **FAIL**, tree held still
(`core-admin/00-tree-verdict.txt`). 0 undeclared, 0 stale, 0 stale classes, **33 classes moved**
(`core-admin/comparator-report-run1.json`, `judgement.classesChanged`; `core-admin/comparator-run1.log`).
503 comparisons. A FAIL ends the driver, so there is no run 2.

All 33 classes are on one route, **`GET /api/v1/admin/units`**: one per field of `/data/[]/...`
(`id`, `buildingId`, `floorNumber`, `unitNumber`, `monthlyRent`, `annualRent`, `unitTypeCatalog/*`,
and so on). They are declared in `apps/api/scripts/m2/expected-differences-core-admin.json` as the
route's row-order difference: `listCompanyUnits` sorts by `buildingId` first, an id column whose
value the migration replaces (ObjectId on MongoDB, cuid on PostgreSQL), so the same 48 units come back
in a different order and every row lands at a different index. Each class is pinned by `membersSha`.

After the backfill **every class has the same member count as recorded** (for example `/data/[]/id`
still 48), but the pinned content no longer matches: the rows now land at different positions than
the ones recorded (for example `/data/12/floorNumber` is 4 on MongoDB and 3 on PostgreSQL;
`/data/16/floorNumber` is 0 against 2). The likeliest reading is that the normalisation changed
how MongoDB orders rows inside a building (the `floorNumber` / `unitNumber` keys now hold explicit
nulls), but **that is not measured here**. The run measures only that the pinned order moved.

`/api/v1/admin/units` is in neither `scripts/held-routes.json` nor
`scripts/owner-ruled-differences.json`. Re-declaring these classes, or holding the route, is the
owner's decision with its own evidence.
