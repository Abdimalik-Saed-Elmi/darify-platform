P3-5 (#170) - one named plant per door, each red on its named tests, each reverted. Run by plant.py (beside this
file) on 44c3ff01: the edit applied and asserted LANDED, vitest JSON with LEDGER_TOTALS_PG_URL on p3_170_scratch, then
git checkout -- <file> and git hash-object <file> compared with git rev-parse HEAD:<file>.

plant                                rule                                                  vitest exit  failed  reverted
unit-rent-cleared-reads-as-zero      a Unit's "" Rent read as 0 again (create, bulk, PUT)  1            8       hash == HEAD
default-rent-cleared-reads-as-zero   POST /buildings' "" or null default rent read as 0     1            2       hash == HEAD
