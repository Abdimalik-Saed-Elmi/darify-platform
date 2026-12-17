#205, P3 money slice M01 (plan phase-3/02-remaining-money.md section 3): the Cash & Bank core on NestJS.
/financial/accounts (4 writes), /financial/payment-methods (3) and /financial/bank-deposits (2), each on the admin and
the manager mount: 18 write registrations, 26 with the reads (13 routes a mount).

PIN   p3/205-cash-bank-pin ac54b6bf, tag p3-pin/cash-bank/2026-12-17 (Express on MongoDB).
HEAD  p3/205-cash-bank (NestJS on PostgreSQL); the run of record was served by 1c780860 (trees.txt in final/).

FILES HERE
as-run.sh               the exact sequence of the run of record (pin against head), kept so the reports recompute.
gen-scenarios.mjs       writes the 20 scenario files (apps/api/scripts/p2/write-comparator/scenarios-*-financial-*.json).
prep-fixture.cjs        the lane fixture addition: two accounts with no Opening Balance and one movement each; and the
                        fixture's binary float noise rounded to cents in the lane's source copy (see FINDINGS 1).
cash-bank-checksum.ts   the money checksum over seven tables (F3's money-checksum.ts helper).
final/                  THE RUN OF RECORD (a). pin-vs-head/README.txt says what it holds.
plants/                 (f) the real-PostgreSQL suite's plants: plants.cjs, plants.json, one JSON report per plant.
golden-master/          (d) the compares of CI's own golden-master outputs, trees.txt says which runs.

(a) COMPARATOR, every registration. 18/18 routes: preserved PASS in both runs, the two reports byte-identical (cmp 0) - pin-vs-head/final/verdicts.json.
(b) CHECKSUM over Account, AccountTransaction, PaymentMethod, BankDeposit, LedgerAccount, JournalEntry, JournalLine,
    equal on both arms after every preserved run. Each table was seen red once, after the admin DELETE /bank-deposits
    route's preserved run 1 (final/bd-delete-admin/preserved/run1/checksum-seen-red.json): a plant on the PostgreSQL
    arm (an amount + 0.01, or a flag flipped, for the two key-only tables), read back to have landed, the checksum red
    for THAT table, reverted, equal again.
(c) RULED: owner ruling 8 (17 Dec, batch 2): a payment method's name is reusable once deleted. Two -ruled.json files
    (admin POST and PUT /payment-methods). Pin: 500 (MongoDB's PaymentMethod_companyId_name_key is a full unique index,
    the P2002 reaches each handler's catch-all). Head: 201 and 200 (PostgreSQL's payment_method_company_id_name_live_key
    is partial, is_deleted = false). Two writes entries in scripts/owner-ruled-differences.json, judged by
    ruled-writes.ts; writesRunOfRecord points at final/. Judge PASS (identical 751, owner-ruled 92, 0 unexplained); its four plants red.
(d) GOLDEN MASTER: step "C1 bank deposit, account opening balance, deposit delete" appended
    (apps/api/scripts/golden-master/extensions/06-c1-bank-deposit.ts). MongoDB main (70f88b6e) against head MongoDB: 31/31 identical, the 4 C1 files ADDED. Head MongoDB against head PostgreSQL: 35/35 identical, PASS (CI run 50014700722 and locally from its artifacts). NOT YET: the C1 step on the Express pin against head, so a Transfer 2xx is not yet compared Express against NestJS (review S3).
(e) REAL POSTGRESQL: apps/api/src/areas/books/cash-and-bank/cash-and-bank.postgres.test.ts, every money 2xx:
    1 create an account (row, Opening Balance movement, Ledger Account, balanced entry, one transaction);
    2 set an Opening Balance (balance moves, the earlier movement re-based, posted; a second refused);
    3-4 a Transfer and its delete (both accounts, the entry; the delete reverses both and retires it);
    5 THE RACE: two concurrent Transfers into one Account - 140, two movements with running balances 100 and 140;
    6a ruling 8 (a deleted method's name reusable; the live name refused, 500 as Express); 6b an association's
       account is not deletable. In CI's POSTGRES_SUITES (scripts/suite-shards.js, LEDGER_TOTALS_PG_URL).
(f) PLANTS, nine, each one money rule: the textual mutation asserted to land (bytes changed, one anchor), the named
    test red, the file restored to its exact bytes (sha256), the control run green. plants/plants.json.

FINDINGS
1. The PostgreSQL fixture loader shifts a float by one ulp. The demo fixture's Premier Bank balance is
   20757.399999999998 in MongoDB; scripts/m2/fixture-lane.ts writes it through Prisma as 20757.4. So the money
   checksum differed on every route before any write. Not M01's code and not a money defect of today's code (the
   value is float noise of the legacy arithmetic either way); prep-fixture.cjs rounds the lane's source copy to cents
   so both arms load the same value. An observation for the data migration (M1b): float noise in production balances
   will not survive the load byte for byte.
2. account-opening.service is NOT reached by these routes: the create and the opening-balance write use
   postOpeningBalance / postCashAndBankOpening (cash-and-bank-posting.service, event-postings.service). It is M10's.
3. Comparator judge changes (taken on the recommendation, flagged for review since the tooling is frozen):
   R3 reads colon-separated embedded ids; R4 accepts an instant only when the request SENT it and both arms hold it
   on the same row and field (an Opening Balance movement's createdAt is the openingDate sent). judge.test.ts 15/15.
4. A Transfer POST 2xx names both accounts by id in its body, and ids differ by design across the arms (ADR-055), so
   the comparator reaches only its refusals; the 2xx is proven by the golden master's step C1 and test 3-4.
5. The lane database is p202_m01 (run-lane.sh refuses a name not starting p202_), not m01_.
6. A REAL MONEY DEFECT IN TODAY'S CODE, found by the review (by reading; not yet reproduced): two concurrent DELETEs of one Transfer both pass the live read (outside the transaction), and undoTransfer never re-reads isDeleted, so both post a reversal of both accounts; reverseJournalEntry finds nothing the second time and stays silent. Cash & Bank ends reversed twice, the ledger once. Same on Express/MongoDB. Not fixed here (wrap-only port): reported for a ruling.
