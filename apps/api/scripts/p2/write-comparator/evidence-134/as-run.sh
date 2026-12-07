#!/usr/bin/env bash
# Issue #134 - the proof as run (7 Dec 2026), from the worktree root, on scratch resources only:
# mongod 27823 (write lanes) / 27825 (read lane), arms 4833/4834, harness 4835/4836, PostgreSQL
# databases p202_t134* (each dropped after its run). The shared fixture (27017) is only read.
# Write lanes and the read lane served tree efbcaa0e (clean). 74cc840b after it only de-duplicates
# the harness's NestJS boot line.
#
# #104 RE-POINTED IT: PUT/DELETE /facilities/:facilityId (and the GETs) are NestJS's and their Express
# registrations are deleted, so this sequence runs only on its own tree, efbcaa0e. The same proof with arm B =
# NestJS - lane and arm A at the pin, arm B at the port - is docs/docs/findings/P2-06-facilities-rest/as-run.sh.
set -u
LANE=apps/api/scripts/p2/write-comparator/run-lane.sh
S=/c/dev/t134-scratch
export P2_MONGO_PORT=27823 P2_ARM_MONGO_PORT=4833 P2_ARM_PG_PORT=4834
for name in put delete; do
  case $name in put) export P2_ROUTE="PUT /api/v1/admin/facilities/:facilityId" ;; delete) export P2_ROUTE="DELETE /api/v1/admin/facilities/:facilityId" ;; esac
  export P2_PG_DB="p202_t134$name"
  # clean run: every scenario identical (failedScenarios []); FAIL on coverage only (the port's tags)
  bash $LANE "$S/$name" "$S/db-$name" mongod replset source pgdb ddl load serve compare
  # the two plants, each on a fresh load and restarted arms: both must land and turn the run red
  P2_PLANTS="param-mongo-id-on-both omitted-column" P2_PLANT_SET="param-mongo-id-on-both omitted-column" bash $LANE "$S/$name" "$S/db-$name" plants
  bash $LANE "$S/$name" "$S/db-$name" stop dropdbs
done
# put-attempt1-db-clock-finding/: the first PUT run, at 3df850f4, before update-description-and-deactivate
# created its own row (R4 masks a db-clock instant only inside the scenario that wrote it).

# The read lane that serves facilities, through serve-aggregate.ts as changed here:
RETAKE_LANE=m2-tenancy-people-module M2_TEN_MONGO_PORT=27825 M2_TEN_DBPATH=C:/dev/t134-scratch/db-ten \
M2_TEN_PG_DB=p202_t134ten M2_TEN_HARNESS_MONGO_PORT=4835 M2_TEN_HARNESS_PG_PORT=4836 \
  bash apps/api/scripts/m2/retake-tenancy-people.sh "$S/ten" mongod replset dropdbs source pgdb ddl lane serve compare compare2 drift
# Then, harness still up, a Nest-served route on each side through the header authentication
# (nest-post-*.json: 201 as ADMIN; 403 INSUFFICIENT_PERMISSIONS as MANAGER - harness-boot-and-nest-post.log):
#   curl -X POST http://127.0.0.1:{4835,4836}/api/v1/admin/facilities -H 'Content-Type: application/json' \
#     -H 'x-harness-company-id: <that side's company id>' -H 'x-harness-user-id: <that side's admin id>' \
#     -H 'x-harness-user-role: ADMIN' -d '{"name":"T134 harness probe"}'
# and the same lane's `stop` step, then DROP DATABASE p202_t134ten.
