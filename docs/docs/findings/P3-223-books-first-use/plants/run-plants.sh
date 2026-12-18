#!/bin/bash
# #223 plants: each takes the fix out (or stretches it), runs the real-PostgreSQL cases, and is restored by hash.
#   LEDGER_TOTALS_PG_URL=postgresql://... bash docs/docs/findings/P3-223-books-first-use/plants/run-plants.sh
# Run on a clean commit. Verdicts are vitest's JSON; plants.json is written beside this file. Exit 0 = the control is
# green, every plant reddens exactly the cases named here, and every file is back at its committed hash.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../../../.." && pwd)"; cd "$ROOT/apps/api" || exit 2
: "${LEDGER_TOTALS_PG_URL:?names a scratch database}"
T=src/services/books/books-first-use.race.postgres.test.ts
L=src/lib/lost-insert.ts; B=src/services/books/books.service.ts; G=src/areas/pm/reservation/unit-letting-guard.ts; R=src/services/financial/cash-and-bank-rules.ts
[ -z "$(git status --porcelain -- $L $B $G $R $T)" ] || { echo "commit first: a plant is restored to HEAD"; exit 2; }
ROWS=""; BAD=0
run() { # name, file, perl edit, cases it must redden
  local name="$1" file="$2" edit="$3" want="$4" planted="" restored="" head=""
  if [ -n "$file" ]; then
    head=$(git rev-parse "HEAD:apps/api/$file"); perl -0pi -e "$edit" "$file"; planted=$(git hash-object "$file")
    [ "$planted" != "$head" ] || { echo "$name: the plant changed nothing"; exit 2; }
  fi
  F2_MEASURE_OUT= npx vitest run $T --reporter=json --outputFile.json="$HERE/$name.json" > /dev/null 2>&1; local exit=$?
  if [ -n "$file" ]; then git checkout -q -- "$file"; restored=$(git hash-object "$file"); fi
  ROWS="$ROWS$(node -e '
    const [f,name,file,want,exit,head,planted,restored]=process.argv.slice(1);
    const t=JSON.parse(require("fs").readFileSync(f)).testResults.flatMap(r=>r.assertionResults);
    const red=t.filter(a=>a.status==="failed").map(a=>a.title.split(".")[0]).sort().join(",");
    const ok=t.length===7&&t.every(a=>a.status!=="pending")&&red===want&&restored===head;
    process.stdout.write(JSON.stringify({name,file,exit:Number(exit),cases:t.length,red,want,head,planted,restored,ok})+"\n")' "$HERE/$name.json" "$name" "$file" "$want" "$exit" "$head" "$planted" "$restored")"$'\n'
}
run control "" "" ""
run fix-out "$L" 's/  throw Object\.assign/  if (db !== db) throw Object.assign/' "1,2,3,4,7"
run fix-out-ledger-account "$B" 's/(use theirs\.\s+if \(!isUniqueViolation\(err\)\) throw err;\s+)throwIfTransactionIsLost\(db, err\);/$1/' "1,2,7"
run fix-out-books-settings "$B" 's/throwIfTransactionIsLost\(db, err\);(\s+return db\.booksSettings)/$1/' "3"
run fix-out-letting-guard "$G" 's/    throwIfTransactionIsLost\(db, err\);\r?\n//' "4"
run thrown-outside-a-transaction-too "$L" 's/ \|\| !insideTransaction//' "5"
run every-unique-violation-retried "$R" 's/if \(e\.code === "P2034"\)/if (e.code === "P2034" || e.code === "P2002")/' "6"
printf '%s' "$ROWS" | node -e 'const r=require("fs").readFileSync(0,"utf8").trim().split("\n").map(JSON.parse);require("fs").writeFileSync(process.argv[1],JSON.stringify(r,null,2)+"\n");for(const x of r)console.log(x.ok?"OK ":"BAD",x.name,"red ["+x.red+"] want ["+x.want+"]","exit",x.exit);process.exit(r.length===7&&r.every(x=>x.ok)?0:1)' "$HERE/plants.json"
