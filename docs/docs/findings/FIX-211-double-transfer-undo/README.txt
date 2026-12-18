FIX #211 - two concurrent DELETEs of one Transfer reversed the accounts twice. Base: origin/main b3b11f90 (#209 merged).

THE FIX: apps/api/src/services/books/event-postings.service.ts undoTransfer claims the Transfer first, inside the
transaction (bankDeposit.updateMany where isDeleted=false -> isDeleted=true) and goes on only when count is 1; it
returns true/false. The infrastructure (service.cash-and-bank-books.ts) returns that; the controller answers false
404 "Transfer not found", the sequential second DELETE's answer. Port interface: Promise<void> -> Promise<boolean>.

FILES
  LIVE-PATCH.md                    the same change for the live Express app (sukaan-api), and how to verify it.
  check-duplicate-reversals.md     the read-only production check (mongosh aggregate) and how to read it.
  check-run.txt                    the check on sukaan_b23_test (read-only): 0 rows, exit 0.
  check-control-run.txt            the check on scratch p202_f211_check, seeded by f211-check-control-seed.js: 1 row.
  check-control-seed.txt           the seed's output.  check-block.sha256: the block as extracted from the .md.
  f211-plants.cjs                  the plant runner (P3-M01 plants.cjs pattern).
  plants/                          control.json (9/9) and one vitest JSON report per plant, plants.json the verdict:
                                     fix-reverted           the 4 product files at b3b11f90 bytes -> 7 and 7b red
                                     claim-not-conditional  isDeleted:false dropped from the claim -> 7 red
                                     loser-answered-200     the controller ignores false -> 7b red
                                   every mutated file restored to its exact bytes (sha256 asserted in plants.json).
  measure/                         the fixed suite once more with F2_MEASURE_OUT: suite.json 9/9, and the race record
                                   m01-two-transfer-deletes-one-transfer.json: A true, B false, attempts A1 B2, B's
                                   first attempt P2034 on the claim, balances [1000, 2000], 2 reversal movements.
  unit/event-postings.json         the FakePrisma unit suite, 12/12 (a second undo returns false, writes nothing).
  m01-plants/                      the ten P3-M01 plants re-run against the fixed code (plants.json).
  exit-codes.txt                   every step's exit code. Verdicts are these and the JSON reports, never log text.

Run (inside one heavy-lock slot): LEDGER_TOTALS_PG_URL=postgresql://sukaan:sukaan@localhost:5432/p202_f211
  node docs/docs/findings/FIX-211-double-transfer-undo/f211-plants.cjs <worktree> <outdir> b3b11f903814ccbde2659fe81dd068bcd7b53449
