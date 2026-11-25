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
#
# Both harness servers must already be listening. `--record` is passed straight through, and a
# recording run exits 2 by the comparator's own rule: a recording run is not a verdict.
#
# Usage: bash apps/api/scripts/m2/run-comparator-core-manager.sh <outdir> [--record]
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: run-comparator-core-manager.sh <outdir> [--record]}"
shift || true
mkdir -p "$OUT"

# THE LANE, ITS DECLARATION FILE AND ITS LABEL are env with core-manager's values as defaults,
# so that worker's command line is unchanged. One comparator, one runner, one lane per worker.
# (m2-financial-admin, 25 November 2026.)
export AB_LANE="${AB_LANE:-m2-core-manager}"
LABEL="${M2_LANE_LABEL:-M2-COMPARATOR}"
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
EXPECTED="$(winpath "${M2_EXPECTED:-$HERE/expected-differences-core-manager.json}")"
REPORT="$(winpath "$OUT/comparator-report.json")"

cd "$API" || { printf '%s\n' "M2-COMPARATOR-CANNOT-ANSWER: $API is not a directory" >&2; exit 2; }

rm -f "$OUT/comparator-report.json"
npx ts-node -r tsconfig-paths/register --transpile-only scripts/ab-comparator/run.ts \
  "--expected=$EXPECTED" "--report=$REPORT" "$@" > "$OUT/comparator.log" 2>&1
rc=$?

tail -4 "$OUT/comparator.log" >&2
printf 'comparator exit code: %s  (report: %s)\n' "$rc" "$REPORT" >&2

# -----------------------------------------------------------------------------------------
# A COMPARATOR THAT DID NOT RUN IS NOT A FAIL. Taken from the m2-core-admin lane, which learned
# it the expensive way: a stray comment terminator left run.ts uncompilable, ts-node exited 1,
# the runner printed "comparator exit code: 1" - and 1 is the comparator's own code for FAIL. A
# whole pass was read as a verdict when nothing had been compared.
#
# So the exit code alone is not believed. The verdict is the REPORT'S `verdict` FIELD, read as
# JSON by node and never grepped out of the human half, and the two channels must agree. No
# report at all means the tool did not run: that is CANNOT ANSWER (2), never 1.
#
# A --record run writes no report and exits 2 by the comparator's own rule, so it is judged as
# itself: anything but 2 there is a fault, and a recording run never leaves this script saying
# anything a reader could take for a pass.
case " $* " in
  *" --record "*)
    if [ "$rc" -ne 2 ]; then
      printf '%s\n' "${LABEL}-CANNOT-ANSWER: a --record run must exit 2 and this one exited $rc" >&2
      exit 2
    fi
    printf '%s\n' "recording run: exit 2 as designed. A RECORDING RUN IS NOT A VERDICT." >&2
    exit 2
    ;;
esac

if [ ! -f "$OUT/comparator-report.json" ]; then
  printf '%s\n' "${LABEL}-CANNOT-ANSWER: the comparator produced NO report, so nothing was compared and exit $rc is not a verdict; see $OUT/comparator.log" >&2
  exit 2
fi
VERDICT=$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).verdict))' "$REPORT")
vrc=$?
if [ "$vrc" -ne 0 ]; then
  printf '%s\n' "${LABEL}-CANNOT-ANSWER: the report could not be read as JSON, so it states no verdict" >&2
  exit 2
fi
case "$VERDICT:$rc" in
  PASS:0) printf '%s\n' "comparator: report verdict PASS and exit code 0 - the two channels agree" >&2 ;;
  FAIL:1) printf '%s\n' "comparator: report verdict FAIL and exit code 1 - the two channels agree" >&2 ;;
  *)
    printf '%s\n' "${LABEL}-CANNOT-ANSWER: THE TWO CHANNELS DISAGREE: the report says $VERDICT and the exit code is $rc" >&2
    exit 2
    ;;
esac
exit "$rc"
