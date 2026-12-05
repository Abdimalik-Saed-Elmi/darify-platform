#!/usr/bin/env bash
# TICKET 78 - THE FIXTURE-NORMALISED GATE, PROVED BOTH WAYS. A gate nobody has seen fail is not a
# gate, and a gate nobody has seen pass is not one either.
#
#   GREEN  a lane copy of sukaan_b23_test, which is now normalised    -> exit 0
#   RED    the same copy with ONE optional field unset on ONE document -> exit 1, that one site named
#   GREEN  the same copy after the backfill                            -> exit 0
#   RED    the same copy after the DOWN script puts the absence back   -> exit 1 again, and this arm
#          is the one the ruling is actually about: a fixture that goes BACK to the old state, which
#          is what a restore from a stale dump does, has to redden rather than pass quietly.
#   CANNOT an empty database                                           -> exit 2, never a pass
#
# THE RED ARM PLANTS ITS OWN RAGGEDNESS, and it has to. Before 5 December the red arm was free - a
# copy of the fixture WAS ragged. The fixture is normalised now, so a proof whose red arm depends on
# that state would be a pass about a run that cannot happen again. Planting also makes the stronger
# claim: ONE absent document, at ONE site out of 487, is enough to redden the gate.
#
# The shared fixture is READ to take the copy and is never written.
#
#   bash apps/api/scripts/m2/prove-fixture-gate-both-ways.sh <outdir> <lane-mongo-url> <lane-db>
#
# Verdict is this script's exit code: 0 all four arms answered as expected, 1 one did not,
# 2 a step could not answer.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:?usage: prove-fixture-gate-both-ways.sh <outdir> <lane-mongo-url> <lane-db>}"
URL="${2:?lane mongo url}"
DB="${3:?lane db}"
mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
# The copy taken below is of the NORMALISED fixture, so copy-source-collections.mjs's own gate
# passes; the raggedness this proof needs is PLANTED afterwards, inside this script.
EX="$OUT/exit-codes.txt"; : > "$EX"
bad=0
run() { local n="$1" w="$2"; shift 2; "$@"; local rc=$?; printf '%-52s exit %s (expected %s)%s\n' "$n" "$rc" "$w" "$([ "$rc" = "$w" ] || printf ' <- NOT AS EXPECTED')" >> "$EX"; [ "$rc" = "$w" ] || bad=$((bad+1)); }

COLLS="$(node "$HERE/list-source-collections.mjs")"
run "00 take the lane copy (reads the shared fixture)" 0 env M2_LANE_MONGO_URI="$URL" M2_LANE_MONGO_SRC_DB="$DB" node "$HERE/copy-source-collections.mjs" $COLLS
run "00b GREEN the fresh copy of the normalised fixture" 0 node "$HERE/gate-fixture-normalised.mjs" "$URL" "$DB" "--report=$OUT/00b-green-fresh.json"
run "00c plant ONE absent field on ONE document" 0 node "$HERE/plant-one-absent-field.mjs" "$URL" "$DB" Ownership endDate "$OUT/00c-plant.json"
run "01 RED   one absent document is enough" 1 node "$HERE/gate-fixture-normalised.mjs" "$URL" "$DB" "--report=$OUT/01-red-before.json"
run "02 backfill the copy" 0 node "$HERE/backfill-optional-nulls.mjs" "$URL" "$DB" "$OUT/02-audit.json" --apply "$OUT/02-journal.json"
run "03 GREEN the copy after the backfill" 0 node "$HERE/gate-fixture-normalised.mjs" "$URL" "$DB" "--report=$OUT/03-green-after.json"
run "04 down the copy (a restore from a stale dump)" 0 node "$HERE/backfill-optional-nulls-down.mjs" "$URL" "$DB" "$OUT/02-journal.json" "$OUT/04-down.json"
run "05 RED   again once the old state is back" 1 node "$HERE/gate-fixture-normalised.mjs" "$URL" "$DB" "--report=$OUT/05-red-again.json"
run "06 CANNOT ANSWER on an empty database" 2 node "$HERE/gate-fixture-normalised.mjs" "$URL" "t78_gate_empty_db" "--report=$OUT/06-empty.json"

# The judgements across the arms, each its own line, none of them retyped from a terminal.
node -e "
const fs=require('fs');
const r=f=>JSON.parse(fs.readFileSync(process.argv[1]+'/'+f,'utf8'));
const red=r('01-red-before.json'), green=r('03-green-after.json'), again=r('05-red-again.json');
const fresh=r('00b-green-fresh.json'), plant=r('00c-plant.json');
const claims=[
 ['a fresh copy of the shared fixture is GREEN - the fixture itself is normalised', fresh.verdict==='FIXTURE NORMALISED' && fresh.raggedSites===0 && fresh.absentFromEveryDocumentSites===0],
 ['ONE absent document at ONE site is enough to redden it', red.verdict==='FIXTURE NOT NORMALISED' && red.raggedSites===1 && red.absentFromEveryDocumentSites===0 && red.raggedDocuments===1],
 ['and it names THAT site', red.sitesStillMissingSomewhere.length===1 && red.sitesStillMissingSomewhere[0].startsWith(plant.site)],
 ['the RED arm names every site that is missing somewhere', red.sitesStillMissingSomewhere.length===red.raggedSites+red.absentFromEveryDocumentSites],
 ['the gate measured the SAME sites green and red - it did not redden by measuring more', fresh.measuredSites===red.measuredSites],
 ['the GREEN arm measured the SAME number of sites', green.measuredSites===red.measuredSites],
 ['the GREEN arm has 0 ragged and 0 absent-everywhere', green.verdict==='FIXTURE NORMALISED' && green.raggedSites===0 && green.absentFromEveryDocumentSites===0],
 ['GREEN says every measured site is fully present', green.fullyPresent===green.measuredSites],
 ['the DOWN arm puts the fixture BACK in the state the gate refuses', again.verdict==='FIXTURE NOT NORMALISED'],
 ['and back to EXACTLY the state the first arm saw, site for site', JSON.stringify(again.sitesStillMissingSomewhere.slice().sort())===JSON.stringify(red.sitesStillMissingSomewhere.slice().sort())],
];
const failed=claims.filter(([,ok])=>!ok);
for(const [c,ok] of claims) console.log('  '+(ok?'HOLDS    ':'DOES NOT ')+c);
fs.writeFileSync(process.argv[1]+'/07-judge.json',JSON.stringify({verdict:failed.length?'GATE NOT PROVEN':'GATE PROVEN BOTH WAYS',claims:claims.map(([claim,holds])=>({claim,holds})),red,green,again},null,1));
console.error((failed.length?'GATE NOT PROVEN':'GATE PROVEN BOTH WAYS')+': '+(claims.length-failed.length)+' of '+claims.length+' claims hold');
process.exit(failed.length?1:0);
" "$OUT" >> "$EX" 2>>"$OUT/07-judge.err"
rc=$?; printf '%-52s exit %s (expected 0)%s\n' "07 the both-ways judge" "$rc" "$([ "$rc" = 0 ] || printf ' <- NOT AS EXPECTED')" >> "$EX"
[ "$rc" = 0 ] || bad=$((bad+1))

cat "$EX" >&2
[ "$bad" -gt 0 ] && { echo "PROVE-FIXTURE-GATE FAIL: $bad arm(s) did not answer as expected" >&2; exit 1; }
echo "PROVE-FIXTURE-GATE PASS: red, green, red-again and cannot-answer all as expected" >&2
exit 0
