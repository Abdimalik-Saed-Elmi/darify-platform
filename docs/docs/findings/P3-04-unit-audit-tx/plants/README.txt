P3-4 (#171) - one named plant per path, each red on its named tests, each reverted.

Run by plant.py (beside this file; the exact sequence) on 79780efe (14 Dec 2026): the edit applied and asserted
LANDED (old text gone, new text present), `npx vitest run <tests> --reporter=json --outputFile=plant-<name>.vitest.json`
with LEDGER_TOTALS_PG_URL naming the scratch database p3_171_scratch on the sukaan-pg container (so
unit-rulings.postgres.test.ts runs on real PostgreSQL), then `git checkout -- <file>` and `git hash-object <file>`
compared with `git rev-parse HEAD:<file>`. plant-<name>.json holds the vitest exit code, the failed tests by name and
both hashes. Each plant puts ONE path's audit row back where Express wrote it: after the write's transaction has
committed, in a transaction of its own.

plant                                rule                                              vitest exit  failed  reverted
create-audit-after-the-transaction   a create's audit row after its transaction        1            4       hash == HEAD
bulk-audit-after-the-transaction     a bulk create's audit row after its transaction   1            2       hash == HEAD
delete-audit-after-the-transaction   a delete's audit row after the mark commits       1            3       hash == HEAD

Each is red on real PostgreSQL (#171, create / bulk create / delete in unit-rulings.postgres.test.ts) and in the
services' stateful fake (unit-services.test.ts); the create plant is red in units-handover.test.ts too (its RULED
entry no longer answers its hand-written rows; the bulk create's and the delete's failing audit have no scenario in
that recording). The comparator's own plants (the money checksum seen red; the judge's four refusals) are in
pin-vs-head/<run>/.
