#!/bin/bash
# usage: f2-vitest.sh <outdir (under wf2 findings)> <label> <test files...>   run from anywhere
out="$1"; label="$2"; shift 2
mkdir -p "$out/$label"
cd /c/dev/wf2/apps/api
outw=$(cygpath -w "$out/$label")
LEDGER_TOTALS_PG_URL="postgresql://sukaan:sukaan@localhost:5432/f2_races" F2_MEASURE_OUT="$outw\\measure" \
  npx vitest run "$@" --reporter=json --outputFile="$outw\\vitest.json" > "$out/$label/vitest.stdout.txt" 2> "$out/$label/vitest.stderr.txt"
rc=$?
echo $rc > "$out/$label/exit.txt"
node -e 'const r=require(process.argv[1]);console.log(JSON.stringify({success:r.success,passed:r.numPassedTests,failed:r.numFailedTests,skipped:r.numPendingTests,total:r.numTotalTests}));for(const f of r.testResults)for(const t of f.assertionResults)console.log(t.status.padEnd(7),t.fullName.slice(0,150))' "$outw\\vitest.json"
echo "exit $rc"
