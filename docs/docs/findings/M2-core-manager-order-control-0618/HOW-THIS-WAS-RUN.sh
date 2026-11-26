#!/usr/bin/env bash
# THE TRANSCRIPT of the 26 Nov 06:18 cycle's order control, so somebody who was not here can run it
# again. Not a driver: it is what was run, in the order it was run, with the exit codes recorded in
# README.md beside each step. Every path is this machine's.
#
# Resources, none of them another worker's: mongod 27241 (rs m2cmfr, dbpath C:/dev/m2-cm-fresh-mongo),
# Mongo db m2_core_manager_mongo_fresh0618, PostgreSQL db m2_core_manager_pg_fresh0618,
# harness ports 4781 / 4782. All of them created and destroyed by this cycle.
set -u
export MSYS_NO_PATHCONV=1

WT=/c/dev/sukaan-wt/m2-cm-retake          # this loop's worktree, on m2-cm-order-control-lane3
OUT=/c/dev/m2-cm-fresh-out                 # scratch; the artifacts beside this file are copies
MONGOD="/c/Program Files/MongoDB/Server/8.2/bin/mongod"
MONGOSH="/c/Program Files/MongoDB/mongosh-2.3.4-win32-x64/bin/mongosh"
PGDB=m2_core_manager_pg_fresh0618
MDB=m2_core_manager_mongo_fresh0618

# -- 0. the branch, at the 05:18 retake's tip so the comparison is against its own artifacts ------
cd "$WT" && git checkout -b m2-cm-order-control-lane3 e6d5ec87
# WHO-HOLDS-THIS.txt rewritten to name this cycle, per Q5.

# -- 1. this cycle's own mongod, and its replica set ----------------------------------------------
mkdir -p /c/dev/m2-cm-fresh-mongo
"$MONGOD" --port 27241 --dbpath "C:/dev/m2-cm-fresh-mongo" --replSet m2cmfr --bind_ip 127.0.0.1 \
  --logpath "C:/dev/m2-cm-fresh-mongo/mongod.log" &
"$MONGOSH" --quiet --port 27241 --eval 'rs.initiate({_id:"m2cmfr",members:[{_id:0,host:"127.0.0.1:27241"}]})'
"$MONGOSH" --quiet --port 27241 --eval 'const s=rs.status(); print(s.set+" "+s.members[0].stateStr)'   # m2cmfr PRIMARY

# -- 2. a FRESH PostgreSQL database. THE CONTROL'S WHOLE CLAIM IS THAT IT WAS BUILT FROM EMPTY, ---
#       so it is dropped and recreated here: an earlier attempt had already written rows.
docker exec sukaan-pg psql -U sukaan -d postgres -c "DROP DATABASE $PGDB;"
docker exec sukaan-pg psql -U sukaan -d postgres -c "CREATE DATABASE $PGDB;"
"$MONGOSH" --quiet --port 27241 --eval "db.getSiblingDB(\"$MDB\").dropDatabase()"

cd "$WT/apps/api"
docker cp "$(cygpath -w prisma/migrations-postgres/0001_prisma_baseline.sql)" sukaan-pg:/tmp/m2cmfr-0001.sql
docker exec sukaan-pg psql -U sukaan -d "$PGDB" -v ON_ERROR_STOP=1 -q -f /tmp/m2cmfr-0001.sql    # exit 0
DATABASE_URL_POSTGRES="postgresql://sukaan:sukaan@localhost:5432/$PGDB" \
  node scripts/postgres-boot/apply-raw-ddl.js --report="C:/dev/m2-cm-fresh-out/raw-ddl.json"     # PASS exit 0

# -- 3. the migration, twice, THE LANE'S OWN RUNNER -----------------------------------------------
#       NOTE: the runner passes <outdir> straight to node's --report=, and node reads a POSIX path
#       literally - a `/c/dev/...` outdir lands at `C:\c\dev\...`. Pass a WINDOWS path.
export M2_SOURCE_MONGO_URL="mongodb://127.0.0.1:27017" M2_SOURCE_MONGO_DB="sukaan_b23_test"
export M2_MONGO_URL="mongodb://127.0.0.1:27241/?replicaSet=m2cmfr" M2_MONGO_DB="$MDB"
export M2_PG_DB="$PGDB" DATABASE_URL_POSTGRES="postgresql://sukaan:sukaan@localhost:5432/$PGDB"
bash scripts/m2/run-core-manager.sh "C:/dev/m2-cm-fresh-out"                                      # PASS exit 0

