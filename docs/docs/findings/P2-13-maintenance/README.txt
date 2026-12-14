P2-13 (issue #163) - the fifteen maintenance-request writes on NestJS. Evidence index.

RUN OF RECORD (after merging origin/main 5523b184): reports-merged/
  PIN_SHA=c2020103 bash as-run.sh /c/dev/w163-pin /c/dev/w163 reports-merged /c/dev/w163-cmp3-db
  trees.txt: pin c2020103, head 14583300 (apps/ tree identical to merge 609ff407). as-run.exit: 0.
  verdicts.json: 15 routes, each run 1 PASS, run 2 PASS, cmp 0; <slug>/cmp-run1-run2.txt per route.

WHY ALL FIFTEEN WERE RE-RUN, not only the nine left over. The merge brought two files that the maintenance
writes import:
  git diff e9d50cda 609ff407 -- apps/api/src/lib/audit-log-writer.ts apps/api/src/validation/admin/building/BuildingValidation.ts
audit-log-writer.ts gained an optional client parameter (default: the process's client) and BuildingValidation.ts
changed only unit and building money schemas, not the maintenance ones. Neither should change a maintenance answer,
but both are on the path, so the six routes that passed at 87b28382 (reports/) were run again with the other nine
rather than argued. reports/ and the killed attempts stay as history:
  reports-run1-killed/      run 1, killed by host memory pressure (pre-merge)
  reports/                  run 2, killed at route 7; 6 routes PASS/PASS/cmp 0 at 87b28382 (pre-merge)
  reports-resume-a-killed/  resume A at e9d50cda, killed in admin-buildings-delete; 2 routes PASS/PASS/cmp 0. Not judged.

PLANT (on the side of the claim): plants/description-on-create/
  plant.diff appends " [PLANT]" to the description the NestJS store writes on create. One route, one run
  (ONLY=admin-buildings-post RUNS=1 DRY=1): as-run exit 1, report FAIL exit 1, 5 of 31 scenarios red, the head arm
  serving dirty. Reverted: git hash-object == git rev-parse HEAD:<file> (reverted.txt, plant.json).

RULED-WRITES JUDGE: ruled-writes/
  This is a preserve-only slice: no maintenance scenario file is a -ruled.json, and scripts/owner-ruled-differences.json
  names no maintenance route (no-maintenance-entry.json: 0 entries; raw grep count 0). The judge, run over
  reports-merged, answers CANNOT ANSWER exit 2 (ruled-writes.json) because there is no ruled/ run to judge. That is
  the correct answer for this slice, so no --write and no judge plants: there is no entry to measure or to plant.
  The verdict for these routes is the comparator's own: every scenario identical.

GATES on the merged head: gates/merged-609ff407/ (tsc, tsc-lanes, reach, core-writes gate, prove-gate: exit 0 each).
SUITE on the merged head: gates/suite-shards-merged/ (verdict.json).
