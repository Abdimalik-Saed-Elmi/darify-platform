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

# #121: m2-core-manager is split; the caller names the half (retake-core-manager.sh exports it).
case "${AB_LANE:-}" in
  m2-core-manager-module|m2-core-manager-rest) ;;
  *) printf '%s\n' "M2-COMPARATOR-CANNOT-ANSWER: set AB_LANE=m2-core-manager-module or m2-core-manager-rest (#121 split m2-core-manager)" >&2; exit 2 ;;
esac
export AB_LANE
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
exit "$rc"
