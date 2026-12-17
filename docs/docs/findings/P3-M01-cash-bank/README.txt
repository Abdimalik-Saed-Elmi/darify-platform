#205, P3 money slice M01 (plan phase-3/02-remaining-money.md section 3): the Cash & Bank core on NestJS.
/financial/accounts (4 writes), /financial/payment-methods (3) and /financial/bank-deposits (2), each on the admin and
the manager mount: 18 write registrations, 26 with the reads (13 routes a mount).

PIN   p3/205-cash-bank-pin ac54b6bf, tag p3-pin/cash-bank/2026-12-17 (Express on MongoDB).
HEAD  p3/205-cash-bank (NestJS on PostgreSQL); the run of record was served by 1c780860 (trees.txt in final/), the
      merged-head run by 652502d2 (trees.txt in final-merged-head/).

FILES HERE
as-run.sh               the exact sequence of the run of record (pin against head), kept so the reports recompute.
gen-scenarios.mjs       writes the 20 scenario files (apps/api/scripts/p2/write-comparator/scenarios-*-financial-*.json).
prep-fixture.cjs        the lane fixture addition: two accounts with no Opening Balance and one movement each; and the
                        fixture's binary float noise rounded to cents in the lane's source copy (see FINDINGS 1).
cash-bank-checksum.ts   the money checksum over seven tables (F3's money-checksum.ts helper).
final/                  THE RUN OF RECORD (a). pin-vs-head/README.txt says what it holds.
plants/                 (f) the real-PostgreSQL suite's plants: plants.cjs, plants.json, one JSON report per plant.
measure/                record() output of the race tests 5 and 7 and of test 8 (F2_MEASURE_OUT).
golden-master/          (d) the compares of CI's own golden-master outputs, trees.txt says which runs.

(a) COMPARATOR, every registration. Two runs of record, the pin ac54b6bf (Express on MongoDB) against:
    - head 1c780860 (before the main merge), pin-vs-head/final/ - writesRunOfRecord: 18/18 routes preserved PASS in
      both runs, the two reports byte-identical (cmp 0), checksums equal in both runs, checksumSeenRed true.
    - head 652502d2 (after merging main 70f88b6e, so the model set with Tenant, Lease, LeaseTenant), pin-vs-head/
      final-merged-head/ (review item 6): again 18/18 routes preserved PASS in both runs, cmp 0, checksums equal in
      both runs, checksumSeenRed true. as-run exited 1 for one reason only: the ruled PUT /payment-methods reports
      differ between run 1 and run 2 (cmp 1), and only in the numbering of two same-named rows - FINDINGS 7.
(b) CHECKSUM over Account, AccountTransaction, PaymentMethod, BankDeposit, LedgerAccount, JournalEntry, JournalLine,
    equal on both arms after every preserved run. Each table was seen red once, after the admin DELETE /bank-deposits
    route's preserved run 1 (checksum-seen-red.json there): a plant on the PostgreSQL arm (an amount + 0.01, or a flag
    flipped, for the two key-only tables), read back to have landed, the checksum red for THAT table, reverted, equal.
    It compares noise-free values only (FINDINGS 1); test 8 measures a noisy sum on PostgreSQL directly.
(c) RULED: owner ruling 8 (17 Dec, batch 2): a payment method's name is reusable once deleted. Two -ruled.json files
    (admin POST and PUT /payment-methods). Pin: 500 (MongoDB's PaymentMethod_companyId_name_key is a full unique index,
    the P2002 reaches each handler's catch-all). Head: 201 and 200 (PostgreSQL's payment_method_company_id_name_live_key
    is partial, is_deleted = false). Two writes entries in scripts/owner-ruled-differences.json, judged by
    ruled-writes.ts; writesRunOfRecord names the run of record (final-r11/, after R11 - FINDINGS 7).
    Judge at 9d74bcde on final/: PASS, both runs (identical 751, owner-ruled 92, 0 unexplained); its four plants red.
    Judge at 652502d2 on final-merged-head/: run 1 PASS (identical 751, owner-ruled 92); run 2 FAIL, changed 1 - the
    ruled PUT scenario's headSha, which hashes a report holding FINDINGS 7's labels. Its four plants red.
