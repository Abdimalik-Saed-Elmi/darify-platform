P3-3 (#155) - one named plant per rule, each red on its named test, each reverted.

Run by plant.py (beside this file; the exact sequence): the edit applied and asserted LANDED (old text gone, new text
present), `npx vitest run <tests> --reporter=json --outputFile=plant-<name>.vitest.json` with LEDGER_TOTALS_PG_URL
naming a scratch database on the sukaan-pg container (so unit-rulings.postgres.test.ts runs on real PostgreSQL), then
`git checkout -- <file>` and `git hash-object <file>` compared with `git rev-parse HEAD:<file>`. plant-<name>.json
holds the vitest exit code, the failed tests by name and both hashes. Run on 016d0dd8 (13 Dec 2026).

plant                           rule                                          vitest exit  failed  reverted
no-for-update-on-delete         the race: DELETE /unit-types takes no row     1            4       hash == HEAD
                                lock before it counts
no-for-share-on-assign          the race: a unit write reads the type         1            4       hash == HEAD
                                without FOR SHARE
type-recheck-ignored-on-update  the race: update locks, but ignores that the  1            2       hash == HEAD
                                type is gone
work-outside-the-transaction    row 16: the unit write on the process client, 1            9       hash == HEAD
                                not in the audit row's transaction
audit-outside-the-transaction   row 16: the audit trail on the process        1            1       hash == HEAD
                                client, not the transaction's
service-accepts-sub-cent        row 15: the service's two-decimal check       1            2       hash == HEAD
strict-money-reverted-to-loose  row 15: the unit schemas' rents back on the   1            12      hash == HEAD
                                loose coerce
default-rent-check-removed      row 15: POST /buildings' service check of     1            1       hash == HEAD
                                the default rent

THE RACE IS RED WITHOUT EITHER LOCK: no-for-update-on-delete and no-for-share-on-assign each fail all four race tests
of src/areas/core/unit/unit-rulings.postgres.test.ts on real PostgreSQL (writer first: create, edit, bulk
reassignment; delete first) - each ends with a live Unit on a deleted type, or a delete that resolved.

READ WITH CARE: audit-outside-the-transaction is red only in units-handover.test.ts (the in-process fake), not on
real PostgreSQL. Binding the audit trail to the process client still rolls the unit write back when the audit write
FAILS, because the failure propagates out of the transaction's work; what it loses is an audit row that commits
while the write rolls back, which no unit path here can produce (the audit row is the transaction's last write). The
row 16 property the owner ruled - no change without its audit row - is the one work-outside-the-transaction plants,
and it is red on PostgreSQL (row 16, edit; row 16, bulk reassignment) and in the handover.

The four refusals of the ruled-writes judge are planted through the as-run comparator runner: see
pin-vs-head/<run>/judge-plants.json.
