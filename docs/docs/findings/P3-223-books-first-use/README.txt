#223: two requests that are both the first to need a Ledger Account, the books settings or a letting guard.

The cases are apps/api/src/test-support/books-first-use-cases.ts, run by
  apps/api/src/services/books/books-first-use.race.postgres.test.ts   (LEDGER_TOTALS_PG_URL)
  apps/api/src/services/books/books-first-use.mongo.test.ts           (TIER2_INDEX_TEST_URL)

measure/before-fix   both engines at f56bd651. vitest-*.json is the verdict, the other files are what each race saw.
                     Case 5 is red there on both engines because the case itself named an account kind that does not
                     exist (corrected since); vitest-postgres.json also holds the two probes, red for the same reason.
measure/after-fix    both engines with the fix.
probe/               INSERT ... ON CONFLICT DO NOTHING under both isolation levels, and the test that ran it.
plants/              run-plants.sh, one vitest JSON per plant, and plants.json (hashes and verdicts).
