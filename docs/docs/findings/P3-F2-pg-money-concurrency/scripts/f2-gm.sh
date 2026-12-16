#!/bin/bash
D=/c/dev/wf2/docs/docs/findings/P3-F2-pg-money-concurrency/golden-master
O=/c/Users/hp/AppData/Local/Temp/claude/s/599182558125/scratchpad/f2-work/gm-out
rm -rf $O; mkdir -p $D $O
cd /c/dev/wf2/apps/api
git rev-parse HEAD > $D/head.txt
(netstat -ano | grep -q ":27117 .*LISTENING") && echo "27117 already listening before the run" > $D/mongod-before.txt || echo "nothing listening on 27117 before the run" > $D/mongod-before.txt
npm run golden-master:run -- --out "$(cygpath -w $O/mongo)" > $D/mongo-arm.log 2>&1; echo "mongo arm rc=$?" > $D/rc.txt
npm run golden-master:run -- --arm postgres --out "$(cygpath -w $O/postgres)" > $D/postgres-arm.log 2>&1; echo "postgres arm rc=$?" >> $D/rc.txt
npm run golden-master:compare -- "$(cygpath -w $O/mongo)" "$(cygpath -w $O/postgres)" --expected=scripts/golden-master/expected-differences-postgres.json > $D/compare.log 2>&1; echo "judged compare rc=$?" >> $D/rc.txt
if grep -q "^nothing" $D/mongod-before.txt; then npx ts-node scripts/golden-master/local-mongo.ts down > $D/mongo-down.log 2>&1; echo "harness mongod (started by this run) down rc=$?" >> $D/rc.txt; else echo "mongod not started by this run: left running" >> $D/rc.txt; fi
cat $D/rc.txt
