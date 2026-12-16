P2-14 (issue #189) - the reference lists on NestJS. Evidence index.

ROUTES. Units of measure, suppliers, inventory (supply) categories and shop (POS product) categories, on the admin
and manager mounts: 20 writes and 10 reads. Each Express registration is deleted in this PR.
  /{admin,manager}/units-of-measure        GET, POST, PATCH /:unitId      src/areas/stock/reference-lists
  /{admin,manager}/suppliers               GET, POST, PATCH /:supplierId  src/areas/stock/reference-lists
  /{admin,manager}/inventory/categories    GET, POST, GET/PUT/DELETE /:id src/areas/stock/reference-lists
  /{admin,manager}/pos/products/categories GET, POST, PUT/DELETE /:id     src/areas/shop/product-category
No route in scope writes money (core-writes classes RL1-RL10, observed at the pin: gates/observe-at-pin.log).
These stay on Express for Phase 3, carved out in scripts/p2/core-writes/module.ts:
  - the supplies' writes (/inventory/items...);
  - the shop products' writes (/pos/products...).

PIN. Branch p2/189-reference-lists-pin and tag p2-pin/reference-lists/2026-12-16, both at bb7a8ac6.
  83dcbbfc  scenarios, bindings, model set, core-writes observation (gates/observe-at-pin.log, gates/core-writes-gate-at-pin.json PASS)
  53f3c1cc  the #117 name cap (200) on the Express category writes; reference-lists-handover.test.ts and its recording
            (gates/handover-record-at-pin.json)
  12d13cc3  bindings.ts repaired - see FINDING 1
  bb7a8ac6  the Express-vs-Express dry runs (below) and the admin-uom-patch scenario fix (FINDING 2)

DRY RUNS AT THE PIN (Express against Express; DRY=1 RUNS=1):
  dry-attempt1-bindings-did-not-compile/   CANNOT ANSWER: TS1109 in bindings.ts (FINDING 1)
  dry-uncapped/                            the two category controllers as at 83dcbbfc (no cap), admin-icat-post:
                                           FAIL - refuse-name-longer-than-a-btree-entry 201 on MongoDB, 500 on PostgreSQL
                                           (the PostgreSQL 500 the cap removes); refuse-name-over-two-hundred 201/201
  dry-capped/                              at 12d13cc3: admin-uom-post PASS; admin-uom-patch FAIL on
                                           deactivate-then-activate (FINDING 2), which stopped the run
  dry-uom-patch-setup-cannot-answer/       the first fix (a setup edit) - CANNOT ANSWER, see FINDING 2
  dry-capped-uom-patch-fixed/              at bb7a8ac6: admin-uom-patch PASS
  The full 20-route dry run was not completed. Under the 16 Dec emergency rule (ONE comparator run for a no-money
  slice), the run of record below is that one run; it serves PostgreSQL on arm B for every route.

RUN OF RECORD: reports/  (pin bb7a8ac6, head 224f8420 - trees.txt; every arm's identity.txt: dirty false)
  PIN_SHA=bb7a8ac6 RUNS=1 bash as-run.sh /c/dev/w189-pin /c/dev/w189 reports /c/dev/w189-dbh
  verdicts.json: 20 routes, run 1 PASS exit 0 each; as-run.exit 0. One run, no cmp (emergency rule, 16 Dec).
  as-run.sh was changed at 224f8420 to record a route's FAIL and go on; a cannot-answer still stops.

GATES AT HEAD: gates/head-wip/ (every .exit file is 0 except the first attempts, which were re-run and overwritten):
  tsc.exit, tsc-lanes.exit           at 2176ed86
  handover-verify.json               src/gateway/reference-lists-handover.test.ts in verify mode: success true
  route-inventory.exit               scripts/m2/route-inventory.json: writes 451 -> 431, reads 452 (the ten reads are
                                     NestJS's, claimed through the lanes' `ported`)
  core-writes-gate.json              PASS, 7 registrations (the money carve-outs); prove-gate exit 0
  reach-plain.json                   PASS; reach prove-gate exit 0
  (core-writes-write/reach-write: the regeneration runs)

NOT DONE, stated plainly:
  - The read lanes were not retaken (P2-13 did not retake them either). The ten reads are proven by:
    the handover test (Express answers recorded at the pin, NestJS verified against them at head);
    gateway-read-sweep.test.ts; CI's tsc-lanes and coverage.
  - The suite shards were not run locally: since 16 Dec CI runs on GitHub-hosted runners, and the PR's green CI
    run is the suite proof. CI's coverage replaces the fresh-clone coverage run (emergency rule).

FINDINGS
  1. The write comparator has not compiled on main since 8 Dec. The #153 merge 39b78978 dropped two things from
     scripts/p2/write-comparator/bindings.ts: companyOverrideBindings' closing "}" and the "/*" that opens the #110
     comment. Repaired at 12d13cc3. P2-13's run of record is not affected: its lane tree c2020103 predates the merge.
  2. Judge R4 masks a response's @updatedAt only through a row that still holds that instant. So two 2xx writes of
     one row in one scenario fail on the clock alone. The two PATCHes were replaced by one. A setup edit cannot
     name a row through its companyId either: run.ts matches a setup `where` by literal value, and companyId is an
     ObjectId on MongoDB.
  3. ensureStockSetup (GET and POST /units-of-measure) may write Units of Measure and items' base units once per
     Company per process. Nothing compares those writes (not money).
  4. A soft-deleted category's name can be created again on PostgreSQL (partial unique index): 400 on MongoDB vs
     201 on PostgreSQL, if the stores ever disagree on a deleted row. Recorded, not exercised by the fixture.
  5. The #117 cap is on these category writes. The live sukaan-api categories are uncapped, and so are
     inventory_item and sale_product names (Phase 3).
