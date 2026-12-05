#!/usr/bin/env bash
# TICKET 78 - ONE LANE OF THE POST-BACKFILL WAVE, run from nothing on the lane driver's OWN
# resources, with a single summary line as its answer.
#
# WHY THE WAVE EXISTS. The backfill changed the data under every lane, and a lane nobody re-ran is
# a lane nobody checked - F16 is the proof of what that costs: the admin-reports lane went from 20
# undeclared differences to 157 on three money routes because the DATA moved under predicates that
# had not changed. Every other lane's declarations were written against the ragged fixture.
#
# WHAT IT DOES NOT DO: it does not re-declare anything. A declaration written to make a
# post-backfill lane pass is exactly what F16 nearly cost us. A lane that fails is REPORTED. A
# declared class the comparator names `classesStale` is the GOOD outcome - the difference stopped
# happening - and retiring it is the lane's own deletion-proof, not this script's business.
#
# The stale dbpath and the stale m2_*_src databases are removed first, because the fixture-state
# gate in copy-source-collections.mjs will redden on a copy taken before the backfill - which is
# the gate working, not a fault.
#
#   bash apps/api/scripts/m2/run-post-backfill-wave.sh <retake-wrapper.sh> <outdir> [dbpath-to-clear]
#
# Verdict is this script's exit code: whatever the lane's own driver answered. It prints one line:
#   WAVE <lane> exit <rc> | verdict <PASS|FAIL|-> | undeclared <n> | staleClasses <n> | comparisons <n>
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
WRAPPER="${1:?usage: run-post-backfill-wave.sh <retake-wrapper.sh> <outdir> [dbpath]}"
OUT="${2:?outdir}"
CLEAR="${3:-}"
LANE="$(basename "$WRAPPER" .sh | sed 's/^retake-//')"
mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"

if [ -n "$CLEAR" ] && [ -e "$CLEAR" ]; then
  rm -rf "$CLEAR" && printf 'cleared stale dbpath %s\n' "$CLEAR" > "$OUT/00-cleared.txt"
fi

bash "$HERE/$(basename "$WRAPPER")" "$OUT" > "$OUT/driver.log" 2>&1
rc=$?

R="$OUT/comparator-report-run1.json"
line="$(node -e "
const fs=require('fs');const p=process.argv[1];
if(!fs.existsSync(p)){process.stdout.write('verdict - | undeclared - | staleClasses - | comparisons -');process.exit(0)}
const r=JSON.parse(fs.readFileSync(p,'utf8'));
const routes={};for(const k of (r.judgement.unexpected||[])){const rt=k.split(' | ')[0];routes[rt]=(routes[rt]||0)+1;}
process.stdout.write('verdict '+r.verdict+' | undeclared '+(r.judgement.unexpected||[]).length+' | staleClasses '+(r.judgement.classesStale||[]).length+' | comparisons '+r.perRequest.length+(Object.keys(routes).length?' | '+JSON.stringify(routes):''));
" "$R" 2>/dev/null || echo 'report unreadable')"
printf 'WAVE %s exit %s | %s\n' "$LANE" "$rc" "$line" | tee "$OUT/00-wave-summary.txt"
exit "$rc"
