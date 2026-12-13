#146 write comparator, pin against head, unit types (8 routes). as-run.sh and pin.txt are one directory up.
final/                         THE RUN OF RECORD. pin 1e168e69, head e290a795 (trees.txt), as-run exit 0 (as-run.log):
                               every route preserved PASS x2, cmp 0, UnitType money checksum equal; ruled FAIL x2, cmp 0,
                               ruled checksums the same in both runs; a planted cent seen red and reverted
                               (admin-post/preserved/run1/checksum-seen-red.json). verdicts.json holds one line per route.
                               The judge pass (as-run-judge.log, judge-trees.txt: head bcc6a231, after the measured
                               entries were committed) is ruled-writes.json: PASS, identical 265, owner-ruled 33,
                               unexplained 0 in both runs; judge-plants.json and judge-plants/: unexplained, stale,
                               changed and no-ruling each exit 1 and named in both runs.
                               ruled-writes-write-run1.json is the --write pass that filled the 33 entries from run 1.
attempt-1/, attempt-2/         Runs that are not the record, kept as run; each README.txt says why.
attempt-3-admin-bulk-control/  The control for attempt 2's fix, on the record's trees.
