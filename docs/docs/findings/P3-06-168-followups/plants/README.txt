P3-6 (#168 item 2) - one named plant per half of the change, each red on its named tests, each reverted. Run by
plant.py (beside this file) on the head the gates name: the edit applied and asserted LANDED, vitest JSON with
LEDGER_TOTALS_PG_URL on p3_168_scratch, then git checkout -- <file> and git hash-object <file> == git rev-parse HEAD:<file>.

plant                          what it takes back out                                vitest exit  failed  reverted
helper-bound-removed           strictMoneyAround's refusal above 999,999,999.99      1            18      hash == HEAD
helper-minus-zero-kept         strictMoneyAround's -0 -> 0                            1            1       hash == HEAD
domain-rate-bound-removed      the unit type domain rule's bound                     1            2       hash == HEAD
domain-rate-minus-zero-kept    the unit type domain rule's -0 -> 0                   1            1       hash == HEAD
