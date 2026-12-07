#!/usr/bin/env bash
# #108 evidence: the read lane m2-hrm-branches-module as run (7 Dec 2026) from the worktree root at 82fb139f
# (p2/108-units after merging origin/main 3a87d69c), under the machine-wide heavy lock, on scratch resources only;
# its PostgreSQL database was dropped after. The /branches/:branchId/units reads this lane serves are NestJS's here
# (lanes/m2-hrm-branches-module.ts `ported`), through src/routes/nest/ported-routes.ts behind the harness's header
# authentication. The comparator ran TWICE (the script's default steps include compare2): both reports and the
# stability check are beside this.
# Result: PASS/PASS, 63 comparisons each, stable (11-stability.txt); the reads wrote nothing (reads-wrote-nothing.txt).
set -u
SP=${SP:?the scratch directory}
RETAKE_LANE=m2-hrm-branches-module P66_MONGO_PORT=27812 P66_REPLSET=p202w108h P66_DBPATH=$SP/retake108/db-hrm \
P66_PG_DB=p202_w108hrm P66_HARNESS_MONGO_PORT=4871 P66_HARNESS_PG_PORT=4872 \
  bash apps/api/scripts/m2/retake-hrm-branches.sh "$SP/retake108/m2-hrm-branches-module"
# then DROP DATABASE p202_w108hrm.
