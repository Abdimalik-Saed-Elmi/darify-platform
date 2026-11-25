#!/usr/bin/env bash
# M2 worker `m2-core-manager` - PROVE M1c STILL PASSES after the lane changes to run.ts and
# serve-aggregate.ts.
#
# `run.ts` and `serve-aggregate.ts` are shared. The brief's condition is that M1c's existing pass -
# 6 routes, exit 0, 142 declared differences - must still pass, and that it be PROVED rather than
# asserted. So this boots M1c's own two harness servers on M1c's own ports against M1c's own two
# databases, with NOTHING set that this worker introduced (no HARNESS_LANE, no AB_LANE), and
# requires:
#
#   exit code 0, report verdict PASS, 6 read routes, 0 uncompared routes, 142 differences.
#
# Every one of those five is read from the comparator's JSON report or its exit code, never from its
# prose, and every exit code is captured into a variable on its own line.
#
# Usage: bash apps/api/scripts/m2/prove-m1c-unmoved.sh <outdir>
set -u
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: prove-m1c-unmoved.sh <outdir>}"
mkdir -p "$OUT"

# PORTS, OVERRIDABLE - taken from m2-core-manager's script, which hardcoded M1c's own 4601/4602.
# They default to those, and m2-core-admin must override them: on this machine 4601 and 4602 were
# ALREADY SERVING sukaan_ab_mongo and sukaan_pg_ab from another worker's process, so binding them
# would have failed - and, worse, pointing the comparator at them would have proved nothing about
# THIS tree's serve-aggregate.ts, which is the only thing a re-proof of M1c is for.
M1C_MONGO_PORT="${M1C_MONGO_PORT:-4601}"
M1C_PG_PORT="${M1C_PG_PORT:-4602}"
M1C_MONGO_URL="${M1C_MONGO_URL:-mongodb://127.0.0.1:27017/sukaan_ab_mongo}"
M1C_POSTGRES_URL="${M1C_POSTGRES_URL:-postgresql://sukaan:sukaan@localhost:5432/sukaan_pg_ab}"
SECRET="${JWT_SECRET_KEY:-m1c-reproof-harness-jwt-secret-key-not-a-real-one}"

say() { printf '%s\n' "$*" >&2; }
fail() { say "M1C-REPROOF-FAIL: $*"; cleanup; exit 1; }
cannot() { say "M1C-REPROOF-CANNOT-ANSWER: $*"; cleanup; exit 2; }

MONGO_PID=""
PG_PID=""
cleanup() {
  [ -n "$MONGO_PID" ] && kill "$MONGO_PID" 2> /dev/null
  [ -n "$PG_PID" ] && kill "$PG_PID" 2> /dev/null
  return 0
}
trap cleanup EXIT

cd "$API" || cannot "$API is not a directory"

# -- 1. M1c's own two servers, on M1c's own ports, with NOTHING this worker added ------
SUKAAN_DB=mongo HARNESS_PORT="$M1C_MONGO_PORT" JWT_SECRET_KEY="$SECRET" DATABASE_URL="$M1C_MONGO_URL" \
  npx ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts \
  > "$OUT/m1c-mongo.log" 2>&1 &
MONGO_PID=$!
SUKAAN_DB=postgres HARNESS_PORT="$M1C_PG_PORT" JWT_SECRET_KEY="$SECRET" \
  DATABASE_URL_POSTGRES="$M1C_POSTGRES_URL" DATABASE_URL="$M1C_POSTGRES_URL" \
  npx ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts \
  > "$OUT/m1c-postgres.log" 2>&1 &
PG_PID=$!

