P3-6 (#168 item 2) - THE RED RUN, before the fix. The tests were committed in e49bab5b, whose four changed source files
(UnitTypeValidation.ts and the unit-type, unit and building domain files) equal main 41544d87. They were put in place
with `git checkout e49bab5b -- <the four files>`, each checked with git hash-object against e49bab5b's blob, and run
on real PostgreSQL (sukaan-pg 16, scratch database p3_168_scratch, dropped afterwards):

  LEDGER_TOTALS_PG_URL=postgresql://sukaan:sukaan@localhost:5432/p3_168_scratch npx vitest run \
    src/validation/admin/unit-type/strict-money-bound.test.ts src/areas/core/unit-type/unit-type-rulings.postgres.test.ts \
    src/validation/admin/unit-type/UnitTypeValidation.strict-rate.test.ts src/validation/admin/building/BuildingValidation.strict-money.test.ts \
    src/areas/core/unit-type/application/unit-type-services.test.ts src/areas/core/unit/application/unit-services.test.ts \
    src/areas/core/building/application/create-building.test.ts --reporter=json --outputFile=<this dir>/red.vitest.json

vitest exit 1; 152 tests, 128 passed, 24 failed (red.vitest.json). The 24 failures are the new #168 tests and nothing
else: above-the-bound values accepted by every schema (unit type rate, the six Unit money keys, the default rent),
-0 handed on as -0, the domain rules accepting above the bound, and on PostgreSQL a 1e306 rate created and -0 stored.
The source was restored with `git checkout HEAD -- apps/api/src` before the green run.
