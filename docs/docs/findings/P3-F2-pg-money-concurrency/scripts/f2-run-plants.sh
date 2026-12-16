#!/bin/bash
cd /c/dev/wf2/apps/api
D=/c/dev/wf2/docs/docs/findings/P3-F2-pg-money-concurrency/plants
F=$(cat /c/Users/hp/AppData/Local/Temp/claude/s/599182558125/scratchpad/f2-work/f2-files.txt)
for p in ${PLANTS:-P1-no-isolation-level P2-no-deadlock-recognition P3-no-snake-case-open-slot P4-cancel-route-unconditional P5-mark-sent-unconditional}; do
  f=$(python /c/Users/hp/AppData/Local/Temp/claude/s/599182558125/scratchpad/f2-work/f2-plants.py $p apply) || { echo "$p APPLY FAILED"; exit 1; }
  planted=$(git hash-object $f)
  /c/Users/hp/AppData/Local/Temp/claude/s/599182558125/scratchpad/f2-work/f2-vitest.sh $D $p $F | head -1
  git checkout -- $f
  after=$(git hash-object $f); head=$(git rev-parse HEAD:apps/api/$f)
  echo "{\"plant\":\"$p\",\"file\":\"apps/api/$f\",\"plantedBlob\":\"$planted\",\"revertedBlob\":\"$after\",\"headBlob\":\"$head\",\"revertedByHash\":$([ "$after" = "$head" ] && echo true || echo false)}" > $D/$p/revert.json
  cat $D/$p/revert.json
done
