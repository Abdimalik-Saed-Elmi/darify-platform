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

# THE TWO PORTS ARE ENV, with M1c's own 4601/4602 as the defaults. The machine now runs several M2
# workers and EVERY ONE of them has to re-prove M1c against ITS OWN tree - the whole point of this
# script is that THIS worktree's code has not moved M1c, so it must boot servers from THIS
# worktree. With another worker's harness already listening on 4601, this script would bind
# nothing, curl would answer from THAT worker's server, and the proof would be a proof about
# somebody else's code. A worker therefore passes its own two harness ports.
# (m2-financial-admin, 25 November 2026, which found 4601 and 4602 already in use.)
M1C_MONGO_PORT="${M1C_MONGO_PORT:-4601}"
M1C_POSTGRES_PORT="${M1C_POSTGRES_PORT:-4602}"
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

# M1c's DEFAULT LANE MEANS NOTHING THIS WORKER INTRODUCED IS SET, and `absent from the command
# line` is not the same as unset: this script is run from a shell that has AB_LANE, HARNESS_LANE
# and the lane's AB_* urls exported, and an INHERITED AB_LANE would make the comparator compare a
# lane M1c never had while this script reported on M1c. So they are unset here, by name.
unset AB_LANE HARNESS_LANE AB_MONGO_URL AB_POSTGRES_URL AB_MONGO_BASE AB_POSTGRES_BASE M2_EXPECTED

# -- 0. A PORT THAT ALREADY ANSWERS IS A REFUSAL, NOT A HEAD START. ------------------
#
# This cost a run, and the run LOOKED like a verdict about M1c. Both chosen ports were still held
# by this worker's own harness; the servers started here died with EADDRINUSE; `curl` answered
# happily from the OLD servers; and the comparator then reported `28 read route(s) with no
# comparison, 6 plan(s) for a route not served` - M1c's six plans against another lane's 28
# routes. Exit 1, which reads exactly like M1c having moved. So the ports are checked BEFORE
# anything is started, and a port that answers is CANNOT ANSWER (2) with the port named.
for port in "$M1C_MONGO_PORT" "$M1C_POSTGRES_PORT"; do
  if curl -s --max-time 2 "http://127.0.0.1:$port/__harness/identity" > /dev/null 2>&1; then
    cannot "something is ALREADY listening on $port and answering /__harness/identity. This proof must boot ITS OWN servers from THIS worktree, or it is a proof about somebody else's code. Stop that server, or pass M1C_MONGO_PORT / M1C_POSTGRES_PORT."
  fi
done

# -- 1. M1c's own two servers, on M1c's own ports, with NOTHING this worker added ------
SUKAAN_DB=mongo HARNESS_PORT="$M1C_MONGO_PORT" JWT_SECRET_KEY="$SECRET" DATABASE_URL="$M1C_MONGO_URL" \
  npx ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts \
  > "$OUT/m1c-mongo.log" 2>&1 &
MONGO_PID=$!
SUKAAN_DB=postgres HARNESS_PORT="$M1C_POSTGRES_PORT" JWT_SECRET_KEY="$SECRET" \
  DATABASE_URL_POSTGRES="$M1C_POSTGRES_URL" DATABASE_URL="$M1C_POSTGRES_URL" \
  npx ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts \
  > "$OUT/m1c-postgres.log" 2>&1 &
PG_PID=$!

for port in "$M1C_MONGO_PORT" "$M1C_POSTGRES_PORT"; do
  tries=0
  until curl -s --max-time 2 "http://127.0.0.1:$port/__harness/identity" > /dev/null 2>&1; do
    tries=$((tries + 1))
    [ "$tries" -lt 90 ] || cannot "the M1c harness on $port never answered; see $OUT/m1c-*.log"
    sleep 2
  done
  say "M1c harness on $port is answering"
done

# The server that answers must be THE ONE THIS SCRIPT STARTED: its own log says so. Without this,
# a server that started between the check above and now would be believed.
for pair in "mongo:$M1C_MONGO_PORT" "postgres:$M1C_POSTGRES_PORT"; do
  label="${pair%%:*}"
  port="${pair##*:}"
  grep -q "LISTENING on http://127.0.0.1:$port" "$OUT/m1c-$label.log"
  rc=$?
  [ "$rc" -eq 0 ] || cannot "the $label server this script started never logged LISTENING on $port, so whatever is answering there is not it; see $OUT/m1c-$label.log"
done

# -- 2. the comparator, in its DEFAULT lane: nothing this worker introduced is set -----
AB_MONGO_BASE="http://127.0.0.1:$M1C_MONGO_PORT" AB_POSTGRES_BASE="http://127.0.0.1:$M1C_POSTGRES_PORT" \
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
