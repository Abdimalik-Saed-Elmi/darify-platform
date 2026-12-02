#!/usr/bin/env bash
# Ticket 63: THE PLANTED NULLS-LAST REGRESSION on the PostgreSQL arm, caught by the gate.
#
#   bash apps/api/scripts/m2/plant-null-ordering.sh <outdir>
#
# 1. Asserts src/lib/postgres-translated-fields.ts is byte-identical to HEAD's blob (git hash-object vs
#    git rev-parse HEAD:<file> - never git status or a timestamp).
# 2. PLANTS the regression - MONGO_NULLS.asc "first" -> "last", i.e. PostgreSQL's own default NULLS LAST
#    on ascending - and asserts the planted blob hash is NEITHER the clean one NOR unchanged by the edit.
# 3. Runs THE GATE (scripts/suite-shards.js, the apps/api `npm test` gate) into <outdir>/planted; its
#    verdict.json must say FAIL, its exit code must be non-zero, and the failing test must be ticket 63's.
# 4. RESTORES the file from HEAD and asserts the hash is HEAD's again.
# 0. FIRST, the CLEAN arm: the same gate on the unplanted tree into <outdir>/clean; it must PASS
#    (verdict.json pass true AND exit 0), or the plant arm would prove nothing.
# The gate runs with --no-mongo, DECLARED (verdict.json records noMongo: true and names every skipped
# mongo suite): the 28 *.mongo.test.ts suites each want their own env switch, and ticket 63's tests are
# plain unit tests in src/lib/postgres-translated-fields.test.ts that need no database.
#
# Exit: 0 = the plant reddened the gate in the ticket-63 test and the file is restored; 1 = it did not;
# 2 = could not answer.
set -u
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: plant-null-ordering.sh <outdir>}"
mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
REL="src/lib/postgres-translated-fields.ts"
winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
cannot() { echo "PLANT-NULL-ORDERING-CANNOT-ANSWER: $*" | tee -a "$OUT/plant.txt"; exit 2; }
fail() { echo "PLANT-NULL-ORDERING-FAIL: $*" | tee -a "$OUT/plant.txt"; exit 1; }
cd "$API" || cannot "no $API"
: > "$OUT/plant.txt"

HEAD_BLOB="$(git rev-parse "HEAD:apps/api/$REL")" || cannot "no HEAD blob for $REL"
NOW="$(git hash-object "$REL")"
echo "HEAD $(git rev-parse HEAD); HEAD:$REL = $HEAD_BLOB; working file = $NOW" | tee -a "$OUT/plant.txt"
[ "$NOW" = "$HEAD_BLOB" ] || cannot "the working file is not HEAD's; refusing to plant over an edit"

gate() { node scripts/suite-shards.js --no-mongo "--out=$(winpath "$1")" > "$1.log" 2>&1; }
verdict_pass() { node -e "const v=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.stdout.write(String(v.pass))" "$(winpath "$1/verdict.json")"; }

gate "$OUT/clean"
crc=$?
[ -f "$OUT/clean/verdict.json" ] || cannot "the clean gate run wrote no verdict.json, so exit $crc is not a verdict"
CV="$(verdict_pass "$OUT/clean")"
echo "gate on the CLEAN tree: exit $crc, verdict.json pass = $CV" | tee -a "$OUT/plant.txt"
[ "$crc" -eq 0 ] && [ "$CV" = "true" ] || cannot "the clean gate is not green (exit $crc, pass=$CV); a plant on a red gate proves nothing"

restore() { git show "HEAD:apps/api/$REL" > "$REL"; }
trap restore EXIT
sed -i 's/{ asc: "first", desc: "last" }/{ asc: "last", desc: "last" }/' "$REL"
PLANTED="$(git hash-object "$REL")"
grep -n 'MONGO_NULLS.*=' "$REL" | tee -a "$OUT/plant.txt"
[ "$PLANTED" != "$HEAD_BLOB" ] || cannot "the plant did not land (hash unchanged)"
grep -q '{ asc: "last", desc: "last" }' "$REL" || cannot "the plant did not land (text absent)"
echo "planted blob = $PLANTED (differs from HEAD's)" | tee -a "$OUT/plant.txt"

gate "$OUT/planted"
rc=$?
echo "gate on the PLANTED tree: exit $rc" | tee -a "$OUT/plant.txt"
[ -f "$OUT/planted/verdict.json" ] || cannot "the planted gate run wrote no verdict.json, so exit $rc is not a verdict"
V="$(verdict_pass "$OUT/planted")"
echo "verdict.json pass = $V" | tee -a "$OUT/plant.txt"
FAILED="$(node -e "
const fs=require('fs'),p=require('path');const d=process.argv[1];const out=[];
for(const f of fs.readdirSync(d).filter(f=>/^shard-.*\.json$/.test(f))){const j=JSON.parse(fs.readFileSync(p.join(d,f),'utf8'));
for(const t of j.testResults||[])for(const a of t.assertionResults||[])if(a.status==='failed')out.push(p.basename(t.name)+' > '+a.fullName)}
process.stdout.write(out.join('\n'))" "$(winpath "$OUT/planted")")"
printf 'failed tests:\n%s\n' "$FAILED" | tee -a "$OUT/plant.txt"

restore
trap - EXIT
AFTER="$(git hash-object "$REL")"
echo "restored blob = $AFTER" | tee -a "$OUT/plant.txt"
[ "$AFTER" = "$HEAD_BLOB" ] || cannot "the file was not restored to HEAD's blob"

[ "$rc" -ne 0 ] && [ "$V" = "false" ] || fail "the gate did not redden on the plant (exit $rc, pass=$V)"
printf '%s\n' "$FAILED" | grep -q "ticket 63" || fail "the gate reddened, but not in a ticket-63 test"
printf '%s\n' "$FAILED" | grep -v "ticket 63" | grep -q . && fail "the plant reddened tests other than ticket 63's - not a clean attribution"
echo "PLANT-NULL-ORDERING-PASS: the NULLS-LAST plant reddened the gate in ticket 63's tests only; file restored to HEAD's blob" | tee -a "$OUT/plant.txt"
exit 0
