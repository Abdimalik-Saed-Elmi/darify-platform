#!/usr/bin/env bash
# #108 evidence: the read lane m2-core-admin-module as run (7 Dec 2026) from the worktree root at 82fb139f
# (p2/108-units after merging origin/main 3a87d69c), under the machine-wide heavy lock, on scratch resources only;
# its PostgreSQL database was dropped after. The unit reads this lane serves (GET /units, GET /units/:unitId, the
# building-unit GETs) are NestJS's here (lanes/m2-core-admin-module.ts `ported`), through
# src/routes/nest/ported-routes.ts behind the harness's header authentication. The comparator ran TWICE: both
# reports and the stability check are beside this.
# Result: PASS/PASS, 218 comparisons each, stable (11-stability.txt); the drift after the comparator is the
# declared drift (row-counts-after-comparator.txt).
set -u
SP=${SP:?the scratch directory}
RETAKE_LANE=m2-core-admin-module P66_MONGO_PORT=27810 P66_REPLSET=p202w108a P66_DBPATH=$SP/retake108/db-adm \
P66_PG_DB=p202_w108adm P66_HARNESS_MONGO_PORT=4867 P66_HARNESS_PG_PORT=4868 \
  bash apps/api/scripts/m2/retake-core-admin.sh "$SP/retake108/m2-core-admin-module" \
  mongod replset dropdbs source plant pgdb ddl lane serve compare compare2 drift stop
# then DROP DATABASE p202_w108adm.
