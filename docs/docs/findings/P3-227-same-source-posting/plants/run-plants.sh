#!/bin/bash
# #227 plants: each takes the fix out (or stretches it), runs the real-PostgreSQL cases and the unit test, and is
# restored by hash. LEDGER_TOTALS_PG_URL=postgresql://... bash docs/docs/findings/P3-227-same-source-posting/plants/run-plants.sh
# Run on a clean commit. Verdicts are vitest's JSON; plants.json is written beside this file. With MEASURE_OUT=<dir> the
# fix-out plant records what each race saw: that is today's behaviour before the fix. Exit 0 = the control is green,
# every plant reddens exactly the cases named here (U = the unit test), and every file is back at its committed hash.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../../../.." && pwd)"; cd "$ROOT/apps/api" || exit 2
: "${LEDGER_TOTALS_PG_URL:?names a scratch database}"
T="src/services/books/same-source-posting.race.postgres.test.ts src/lib/lost-insert.test.ts"
L=src/lib/lost-insert.ts; B=src/services/books/books.service.ts
[ -z "$(git status --porcelain -- $L $B $T)" ] || { echo "commit first: a plant is restored to HEAD"; exit 2; }
ROWS=""
run() { # name, file, perl edit, what it must redden
  local name="$1" file="$2" edit="$3" want="$4" planted="" restored="" head="" out=""
  if [ -n "$file" ]; then
    head=$(git rev-parse "HEAD:apps/api/$file"); perl -0pi -e "$edit" "$file"; planted=$(git hash-object "$file")
    [ "$planted" != "$head" ] || { echo "$name: the plant changed nothing"; exit 2; }
  fi
  [ "$name" = fix-out ] && out="${MEASURE_OUT:-}"
  F2_MEASURE_OUT="$out" npx vitest run $T --reporter=json --outputFile.json="$HERE/$name.json" > /dev/null 2>&1; local exit=$?
  if [ -n "$file" ]; then git checkout -q -- "$file"; restored=$(git hash-object "$file"); fi
  ROWS="$ROWS$(node -e '
    const [f,name,file,want,exit,head,planted,restored]=process.argv.slice(1);
    const t=JSON.parse(require("fs").readFileSync(f)).testResults.flatMap(r=>r.assertionResults);
    const ids=t.filter(a=>a.status==="failed").map(a=>/^(\d+)\./.exec(a.title)?.[1]??"U");
    const red=[...new Set(ids)].sort((a,b)=>(a==="U")-(b==="U")||a-b).join(",");
    const ok=t.length===15&&t.every(a=>a.status!=="pending")&&red===want&&restored===head;
    process.stdout.write(JSON.stringify({name,file,exit:Number(exit),cases:t.length,red,want,head,planted,restored,ok})+"\n")' "$HERE/$name.json" "$name" "$file" "$want" "$exit" "$head" "$planted" "$restored")"$'\n'
}
run control "" "" ""
run fix-out "$B" 's/    throwIfTransactionIsLost\(tx, err, "postingKey"\);\r?\n//' "1,2,3,5,6,7,8,9,10"
run any-constraint-is-lost "$L" 's/  if \(!uniqueViolationIsIndex[^\n]*\n//' "U"
run wrong-constraint-named "$B" 's/throwIfTransactionIsLost\(tx, err, "postingKey"\)/throwIfTransactionIsLost(tx, err, "reversalOfId")/' "1,2,3,5,6,7,8,9,10"
run thrown-outside-a-transaction-too "$L" 's/ \|\| !insideTransaction//' "U"
printf '%s' "$ROWS" | node -e 'const r=require("fs").readFileSync(0,"utf8").trim().split("\n").map(JSON.parse);require("fs").writeFileSync(process.argv[1],JSON.stringify(r,null,2)+"\n");for(const x of r)console.log(x.ok?"OK ":"BAD",x.name,"red ["+x.red+"] want ["+x.want+"]");process.exit(r.every(x=>x.ok)?0:1)' "$HERE/plants.json"
