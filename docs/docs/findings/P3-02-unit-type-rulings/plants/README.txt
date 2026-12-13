P3-2 (#146) - one named plant per rule, each red on its named test, each reverted.

Run by plant.py (the exact sequence): the edit applied and asserted LANDED (old text gone, new text present),
`npx vitest run <tests> --reporter=json --outputFile=plant-<name>.vitest.json`, then `git checkout -- <file>` and
`git hash-object <file>` compared with `git rev-parse HEAD:<file>`. plant-<name>.json holds the vitest exit code,
the failed tests by name, and both hashes. Run on 6a8454eb (13 Dec 2026).

plant                           rule                                     vitest exit  failed  reverted
strict-rate-reverted-to-loose   row 15: the schemas back on the loose    1            14      hash == HEAD
                                optionalNonNegRate
in-use-check-removed            row 14: the 409 while live Units use it  1            3       hash == HEAD
audit-outside-the-transaction   row 16: work run on the process client,  1            2       hash == HEAD
                                not in one transaction
batch-reads-deleted-names       row 15: the batch's names include        1            1       hash == HEAD
                                deleted types
count-includes-deleted-units    row 14: deleted Units counted as live    1            1       hash == HEAD
service-accepts-sub-cent        row 15: the service's two-decimal check  1            1       hash == HEAD

The four refusals of the ruled-writes judge are planted inside its own test
(apps/api/scripts/p2/write-comparator/ruled-writes-judge.test.ts, 7 of 7 pass): a pure judge, so its plants are
inputs. NOT YET DONE: the same four refusals planted through the as-run comparator runner, because the comparator
has not run for #146 (no comparator PostgreSQL container on this machine).
