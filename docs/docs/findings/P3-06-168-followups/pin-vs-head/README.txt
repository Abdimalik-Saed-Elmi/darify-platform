#168 item 2 write comparator, pin against head. as-run.sh and the three pin files are one directory up.
final/  THE RUN OF RECORD: seven routes, served head b7bfc49d (only docs and the differences file changed after it).
        Pins: p3/168-pin-unit-types b5de5b35, p3/168-pin-units becb9ac7, p3/168-pin-buildings d8e28bcd (trees.txt).
        Every route: preserved PASS x2, cmp 0, money checksums equal in both runs; every ruled file FAIL x2 as designed,
        cmp 0, checksums the same in both runs (verdicts.json). Both checksums were seen red: the UnitType one in
        admin-unit-types-post/preserved/run1 and the Unit/RentalProfile one in admin-buildings-post/preserved/run1
        (checksum-seen-red.json in each).
        Each #168 ruled scenario answers 201 or 200 on the pin (Express stores the amount; "12345678901234567.89" as
        12345678901234568) and 400 on the head, with nothing written.
        The first judge said FAIL (59 changed: the seven new entries unmeasured, and the checksums of the earlier
        entries on these routes, since each ruled file holds one more write). ruled-writes.ts --write then filled the
        entries from run 1 (ruled-writes-write-run.json, exit 3: a measurement, not a verdict): the seven #168 entries,
        and pinChecksum of 34 and headChecksum of 4 earlier entries (the 4 are the PUT /admin/unit-types entries: the
        new PUT scenario creates two types that the head writes too). No earlier entry's headSha or status moved.
        Committed (edd0d5f8), then JUDGE_ONLY=1 (as-run-judge.log, judge-trees.txt): ruled-writes.json PASS exit 0,
        identical 703, owner-ruled 90, unexplained, stale, changed and noRuling 0 in both runs. The four judge plants
        were red and named in both runs (judge-plants.json). The differences file's hash equals HEAD's after them.
        judge-runs/ holds this run's seven routes plus the committed runs of record of the routes it does not repeat
        (P3-05, P3-04, P3-03 and P3-02 finals), each attributed by its reports' own route field.
