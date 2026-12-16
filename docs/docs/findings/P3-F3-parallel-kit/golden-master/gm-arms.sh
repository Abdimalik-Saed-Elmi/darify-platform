#!/usr/bin/env bash
# usage: f3-gm-arms.sh <label>   - runs the mongo arm then the postgres arm of the golden master from C:/dev/wf3/apps/api
# Outputs: $S/f3-gm/<label>-mongo, $S/f3-gm/<label>-postgres; logs $S/f3-gm/<label>-{mongo,postgres}.log; exit codes in .rc files.
S=<scratch>
W=<scratch>
label="$1"
mkdir -p $S/f3-gm
cd /c/dev/wf3/apps/api || exit 2
export GM_MONGO_PORT=27317 CHECKPOINT_DISABLE=1
pnpm run -s golden-master:run -- --out "$W/f3-gm/$label-mongo" > $S/f3-gm/$label-mongo.log 2>&1
echo $? > $S/f3-gm/$label-mongo.rc
# The PostgreSQL arm shares sukaan_golden_master_pg with every worker: refuse to start while anyone else is connected to it.
busy=$(docker exec sukaan-pg psql -U sukaan -d postgres -tAc "SELECT count(*) FROM pg_stat_activity WHERE datname='sukaan_golden_master_pg'" | tr -d '\r ')
echo "connections to sukaan_golden_master_pg before the postgres arm: $busy" > $S/f3-gm/$label-postgres.log
if [ "$busy" != "0" ]; then echo 3 > $S/f3-gm/$label-postgres.rc; exit 3; fi
pnpm run -s golden-master:run -- --arm postgres --out "$W/f3-gm/$label-postgres" >> $S/f3-gm/$label-postgres.log 2>&1
echo $? > $S/f3-gm/$label-postgres.rc
