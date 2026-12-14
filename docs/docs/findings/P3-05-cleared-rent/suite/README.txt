P3-5 (#170) full suite: node apps/api/scripts/suite-shards.js --no-mongo --no-postgres --out=<this dir>, run on a5a6e2d8
(14 Dec 2026), exit 0. verdict.json: pass true, 394 of 394 expected files ran, 4200 tests, nothing missing, duplicated
or broken. Under --no-postgres the three real-PostgreSQL suites are declared skips; the one #170 changes
(unit-rulings.postgres.test.ts) ran on sukaan-pg in ../gates/green.vitest.json (88/88, with unit-type-rulings) and in
each plant (../plants/).
