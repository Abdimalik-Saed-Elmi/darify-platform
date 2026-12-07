#!/usr/bin/env bash
# #104 - the read lane that serves facilities, as run (7 Dec 2026) from the worktree root at the port's HEAD,
# on scratch resources only: mongod 27829, harness 4867/4868, PostgreSQL p202_w104ten (dropped after).
# The four facility reads are NestJS's here (lanes/m2-tenancy-people-module.ts `ported`), served through
# src/routes/nest/ported-routes.ts behind the harness's header authentication.
set -u
RETAKE_LANE=m2-tenancy-people-module M2_TEN_MONGO_PORT=27829 M2_TEN_DBPATH=C:/dev/w104b-scratch/db-ten \
M2_TEN_PG_DB=p202_w104ten M2_TEN_HARNESS_MONGO_PORT=4867 M2_TEN_HARNESS_PG_PORT=4868 \
  bash apps/api/scripts/m2/retake-tenancy-people.sh C:/dev/w104b-scratch/ten mongod replset dropdbs source pgdb ddl lane serve compare compare2 drift
# Then, harness still up, a NestJS route's error on each side (nest-decode-error-*.json): a malformed
# percent-escape where :facilityId stands meets the chain, then the legacy global error handler
# (serve-aggregate.ts gives NestJS createLegacyGlobalErrorHandler) - 500 {"error":"Something went wrong!"}:
#   curl -D - "http://127.0.0.1:{4867,4868}/api/v1/admin/facilities/%E0%A4%A" \
#     -H 'x-harness-company-id: <that side's company id>' -H 'x-harness-user-id: <that side's admin id>' -H 'x-harness-user-role: ADMIN'
# and the same script's `stop` step, then DROP DATABASE p202_w104ten.
