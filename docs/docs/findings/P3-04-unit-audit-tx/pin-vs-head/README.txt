#171 write comparator, pin against head. as-run.sh and pin.txt are one directory up.
final/      THE RUN OF RECORD: the nine routes (POST .../units, POST .../units/bulk, DELETE .../units/:unitId on
            /admin/buildings, /admin/branches and /manager/buildings), pin 4eb54957 (branch p3/171-pin, tag
            p3-pin/unit-audit-tx-express/2026-12-14), head 5fbd3de3 (trees.txt). as-run-final.log is the full run;
            as-run-final-resume.log the re-run of manager-buildings-bulk (ONLY=manager-buildings-bulk).
            Every route: preserved PASS x2, cmp 0, Unit and RentalProfile checksums equal in both runs; every ruled
            file FAIL x2 as designed, cmp 0, its checksums the same in both runs (verdicts.json). checksumSeenRed true
            (admin-buildings-post/preserved/run1/checksum-seen-red.json: unit 401's annual rent plus one cent on the
            PostgreSQL arm, RentalProfile then Unit; each differed, each reverted and equal again).
            In every ruled file partial-failure-audit-write answers 500 on both arms; the pin is left with the
            Unit(s) written or deleted, the head with the fixture's Units (Unit checksum f2d5801b... 48 on the head
            after each ruled file).
            The judge first said no ruling 9 (the first #171 wording did not match RULING_FORMAT); reworded
            '13 Dec, #171 item 1: ...'. ruled-writes.ts --write then filled the entries from run 1
            (ruled-writes-write-run.json, exit 3 - a measurement, not a verdict): the nine #171 entries, and the
            pinChecksum of the fifteen #155 create and bulk entries (the pin arm now also half-writes
            partial-failure-audit-write's Units); no head checksum changed. Committed (a5dc6411), then JUDGE_ONLY=1
            (as-run-judge.log, judge-trees.txt): ruled-writes.json PASS exit 0, identical 687, owner-ruled 72,
            unexplained/stale/changed/noRuling 0 in both runs; the four judge plants red and named in both runs
            (judge-plants.json); scripts/owner-ruled-differences.json's hash equal to HEAD's after them.
            judge-runs/ = this run's nine routes plus the committed runs of record of the routes it does not repeat
            (P3-03 final: the three PUTs and POST /admin/buildings; P3-02 final: the unit-type routes).
attempt-1-manager-buildings-bulk/
            Not a verdict: manager-buildings-bulk's first run lost preserved run 2 to run.ts 'fetch failed'
            (CANNOT ANSWER exit 2) with both arms still up and answering; its verdict line was moved here from
            final/verdicts.json and the route re-run whole.
