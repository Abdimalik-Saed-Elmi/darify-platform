P3-6 (#168) full suite: node apps/api/scripts/suite-shards.js --no-mongo --no-postgres --out=<abs dir>, run on 8d5ff226
(15 Dec 2026), exit 0. verdict.json: pass true, 395 of 395 expected files ran, 4228 tests, nothing missing, duplicated,
not in the suite or broken. Under --no-postgres the three real-PostgreSQL suites are declared skips; the two #168
touches (unit-type-rulings.postgres.test.ts, unit-rulings.postgres.test.ts) ran on sukaan-pg in ../gates/green.vitest.json
(169/169) and in each plant (../plants/).