(d) GOLDEN MASTER: step "C1 bank deposit, account opening balance, deposit delete" appended
    (apps/api/scripts/golden-master/extensions/06-c1-bank-deposit.ts). golden-master/trees.txt names every output.
    - MongoDB main (70f88b6e) against head MongoDB: 31/31 identical, the 4 C1 files ADDED.
    - The Express PIN against head, both on MongoDB: 35/35 identical, the C1 files included - so a Transfer's 2xx, its
      delete and the second delete's 404, a self-Transfer refused, an Opening Balance set and refused again are
      compared Express against NestJS (review S3).
    - Head MongoDB against head PostgreSQL: 35/35 identical, PASS (CI's golden-master job, and locally from its output).
(e) REAL POSTGRESQL: apps/api/src/areas/books/cash-and-bank/cash-and-bank.postgres.test.ts, 8 tests, in CI's
    POSTGRES_SUITES (scripts/suite-shards.js, LEDGER_TOTALS_PG_URL):
    1 create an account (row, Opening Balance movement, Ledger Account, balanced entry, one transaction; a date
      after tomorrow - 2099-01-01 - refused and rolled back);
    2 set an Opening Balance (balance moves, the earlier movement re-based, posted; a second refused);
    3-4 a Transfer and its delete (both accounts, the entry; the delete reverses both and retires it);
    5 THE RACE: two concurrent Transfers into one Account - 140, running balances 100 then 140, B re-run;
    6a ruling 8; 6b an association's account is not deletable;
    7 #211 PINNED: two concurrent DELETEs of one Transfer (FINDINGS 6) - today's behaviour, the fix PR flips it;
    8 a noisy running balance, measured (FINDINGS 1).
(f) PLANTS, ten: each a textual mutation asserted to land (one anchor, the bytes changed), the named test red, the
    file restored to its exact bytes (sha256), the control run green (8/8). plants/plants.json. Nine mutate product
    code; one (test-schema-keeps-full-name-index) mutates the test's schema setup and says so. Two say what they do
    NOT break: source-account-refusal-skipped skips the controller's 400, and postCashAndBank still refuses the
    account (a second guard), so it breaks the answer, not the money; balance-set-not-incremented reddens the plain
    Transfer, and the race property itself is held by money-transaction-isolation-lowered (REPEATABLE READ ->
    READ COMMITTED: the race's B is no longer re-run).

FINDINGS
1. A float written as a PostgreSQL client parameter loses its last digit. Measured by test 8 (measure/): a client
   parameter 20757.399999999998 is stored 20757.4; an Account whose balance is 20757.399999999998 and receives 0.1
   holds the exact double sum 20757.499999999996 (the increment is computed in the database), while the movement's
   balanceAfter - the app writes back the balance it read, as a parameter - is stored 20757.5. So on PostgreSQL the
   running balance and the Account's balance can differ by one ulp; on MongoDB both are the exact double. Far below a
   cent (equal at cents), and the same shift the fixture loader showed: the demo fixture's Premier Bank balance
   (20757.399999999998 in MongoDB) reached PostgreSQL as 20757.4, which made the money checksum differ on every route
   before any write. prep-fixture.cjs rounds the lane's source copy to cents (each change listed in
   03b-prep-fixture.json), so the comparator proves noise-free arithmetic only. For the data migration (M1b) and the
   later money slices: float noise does not survive PostgreSQL byte for byte.
2. account-opening.service is NOT reached by these routes: the create and the opening-balance write use
   postOpeningBalance / postCashAndBankOpening (cash-and-bank-posting.service, event-postings.service). It is M10's.
3. Comparator judge changes (taken on the recommendation, the tooling being frozen; the review found both sound):
   R3 reads colon-separated embedded ids; R4 accepts an instant only when the request SENT it and both arms hold it
   on the same row and field (an Opening Balance movement's createdAt is the openingDate sent). judge.test.ts 15/15.
4. A Transfer POST 2xx names both accounts by id in its body, and ids differ by design across the arms (ADR-055), so
   the comparator reaches only its refusals; the 2xx is compared Express against NestJS by golden-master step C1
   (pin against head on MongoDB) and held on PostgreSQL by tests 3-4, 5 and 7.
5. The lane database is p202_m01 (run-lane.sh refuses a name not starting p202_), not m01_.
6. #211, a money defect in today's code, preserved by owner-ruled handling (port as-is, fix PR follows): two
   concurrent DELETEs of one Transfer both pass the live read (outside the transaction); undoTransfer never re-reads
   isDeleted, so B - waiting on A's account row, then re-run - posts a second reversal of both accounts, while
   reverseJournalEntry has nothing left to reverse and says nothing. Reproduced deterministically by test 7: a 750
   Transfer between accounts of 1000 and 2000, deleted twice at once, leaves 1750 and 1250 (each account off by 750
   against the ledger), four reversal movements, one reversing journal entry. The same code on Express/MongoDB.
7. The comparator numbers rows that share a natural key in an order that is a coin toss per run (frozen tooling,
   apps/api/scripts/p2/write-comparator/judge.ts:187-192): colliding rows are sorted by the sha256 of their content,
   and that content holds the rows' real createdAt/updatedAt. Ruling 8 makes a collision by design (a deleted
   "M01 Gone" and the renamed method of that name, on the PostgreSQL arm), so the ruled PUT /payment-methods report
   numbers them #1/#2 one way or the other. Swapping #1 and #2 in run 2 leaves only the order of the declared
   inserted list (which is sorted by label) different from run 1: statuses, rows, checksums equal. The first run
   of record had them the same way in both runs, by luck; the merged-head run did not, and the ruled-writes judge,
   whose headSha hashes the head report, then calls the entry "changed". Not money, not M01's code; the judge is
   frozen, and a change to its numbering could move other lanes' recorded headSha, so it is reported, not changed.
   Recommendation: sort colliding rows by their content with the db-clock instants left out (rows equal but for
   their times are then interchangeable, and the report the same whichever way they fall). writesRunOfRecord stays
   on final/ (judged PASS); final-merged-head/ is evidence for the merged model set. [Superseded by the R11 lines above.]
   FIXED by comparator R11 (M25's 0c0da8f9, #204, cherry-picked onto the pin as 02381498 - tag
   p3-pin/cash-bank/2026-12-17-r11 - and merged into the head): the sha leaves out the model's clockFields. Proved:
   - pin-vs-head/final-r11/ (pin 02381498 vs head d8302f9e, the two ruled routes, two runs each; judged again after
     merging main 66b90bcb (#213, M25) at head ff1a445b, judge-runs now M25's run of record + these two, 28 routes:
     PASS both runs, identical 909, owner-ruled 99, plants red; all four reports cmp 0): both ruled files
     cmp 0, the judge PASS in both runs (identical 751, owner-ruled 92, nothing changed - no re-measure needed), its
     four plants red. writesRunOfRecord points here now.
   - the plant, live: pin-vs-head/old-numbering-at-head/ is the same two routes with the OLD pin run.ts (the lane
     runs the pin's run.ts): both ruled files cmp 1. And R11's judge.test.ts pair (40 instants: one numbering with
     the clock left out; both numberings with it hashed): 24/24 on the pin and on the head.
   - pin-vs-head/rejudge/ (after the main merge): every committed run of record with judge-runs/ (M25, P3-03, P3-04,
     P3-05, P3-06, M01 final/
     and final-merged-head/), re-judged by the head's judge against the differences file of the commit that judged
     it: each report identical to the committed one bar the differences path. The ruled-writes judge reads the
     committed reports and does not import judge.ts, so R11 cannot move a recorded verdict or headSha.
