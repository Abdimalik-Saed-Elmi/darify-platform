#170 write comparator, pin against head. as-run.sh, pin.txt and pin-buildings.txt are one directory up.
final/      THE RUN OF RECORD: ten routes, served head 895ad831 (only docs and the differences file changed after it).
            - POST .../units, POST .../units/bulk and PUT .../units/:unitId on /admin/buildings, /admin/branches and
              /manager/buildings, against pin p3/170-pin. Nine routes ran on fd3d414e (as-run-final.log;
              final/trees-nine-routes.txt). admin-branches-put ran on a7d27435 (as-run-final-resume.log,
              ONLY=admin-branches-put; final/trees.txt). a7d27435 differs from fd3d414e in ONE file,
              scenarios-admin-branches-units-put-ruled.json (git diff --stat fd3d414e a7d27435), so every other
              route's scenario files are byte-identical at both commits. Tags: p3-pin/cleared-rent-express/2026-12-14
              (fd3d414e) and p3-pin/cleared-rent-express/2026-12-14-r2 (a7d27435).
            - POST /api/v1/admin/buildings against its own pin p3/170-pin-buildings 0067abb9
              (tag p3-pin/cleared-rent-buildings-express/2026-12-14), four fresh runs.
            Every route: preserved PASS x2, cmp 0, Unit and RentalProfile checksums equal in both runs; every ruled
            file FAIL x2 as designed, cmp 0, checksums the same in both runs (verdicts.json). checksumSeenRed true
            (admin-buildings-post/preserved/run1/checksum-seen-red.json: Unit 401's annual rent plus one cent on the
            PostgreSQL arm, RentalProfile then Unit; each differed; each reverted and equal again).
            Each #170 ruled scenario answers the same status on both arms (201 or 200) and differs in the stored Rent:
            0 on the pin (Express), null on the head, on the Unit and its RentalProfile.
            The first judge said FAIL (entries unmeasured). ruled-writes.ts --write then filled the entries from
            run 1 (ruled-writes-write-run.json, exit 3: a measurement, not a verdict): the eleven #170 entries, plus the
            pinChecksum and headChecksum of the 36 #155 and #171 entries on these ten routes (each ruled file holds one
            more write); no headSha or status of theirs changed. Committed (fab8d935), then JUDGE_ONLY=1 (as-run-judge.log,
            judge-trees.txt): ruled-writes.json PASS exit 0, identical 696, owner-ruled 83, unexplained, stale, changed
            and noRuling 0 in both runs. The four judge plants were red and named in both runs (judge-plants.json).
            scripts/owner-ruled-differences.json's hash equals HEAD's after them.
            judge-runs/ holds this run's ten routes plus the committed runs of record of the routes it does not repeat
            (P3-04 final: the three DELETEs; P3-02 final: the unit-type routes).
attempt-1/  NOT A VERDICT (its README): the /admin/branches PUT scenarios wrote Unit G03 (floor 0), so both arms
            answered 400.
attempt-2-admin-branches-put/
            NOT A VERDICT: on fd3d414e the /admin/branches ruled PUT cleared Unit 104, which the same ruled file
            writes earlier (Express accepts those writes). Its row carried a wall-clock updatedAt, so ruled run 1 and
            run 2 differed (cmp 1, three timestamps). Fixed on a7d27435 (Unit 103, untouched by that file), and the
            route re-run whole into final/.
