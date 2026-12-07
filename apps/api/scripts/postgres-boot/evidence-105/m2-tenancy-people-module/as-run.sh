#!/usr/bin/env bash
# #105 - the read lane that serves the unit-type reads, as run (7 Dec 2026) from the worktree root at ceaf9b96,
# on scratch resources only: mongod 27807, harness 4855/4856, PostgreSQL p202_w105ten (dropped after).
# GET /unit-types and GET /unit-types/:unitTypeId on both mounts are NestJS's here (lanes/m2-tenancy-people-module.ts
# `ported`), served through src/routes/nest/ported-routes.ts behind the harness's header authentication; the
# facility and Persons reads as #104 and #106. All 24 unit-type requests: 200/200, 0 differences.
set -u
RETAKE_LANE=m2-tenancy-people-module M2_TEN_MONGO_PORT=27807 M2_TEN_DBPATH=C:/dev/w105-scratch/db-ten \
M2_TEN_PG_DB=p202_w105ten M2_TEN_HARNESS_MONGO_PORT=4855 M2_TEN_HARNESS_PG_PORT=4856 \
  bash apps/api/scripts/m2/retake-tenancy-people.sh C:/dev/w105-scratch/ten mongod replset dropdbs source pgdb ddl lane serve compare compare2 drift
# Then, harness still up, a NestJS route's error on each side (nest-decode-error-*.json): a malformed
# percent-escape where :unitTypeId stands meets the chain (ported-routes.ts's undecodableParamOf step), then the
# legacy global error handler - 500 {"error":"Something went wrong!",...}, headers identical but Date:
#   curl -D - "http://127.0.0.1:{4855,4856}/api/v1/admin/unit-types/%E0%A4%A" \
#     -H 'x-harness-company-id: <that side's company id>' -H 'x-harness-user-id: <that side's admin id>' -H 'x-harness-user-role: ADMIN'
# and the same script's `stop` step, then DROP DATABASE p202_w105ten.
