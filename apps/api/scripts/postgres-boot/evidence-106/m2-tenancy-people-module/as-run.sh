#!/usr/bin/env bash
# #106 - the read lane that serves the Persons reads, as run (7 Dec 2026) from the worktree root at 1350b164,
# on scratch resources only: mongod 27817, harness 4888/4889, PostgreSQL p202_w106ten (dropped after).
# GET /persons and GET /persons/:personId are NestJS's here (lanes/m2-tenancy-people-module.ts `ported`), served
# through src/routes/nest/ported-routes.ts behind the harness's header authentication; the facility reads as #104.
set -u
RETAKE_LANE=m2-tenancy-people-module M2_TEN_MONGO_PORT=27817 M2_TEN_DBPATH=C:/dev/w106-scratch/db-ten \
M2_TEN_PG_DB=p202_w106ten M2_TEN_HARNESS_MONGO_PORT=4888 M2_TEN_HARNESS_PG_PORT=4889 \
  bash apps/api/scripts/m2/retake-tenancy-people.sh C:/dev/w106-scratch/ten mongod replset dropdbs source pgdb ddl lane serve compare compare2 drift
# Then, harness still up, a NestJS route's error on each side (nest-decode-error-*.json): a malformed
# percent-escape where :personId stands meets the chain (ported-routes.ts's undecodableIdOf step), then the
# legacy global error handler - 500 {"error":"Something went wrong!"}, headers identical but Date:
#   curl -D - "http://127.0.0.1:{4888,4889}/api/v1/admin/persons/%E0%A4%A" \
#     -H 'x-harness-company-id: <that side's company id>' -H 'x-harness-user-id: <that side's admin id>' -H 'x-harness-user-role: ADMIN'
# and the same script's `stop` step, then DROP DATABASE p202_w106ten.