# A PORT THAT ANSWERS IS NOT A SERVER YOU STARTED - m2-core-admin paid a run to learn this, and
# the fix belongs in the shared script. Its own m2 harness had survived a SIGTERM on these ports;
# the two servers started here died with EADDRINUSE; and this readiness loop, which only asked
# whether SOMETHING answered, was satisfied by the surviving server. The comparator then ran
# against the WRONG DATABASES serving the WRONG 34 ROUTES and reported "M1c FAIL: 28 uncompared
# routes, 232 undeclared differences" - a false verdict about a certified milestone, produced by a
# channel nobody had checked the identity of.
#
# So readiness is no longer "it answered". Each side must state the DATABASE M1c certified and must
# serve EXACTLY M1c's six read routes, both read back out of the running server, before a single
# comparison is believed. Anything else is CANNOT ANSWER, never a verdict about M1c.
expect_side() {
  port="$1"; want_db="$2"; label="$3"
  tries=0
  until curl -s --max-time 2 "http://127.0.0.1:$port/__harness/identity" > /dev/null 2>&1; do
    tries=$((tries + 1))
    [ "$tries" -lt 90 ] || cannot "the M1c harness on $port never answered; see $OUT/m1c-*.log"
    sleep 2
  done
  got_db=$(curl -s --max-time 5 "http://127.0.0.1:$port/__harness/identity"     | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(String(JSON.parse(s).database)))')
  [ "$got_db" = "$want_db" ] || cannot "the server on $port is serving database '$got_db', not M1c's '$want_db' - it is NOT the server this script started (a surviving process on the same port?); see $OUT/m1c-$label.log"
  got_routes=$(curl -s --max-time 5 "http://127.0.0.1:$port/__harness/route-table"     | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(String(JSON.parse(s).routes.filter(r=>r.method==="GET"&&!r.path.startsWith("/__harness")).length)))')
  [ "$got_routes" = "6" ] || cannot "the server on $port serves $got_routes read route(s), and M1c's mount set is 6 - so this is not M1c's default lane; see $OUT/m1c-$label.log"
  say "M1c harness on $port: database $got_db, $got_routes read routes - both read back out of the running server"
}
expect_side "$M1C_MONGO_PORT" "sukaan_ab_mongo" "mongo"
expect_side "$M1C_PG_PORT" "sukaan_pg_ab" "postgres"

# -- 2. the comparator, in its DEFAULT lane: nothing this worker introduced is set -----
AB_MONGO_BASE="http://127.0.0.1:$M1C_MONGO_PORT" AB_POSTGRES_BASE="http://127.0.0.1:$M1C_PG_PORT" \
  AB_MONGO_URL="$M1C_MONGO_URL" AB_POSTGRES_URL="$M1C_POSTGRES_URL" \
  DATABASE_URL="$M1C_MONGO_URL" JWT_SECRET_KEY="$SECRET" \
  npx ts-node -r tsconfig-paths/register --transpile-only scripts/ab-comparator/run.ts \
  "--report=$OUT/m1c-report.json" > "$OUT/m1c-comparator.log" 2>&1
rc=$?
say "M1c comparator exit code: $rc"
printf 'exit=%s\n' "$rc" > "$OUT/m1c-exit.txt"
[ "$rc" -eq 0 ] || fail "M1c's comparator exited $rc, not 0; see $OUT/m1c-comparator.log"

# -- 3. the five numbers, read from the JSON report ------------------------------------
node -e '
const fs = require("fs");
const r = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const got = {
  verdict: r.verdict,
  lane: r.lane,
  readRoutes: r.routeTable.readRoutes.length,
  uncompared: r.coverage.unplanned.length,
  differences: r.differences.length,
};
console.log(JSON.stringify(got));
const want = { verdict: "PASS", lane: "m1c", readRoutes: 6, uncompared: 0, differences: 142 };
let bad = 0;
for (const k of Object.keys(want)) {
  if (got[k] !== want[k]) { console.error("M1C MOVED: " + k + " is " + JSON.stringify(got[k]) + " and M1c certified " + JSON.stringify(want[k])); bad++; }
}
process.exit(bad === 0 ? 0 : 1);
' "$OUT/m1c-report.json" > "$OUT/m1c-numbers.txt" 2>&1
rc=$?
cat "$OUT/m1c-numbers.txt" >&2
[ "$rc" -eq 0 ] || fail "M1c's own numbers moved; see $OUT/m1c-numbers.txt"

say ""
say "M1C-REPROOF-PASS: exit 0, verdict PASS, lane m1c, 6 read routes, 0 uncompared, 142 differences."
exit 0
