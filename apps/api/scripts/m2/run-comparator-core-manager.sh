#!/usr/bin/env bash
# M2 worker `m2-core-manager` - ONE comparator pass over the 27 read routes of the eight groups,
# with THE VERDICT AS THIS SCRIPT'S EXIT CODE and nothing read out of the human half of the output.
#
#   0 = every one of the 27 routes was compared, and every difference is declared by name AND
#       content in the expected-differences file this run was judged against.
#   1 = it answered, and the answer is FAIL (an undeclared difference, a stale or moved declaration,
#       a stale normalisation rule, or a read route no request plan reached).
#   2 = it could not answer (a side down, an identity it could not read, a starting point that did
#       not land, or a principal it could not resolve on both sides).
#   3 = THE EVIDENCE CODE, added 26 Nov 02:18. It answered PASS, and git holds no committed report
#       for this lane. The comparison does NOT have to be re-taken: commit the report this run
#       wrote and re-run `check-run-evidence.mjs` alone, which needs no databases and no servers.
#
# Both harness servers must already be listening. `--record` is passed straight through, and a
# recording run exits 2 by the comparator's own rule: a recording run is not a verdict.
#
# WHY A STEP 2 EXISTS AT ALL. On 25 November five lanes published a verdict and FOUR LEFT NO REPORT
# BEHIND IT - the files went to an untracked `.m2out/` and the worktrees were deleted, so 116 of
# the 144 compared-route claims became unrecomputable. `check-lane-report-committed.mjs` was built
# at 01:18 to refuse that pairing, and the one thing it lacked was being ASKED AT THE MOMENT A RUN
# ENDS, while the file still exists and its author is still at the keyboard. That is step 2, and
# the verdict of the whole script is step 2's exit code - read out of a JSON report, never grepped.
#
# Usage: bash apps/api/scripts/m2/run-comparator-core-manager.sh <outdir> [--record]
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: run-comparator-core-manager.sh <outdir> [--record]}"
shift || true
mkdir -p "$OUT"

# Whether this is a recording run is decided HERE, off the arguments as given, and handed to the
# evidence check as a flag. A recording run owes no evidence; nothing downstream has to re-derive
# that from an exit code that a recording run and a broken harness both produce.
RECORDING=""
for a in "$@"; do [ "$a" = "--record" ] && RECORDING="--record"; done

export AB_LANE=m2-core-manager
export AB_MONGO_BASE="${AB_MONGO_BASE:-http://127.0.0.1:4621}"
export AB_POSTGRES_BASE="${AB_POSTGRES_BASE:-http://127.0.0.1:4622}"
export AB_MONGO_URL="${AB_MONGO_URL:-mongodb://127.0.0.1:27202/m2_core_manager_mongo?replicaSet=m2cm}"
export AB_POSTGRES_URL="${AB_POSTGRES_URL:-postgresql://sukaan:sukaan@localhost:5432/m2_core_manager_pg}"
export DATABASE_URL="${DATABASE_URL:-$AB_MONGO_URL}"
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-m2-core-manager-harness-jwt-secret-key-not-a-real-one}"

# Node is given NATIVE paths. `$HERE` is a POSIX path under MSYS (`/c/dev/...`) and Node reads it
# literally, which is how the first recording run ended at `C:\c\dev\...` with everything already
# compared and nothing written.
winpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
EXPECTED="$(winpath "$HERE/expected-differences-core-manager.json")"
REPORT="$(winpath "$OUT/comparator-report.json")"

cd "$API" || { printf '%s\n' "M2-COMPARATOR-CANNOT-ANSWER: $API is not a directory" >&2; exit 2; }

npx ts-node -r tsconfig-paths/register --transpile-only scripts/ab-comparator/run.ts \
  "--expected=$EXPECTED" "--report=$REPORT" "$@" > "$OUT/comparator.log" 2>&1
rc=$?

tail -4 "$OUT/comparator.log" >&2
printf 'comparator exit code: %s  (report: %s)\n' "$rc" "$REPORT" >&2

# -- STEP 2: THE EVIDENCE CHECK -------------------------------------------------------
# The committed-report gate is run first to produce the git facts, and ITS OWN EXIT CODE IS NOT
# THIS SCRIPT'S VERDICT: it goes red whenever ANY lane on the ref is unbacked, and four of the five
# lanes are. `check-run-evidence.mjs` reads that gate's JSON and answers for THIS LANE ONLY.
GATEJSON="$OUT/lane-report-gate.json"
node "$(winpath "$HERE/check-lane-report-committed.mjs")" \
  --repo "$(winpath "$API")" --ref HEAD --out "$(winpath "$GATEJSON")" \
  > "$OUT/lane-report-gate.log" 2>&1
gaterc=$?
printf 'committed-report gate exit code: %s  (informational; not this script'"'"'s verdict)\n' "$gaterc" >&2

node "$(winpath "$HERE/check-run-evidence.mjs")" \
  --lane "$AB_LANE" \
  --comparator-exit "$rc" \
  --gate-report "$(winpath "$GATEJSON")" \
  --report "$REPORT" \
  --out "$(winpath "$OUT/run-evidence.json")" \
  $RECORDING \
  > "$OUT/run-evidence.log" 2>&1
evrc=$?
cat "$OUT/run-evidence.log" >&2

# The verdict is the evidence check's exit code, and it is a SUPERSET of the comparator's: it
# passes 0, 1, 2 and anything unrecognised through untouched, and adds 3 for a pass with no
# evidence in git. If it could not run at all, that is a 2 and never a pass.
if [ "$evrc" -eq 2 ] && [ "$rc" -eq 0 ]; then
  printf '%s\n' "M2-COMPARATOR-CANNOT-ANSWER: the comparison passed but the evidence check could not answer; see $OUT/run-evidence.log" >&2
fi
printf 'VERDICT (comparator %s, evidence check %s): exit %s\n' "$rc" "$evrc" "$evrc" >&2
exit "$evrc"
