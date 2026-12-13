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
The run of record has not been made yet.