# the first thing worth looking at: the two independently built databases, compared
diff <(sort "$OUT/05-measure2.txt") <(sort "$WT/docs/docs/findings/M2-core-manager-retake-0518/measure-run2.txt")
#   -> zero bytes. 29 tables, identical counts and identical in-PostgreSQL checksums.

# -- 4. both harness servers, each on its own port and its own database ---------------------------
HARNESS_PORT=4781 SUKAAN_DB=mongo HARNESS_LANE=m2-core-manager \
  DATABASE_URL="mongodb://127.0.0.1:27241/$MDB?replicaSet=m2cmfr" \
  JWT_SECRET_KEY="m2-core-manager-harness-jwt-secret-key-not-a-real-one" \
  npx ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts &
HARNESS_PORT=4782 SUKAAN_DB=postgres HARNESS_LANE=m2-core-manager \
  DATABASE_URL_POSTGRES="postgresql://sukaan:sukaan@localhost:5432/$PGDB" \
  JWT_SECRET_KEY="m2-core-manager-harness-jwt-secret-key-not-a-real-one" \
  npx ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts &
curl -s http://127.0.0.1:4781/__harness/identity > "$OUT/identity-mongo-side.json"
curl -s http://127.0.0.1:4782/__harness/identity > "$OUT/identity-postgres-side.json"
curl -s http://127.0.0.1:4781/__harness/route-table > "$OUT/route-table.json"   # 60 regs, 29 GET

# -- 5. the comparator, the lane's own runner -----------------------------------------------------
AB_MONGO_BASE="http://127.0.0.1:4781" AB_POSTGRES_BASE="http://127.0.0.1:4782" \
AB_MONGO_URL="mongodb://127.0.0.1:27241/$MDB?replicaSet=m2cmfr" \
AB_POSTGRES_URL="postgresql://sukaan:sukaan@localhost:5432/$PGDB" \
  bash scripts/m2/run-comparator-core-manager.sh "C:/dev/m2-cm-fresh-out/cmp-fresh1"              # FAIL exit 1

# -- 6. the two probes the comparator's answer led to --------------------------------------------
node scripts/m2/recover-recorded-members.mjs \
  "C:/dev/m2-cm-fresh-out/cmp-fresh1/comparator-report.json" scripts/m2/expected-differences-core-manager.json
node scripts/m2/was-the-plan-smaller.mjs \
  "C:/dev/m2-cm-fresh-out/cmp-fresh1/comparator-report.json" scripts/m2/expected-differences-core-manager.json

# the source, read-only, for the tie that the whole thing turns on
"$MONGOSH" --quiet "mongodb://127.0.0.1:27017/sukaan_b23_test" --eval '…'   # source-ownership-ties.txt

# -- 7. the standing gates: the PURE JUDGE FIRST, then the real runs ------------------------------
cd /c/dev/sukaan-wt/m2-coverage                      # where the two gates live (m2-coverage-lane3)
node apps/api/scripts/m2/coverage-all-groups.mjs --prove                                  # 9 of 9, exit 0
node apps/api/scripts/m2/check-lane-report-committed.mjs --prove                          # 14 of 14, exit 0
node apps/api/scripts/m2/check-lane-report-committed.mjs --ref main                       # PASS exit 0 (1 exempt)
node apps/api/scripts/m2/check-lane-report-committed.mjs --ref main --require-all         # FAIL exit 1
node apps/api/scripts/m2/coverage-all-groups.mjs                                          # 452 UNREACHED, exit 0
node apps/api/scripts/m2/coverage-all-groups.mjs --report "C:/dev/m2-cm-fresh-out/cmp-fresh1/comparator-report.json"
#   -> FAIL exit 1, report-not-pass. Creditable coverage unchanged at 28 of 452.

# -- 8. teardown: this cycle adds NOTHING to the pile of abandoned dbpaths ------------------------
#   the two harness servers killed by port, the mongod on 27241 shut down, C:/dev/m2-cm-fresh-mongo
#   removed, and the PostgreSQL database m2_core_manager_pg_fresh0618 dropped.
