#155 write comparator, pin against head. as-run.sh, pin.txt and pin-buildings.txt are one directory up.
attempt-1/         A ONE-ROUTE CONTROL, not the record: ONLY=admin-buildings-put SKIP_JUDGE=1, trees pin 4afe80ea /
                   head 5215d9dfc (trees.txt), exit 0. Preserved PASS x2, cmp 0, Unit and RentalProfile checksums equal
                   in both runs; ruled FAIL x2 (all four ruled scenarios differ: 200/400, 200/400, 500/500 with the
                   change rolled back on PostgreSQL, 200/400), cmp 0, ruled checksums the same in both runs.
                   The checksum was seen red on both tables in its preserved run 1 (checksum-seen-red.json, exit 0):
                   unit 401's annual rent 7800 -> 7800.01 on the RentalProfile, then on the Unit; each differed, each
                   reverted to 7800 and equal again.
attempt-2-killed/  The full run, stopped by the session's memory-pressure reaper during the first route's setup
                   (mongod started, source copied, nothing compared). Its mongod was stopped by PID and its database
                   dropped. Not a verdict.
final/            THE RUN OF RECORD: all twelve routes, trees pin 4afe80ea, buildings pin 01d500d4, head b0037378
                   (trees.txt). Every route: preserved PASS x2, cmp 0, Unit and RentalProfile checksums equal in both
                   runs; every ruled file (none for the two bulk-assign routes) FAIL x2 as designed, cmp 0, its
                   checksums the same in both runs (verdicts.json). checksumSeenRed true. The as-run exit was 1 only
                   because the judge then said changed 150: the 30 hand-written #155 entries had blank measured fields.
                   ruled-writes.ts --write filled them from run 1 (ruled-writes-write-run.json, exit 3, both runs
                   PASS after the fill; only entries 33-62 changed). JUDGE_ONLY=1 then: ruled-writes.json PASS exit 0,
                   identical 633, owner-ruled 63, unexplained/stale/changed/noRuling 0 in both runs; the four judge
                   plants red and named in both runs (judge-plants.json), the live differences file equal to HEAD.
                   The bulk-assign failing-audit rollback is not measured here; it is writesUnmeasured in
                   scripts/owner-ruled-differences.json, proven by unit-rulings.postgres.test.ts.
