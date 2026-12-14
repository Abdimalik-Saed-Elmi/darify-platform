P3-4 (#171) - THE RED RUN, before the fix. The three rollback tests were added to
apps/api/src/areas/core/unit/unit-rulings.postgres.test.ts on a tree whose apps/api/src equals main 542fc556
(the audit row of create, bulk create and delete still written AFTER the write, outside its transaction) and run on
real PostgreSQL (sukaan-pg 16, scratch database p3_171_scratch):

  LEDGER_TOTALS_PG_URL=postgresql://sukaan:sukaan@localhost:5432/p3_171_scratch \
    npx vitest run src/areas/core/unit/unit-rulings.postgres.test.ts --reporter=json --outputFile=<this dir>/unit-rulings-red.vitest.json

vitest exit 1; 11 passed, 3 failed (unit-rulings-red.vitest.json). Each failing test got PAST its first assertion
(the call was refused by the planted CHECK on audit_log - the audit write failed inside PostgreSQL) and failed on the
state it left, so each is red for the reason it names:
  #171, create       the Unit "Doomed C" exists (expected undefined)
  #171, bulk create  the Unit "Doomed K1" exists (expected undefined)
  #171, delete       the Unit "Doomed D" is_deleted true (expected false)
