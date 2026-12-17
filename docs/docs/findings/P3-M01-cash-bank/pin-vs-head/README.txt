#205 (P3 M01) write comparator, pin against head. as-run.sh, gen-scenarios.mjs, prep-fixture.cjs and
cash-bank-checksum.ts are one directory up.

final/  THE RUN OF RECORD: eighteen routes, pin ac54b6bf (p3/205-cash-bank-pin, tag p3-pin/cash-bank/2026-12-17,
        Express on MongoDB) against head 1c780860 (p3/205-cash-bank, NestJS on PostgreSQL) - trees.txt.
        Every route: preserved PASS x2, cmp 0, the money checksum over the seven tables equal on the two arms after
        both runs (verdicts.json). The two ruled files (admin POST and PUT /payment-methods, ruling 8) FAIL x2 as
        designed, cmp 0, checksums the same in both runs. The checksum was seen red once per table in
        bd-delete-admin/preserved/run1 (checksum-seen-red.json, "checksumSeenRed": true).
        Each ruling-8 scenario answers 500 on the pin (MongoDB's full unique index, the P2002 reaches the handler's
        catch-all) and 201 / 200 on the head (PostgreSQL's live-rows index); the other requests of the scenario
        answer alike.
        The first judge said FAIL (as-run-judge-before-write.log: the two new entries unmeasured). ruled-writes.ts
        --write then filled them from run 1 (ruled-writes-write-run.json, exit 3: a measurement, not a verdict); no
        earlier entry moved. The ruling text was then put in the judge's format ("17 Dec, #205 item 8: ...").
        Committed (9d74bcde), then JUDGE_ONLY=1 (as-run-judge.log, judge-trees.txt head 9d74bcde):
        ruled-writes.json PASS exit 0, identical 751, owner-ruled 92, unexplained, stale, changed and noRuling 0 in
        both runs. The four judge plants were red and named in both runs (judge-plants.json).
        judge-runs/ holds this run's two ruled routes plus P3-06's run of record (which already holds P3-05..P3-02),
        each route once, attributed by its reports' own route field (judge-runs.txt, 23 directories).
        scripts/owner-ruled-differences.json writesRunOfRecord points here. The next slice's as-run.sh copies this
        final/judge-runs/ in, as this one copied P3-06's.

final-merged-head/ (added after merging main 70f88b6e): the same sequence, pin ac54b6bf against head 652502d2, as-run-final-merged-head.log and as-run-judge-merged-head.log. 18/18 preserved PASS in both runs, cmp 0; the ruled PUT reports cmp 1 and the judge run 2 FAIL (changed 1) from the comparator numbering two same-named rows by a sha over their timestamps - ../README.txt FINDINGS 7. writesRunOfRecord stays on final/.

final-r11/ (after comparator R11, FINDINGS 7): pin 02381498 (ac54b6bf + R11, tag p3-pin/cash-bank/2026-12-17-r11) against head d8302f9e, ONLY the two ruled routes (pm-post-admin, pm-put-admin), RUNS=2, then JUDGE_ONLY: as-run-final-r11.log, as-run-judge-r11.log. Preserved PASS x2 cmp 0, ruled cmp 0 on both, judge PASS both runs. THE RUN OF RECORD (writesRunOfRecord) from here on; the 18-route evidence stays final/ and final-merged-head/.
old-numbering-at-head/: the same two routes with the old pin run.ts - both ruled cmp 1 (the plant). rejudge/: the committed runs of record re-judged, all identical.

After merging main 66b90bcb (#213, M25, which carries R11 itself): final-r11/ re-judged at head ff1a445b with as-run.sh now copying M25's run of record into judge-runs (28 routes): PASS both runs, identical 909, owner-ruled 99; rejudge/ re-done over seven committed runs of record including M25's - all identical.
