#227 item 1: two requests that post the same source, or reverse the same entry, at once.

The cases are apps/api/src/test-support/same-source-posting-cases.ts, run by
  apps/api/src/services/books/same-source-posting.race.postgres.test.ts   (LEDGER_TOTALS_PG_URL)
  apps/api/src/services/books/same-source-posting.mongo.test.ts           (TIER2_INDEX_TEST_URL)

measure/before-fix   PostgreSQL with the fix taken out (the fix-out plant): what each race saw. Its verdicts are
                     plants/fix-out.json.
measure/after-fix    both engines with the fix. vitest-*.json are the verdicts (the PostgreSQL one also holds #223's
                     cases and the unit test, the MongoDB one #223's cases).
plants/              run-plants.sh, one vitest JSON per plant, and plants.json (hashes and verdicts).
