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

# M2 worker `m2-financial-manager` made the lane a variable rather than copying this file. Set
# nothing and every default below is `m2-core-manager`'s, so that run is unmoved:
#   AB_LANE         the comparator lane                 (default m2-core-manager)
#   M2_EXPECTED     the expected-differences file        (default expected-differences-core-manager.json)
#   M2_DUMP_BODIES  a directory to write BOTH sides' bodies into, for deriving the money pointer map
export AB_LANE="${AB_LANE:-m2-core-manager}"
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
DUMP=""
[ -n "${M2_DUMP_BODIES:-}" ] && DUMP="--dump-bodies=$(winpath "$M2_DUMP_BODIES")"

cd "$API" || { printf '%s\n' "M2-COMPARATOR-CANNOT-ANSWER: $API is not a directory" >&2; exit 2; }

rm -f "$OUT/comparator-report.json"
npx ts-node -r tsconfig-paths/register --transpile-only scripts/ab-comparator/run.ts \
  "--expected=$EXPECTED" "--report=$REPORT" ${DUMP:+"$DUMP"} "$@" > "$OUT/comparator.log" 2>&1
rc=$?

tail -4 "$OUT/comparator.log" >&2
printf 'comparator exit code: %s  (report: %s)\n' "$rc" "$REPORT" >&2

# THE VERDICT IS THE REPORT'S OWN `verdict` FIELD AND THIS EXIT CODE, AND THE TWO MUST AGREE.
# A comparator that did not RUN exits 1 - which is also its code for FAIL - so exit 1 with NO
# REPORT AT ALL is CANNOT ANSWER (2), never a verdict. The `m2-core-admin` lane learned this the
# expensive way: a stray `*/` left run.ts uncompilable, ts-node exited 1, and a whole pass was read
# as FAIL when nothing had been compared. Added by `m2-financial-manager`; it cannot move the
# core-manager run's verdict, only refuse to call a non-run one.
case " $* " in
  *" --record "*) exit "$rc" ;;  # a recording run writes no report and exits 2 by construction
esac
if [ ! -f "$OUT/comparator-report.json" ]; then
  printf '%s\n' "M2-COMPARATOR-CANNOT-ANSWER: no report was produced, so nothing was compared and exit $rc is not a verdict; see $OUT/comparator.log" >&2
  exit 2
fi
VERDICT=$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).verdict))' "$REPORT")
vrc=$?
if [ "$vrc" -ne 0 ]; then
  printf '%s\n' "M2-COMPARATOR-CANNOT-ANSWER: the report could not be read as JSON, so it states no verdict" >&2
  exit 2
fi
case "$VERDICT:$rc" in
  PASS:0|FAIL:1) printf '%s\n' "report verdict $VERDICT and exit code $rc - the two channels agree" >&2 ;;
  *) printf '%s\n' "M2-COMPARATOR-CANNOT-ANSWER: THE TWO CHANNELS DISAGREE: the report says $VERDICT and the exit code is $rc" >&2; exit 2 ;;
esac
exit "$rc"
