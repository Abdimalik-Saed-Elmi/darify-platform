P3-5 (#170) - THE RED RUN, before the fix. The tests were committed in 1b353cf0 on a tree whose request schemas
(BuildingValidation.ts, UnitTypeValidation.ts) equal main a89750b8 ("" read as 0), and run on real PostgreSQL
(sukaan-pg 16, scratch database p3_170_scratch, dropped afterwards):

  LEDGER_TOTALS_PG_URL=postgresql://sukaan:sukaan@localhost:5432/p3_170_scratch npx vitest run \
    src/areas/core/unit/unit-rulings.postgres.test.ts src/validation/admin/building/BuildingValidation.strict-money.test.ts \
    src/areas/core/building/application/create-building.test.ts --reporter=json --outputFile=<this dir>/red.vitest.json

vitest exit 1; 81 tests, 71 passed, 10 failed (red.vitest.json). Red per path, each on the stored value:
  create (PostgreSQL)    Unit and RentalProfile Rents [0,0,0,0,0], expected [null,null,null,0,0]
  bulk create (PostgreSQL)  Rents 0 where null was expected, Unit and RentalProfile
  PUT (PostgreSQL)       Unit and RentalProfile Rents [0,0,0,0,0], expected [null,null,null,null,0]
  the request schemas    each of the five Rents: "" parsed as 0, expected null (5 tests); defaultMonthlyRent "" -> 0
  POST /buildings        CreateBuilding through buildingCreateSchema: "" reached the Unit generation as 0
