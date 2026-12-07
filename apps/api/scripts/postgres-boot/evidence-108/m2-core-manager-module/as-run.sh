#!/usr/bin/env bash
# #108 evidence: the read lane m2-core-manager-module as run (7 Dec 2026) from the worktree root at 82fb139f
# (p2/108-units after merging origin/main 3a87d69c), under the machine-wide heavy lock, on scratch resources only;
# its PostgreSQL database was dropped after. The manager unit reads this lane serves (GET /units, GET /units/:unitId,
# the building-unit GETs) are NestJS's here (lanes/m2-core-manager-module.ts `ported`), through
# src/routes/nest/ported-routes.ts behind the harness's header authentication. The comparator ran TWICE (the
# script's default steps include compare2): both reports and the stability check are beside this.
# Result: PASS/PASS, 144 comparisons each, stable (stability.txt).
set -u
SP=${SP:?the scratch directory}
RETAKE_LANE=m2-core-manager-module M2_CM_MONGO_PORT=27811 M2_CM_REPLSET=p202w108m M2_CM_DBPATH=$SP/retake108/db-mgr \
M2_CM_MONGO_DB=p202_w108mgr_mongo M2_CM_PG_DB=p202_w108mgr M2_CM_HARNESS_MONGO_PORT=4869 M2_CM_HARNESS_PG_PORT=4870 \
  bash apps/api/scripts/m2/retake-core-manager.sh "$SP/retake108/m2-core-manager-module"
# then DROP DATABASE p202_w108mgr.
