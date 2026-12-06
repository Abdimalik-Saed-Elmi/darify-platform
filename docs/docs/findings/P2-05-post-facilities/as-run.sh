#!/usr/bin/env bash
# P2-05 (issue #103) - THE WRITE COMPARATOR AS IT WAS RUN FOR THE PORT OF POST /facilities. Not a tool: the
# exact sequence, kept so the committed reports beside it can be recomputed.
#
#   bash as-run.sh <pin-worktree> <head-worktree> <outdir> <scratch-dbpath>
#
# The comparator is frozen (owner ruling 6 Dec). Its lane, run-lane.sh, starts BOTH arms from its own
# tree. After the deletion there is no single tree with both: the Express route exists only at the
# pinned ref (<pin-worktree>, the last commit with it), and the NestJS route only at HEAD. ADR-057's arm A
# is a recording of the pinned ref; no write recorder exists (record-replay.mjs proxies reads), so arm A
# here is the pinned ref SERVED LIVE instead - the same answers a recording would hold, taken now.
#
# So this runs the PINNED run-lane.sh, unchanged, for every step but `serve`: mongod, replset, source,
# pgdb, ddl and load from one fixture, and `compare` (run.ts at the pinned ref, its bindings, its
# scenarios, its 60-row inventory pin). Only the arms are started here, with run-lane.sh's own command
# line and environment, and ONE difference:
#
#   arm A, MongoDB    serve-arm.ts in <pin-worktree>   - POST /facilities on Express
#   arm B, PostgreSQL serve-arm.ts in <head-worktree>  - POST /facilities on NestJS
#
# run 2 re-loads the fixture and restarts both arms, and the two reports must be byte-identical (cmp), as
# run-lane.sh's compare2 requires. The probe (probe-long-name.json, the #117 finding) runs once more on a
# fresh load. Every PID started is recorded in <outdir>/pids and stopped by PID; the database is dropped.
# THE VERDICT IS THE EXIT CODE: 0 = run 1 PASS, run 2 PASS, the two reports byte-identical, and every
# probe scenario identical on both arms (the probe run's own verdict is FAIL on coverage by design).
set -u
export MSYS_NO_PATHCONV=1
PIN="$(cd "${1:?pin}" && pwd)"; HEAD="$(cd "${2:?head}" && pwd)"; OUT="${3:?outdir}"; DBPATH="${4:?dbpath}"
mkdir -p "$OUT" && OUT="$(cd "$OUT" && pwd)"
export P2_MONGO_PORT="${P2_MONGO_PORT:-27817}" P2_PG_DB="${P2_PG_DB:-p202_p205}"
LANE="$PIN/apps/api/scripts/p2/write-comparator/run-lane.sh"
R1="$OUT/run1"; R2="$OUT/run2"; RP="$OUT/probe"
mkdir -p "$R1" "$R2" "$RP"
say() { printf '%s\n' "$*" >&2; }
winpath() { cygpath -w "$1"; }

# run-lane.sh's environment for the arms (its lines 48-75), unchanged.
FROZEN_NOW="2026-12-01T12:00:00.000Z"
LANE_MONGO="mongodb://127.0.0.1:$P2_MONGO_PORT"
export JWT_SECRET_KEY="p2-02-write-comparator-harness-secret-not-a-real-one"
export DATABASE_URL_POSTGRES="postgresql://sukaan:sukaan@localhost:5432/$P2_PG_DB"
P2_MONGO_URL="$LANE_MONGO/p202_mongo?replicaSet=p202"

start_arm() { # label port api-dir
  local label="$1" port="$2" api="$3" pid
  if (exec 3<>/dev/tcp/127.0.0.1/$port) 2>/dev/null; then say "port $port is already held"; exit 2; fi
  if [ "$label" = mongo ]; then export SUKAAN_DB=mongo DATABASE_URL="$P2_MONGO_URL"; else export SUKAAN_DB=postgres; unset DATABASE_URL; fi
  P2_ARM_PORT="$port" HARNESS_FROZEN_NOW="$FROZEN_NOW" NODE_ENV=test \
  DO_SPACES_ACCESS_KEY_ID= DO_SPACES_SECRET_ACCESS_KEY= DO_SPACES_BUCKET= DO_SPACES_ENDPOINT= \
    powershell.exe -NoProfile -Command "\$p = Start-Process -FilePath '$(winpath "$(command -v node)")' -ArgumentList '--require','$(winpath "$api/scripts/m2/freeze-clock.cjs")','-r','ts-node/register/transpile-only','-r','tsconfig-paths/register','scripts/p2/write-comparator/serve-arm.ts' -WorkingDirectory '$(winpath "$api")' -RedirectStandardOutput '$(winpath "$CUR/09-arm-$label.out")' -RedirectStandardError '$(winpath "$CUR/09-arm-$label.err")' -PassThru; \$p.Id" > "$OUT/.pid" 2>&1 < /dev/null
  pid="$(tr -d '\r' < "$OUT/.pid" | grep -E '^[0-9]+$' | head -1)"; rm -f "$OUT/.pid"
  [ -n "$pid" ] || { say "the $label arm did not start"; exit 2; }
  printf '%s arm-%s\n' "$pid" "$label" >> "$OUT/pids"; say "started arm-$label ($api) as PID $pid"
  unset SUKAAN_DB DATABASE_URL
}
await_arms() {
  for port in 4821 4822; do
    local ok=0 body
    for _ in $(seq 1 180); do body="$(curl -s --max-time 2 "http://127.0.0.1:$port/__p2/identity")"; case "$body" in *'"provider"'*) ok=1; break ;; esac; sleep 1; done
    [ "$ok" -eq 1 ] || { say "arm on $port never stated its identity"; exit 2; }
    printf '%s %s\n' "$port" "$body" >> "$CUR/identity.txt"; say "arm $port: $body"
  done
}
arms_up() { CUR="$1"; start_arm mongo 4821 "$PIN/apps/api"; start_arm postgres 4822 "$HEAD/apps/api"; await_arms; }
arms_down() {
  local keep="$OUT/.keep"; : > "$keep"
  while read -r pid label; do
    case "$label" in arm-*) powershell.exe -NoProfile -Command "Stop-Process -Id $pid -ErrorAction SilentlyContinue" > /dev/null 2>&1 < /dev/null; say "stopped $label (PID $pid)" ;; *) printf '%s %s\n' "$pid" "$label" >> "$keep" ;; esac
  done < "$OUT/pids"
  mv "$keep" "$OUT/pids"
  for port in 4821 4822; do for _ in $(seq 1 30); do (exec 3<>/dev/tcp/127.0.0.1/$port) 2>/dev/null || break; sleep 1; done; done
}
verdict() { node -e "const r=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.stdout.write(r.verdict+' exit='+r.exitCode)" "$(winpath "$1")"; }
lane() { bash "$LANE" "$@"; local rc=$?; [ "$rc" -eq 0 ] || { say "run-lane.sh $2... exit $rc"; teardown; exit "$rc"; }; }
teardown() {
  arms_down
  bash "$LANE" "$R1" "$DBPATH" stop dropdbs
}
: > "$OUT/pids"

# Setup and run 1. run-lane.sh records the mongod's PID in run1/pids.
lane "$R1" "$DBPATH" mongod replset source pgdb ddl load
arms_up "$R1"
lane "$R1" "$DBPATH" compare
say "run 1: $(verdict "$R1/report-run1.json")"

# Run 2: a fresh load, fresh arms.
arms_down
cp "$R1/03-collections.txt" "$R2/03-collections.txt"
lane "$R2" "$DBPATH" load
arms_up "$R2"
lane "$R2" "$DBPATH" compare
mv "$R2/report-run1.json" "$R2/report-run2.json"; mv "$R2/report-run1.log" "$R2/report-run2.log"
say "run 2: $(verdict "$R2/report-run2.json")"
cmp "$R1/report-run1.json" "$R2/report-run2.json" > "$OUT/cmp-run1-run2.txt" 2>&1; CMP=$?
printf 'cmp run1/report-run1.json run2/report-run2.json -> exit %s\n' "$CMP" >> "$OUT/cmp-run1-run2.txt"

# The #117 probe on a fresh load, fresh arms (run.ts --scenarios, the pinned ref's own probe file).
arms_down
cp "$R1/03-collections.txt" "$RP/03-collections.txt"
lane "$RP" "$DBPATH" load
arms_up "$RP"
(cd "$PIN/apps/api" && P2_MONGO_BASE=http://127.0.0.1:4821 P2_PG_BASE=http://127.0.0.1:4822 P2_MONGO_URL="$P2_MONGO_URL" P2_PG_URL="$DATABASE_URL_POSTGRES" \
  AB_POSTGRES_URL="$DATABASE_URL_POSTGRES" P2_ARMS_FROZEN_NOW="$FROZEN_NOW" \
  npx ts-node -r tsconfig-paths/register --transpile-only scripts/p2/write-comparator/run.ts \
  "--route=POST /api/v1/admin/facilities" "--report=$(winpath "$RP/report-probe-long-name.json")" \
  "--scenarios=$(winpath "$PIN/apps/api/scripts/p2/write-comparator/probe-long-name.json")") > "$RP/report-probe-long-name.log" 2>&1
PROBE_RC=$?
say "probe: $(verdict "$RP/report-probe-long-name.json") (rc $PROBE_RC)"

teardown
V1="$(verdict "$R1/report-run1.json")"; V2="$(verdict "$R2/report-run2.json")"; VP="$(verdict "$RP/report-probe-long-name.json")"
# A probe is a finding, not the gate: run.ts applies the binding's COVERAGE rules to --scenarios too, so a
# one-scenario probe file always ends FAIL on coverage (observed in the dry run). Its finding is its
# scenarios' own verdicts - every one identical on both arms - read from the same report.
PS="$(node -e "const r=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));const ok=r.scenarios.length>0&&r.failedScenarios.length===0&&r.scenarios.every(s=>s.verdict==='PASS');process.stdout.write(ok?'IDENTICAL':'DIFFERENT')" "$(winpath "$RP/report-probe-long-name.json")")"
printf '{"run1":"%s","run2":"%s","cmpExit":%s,"probe":"%s","probeScenarios":"%s"}\n' "$V1" "$V2" "$CMP" "$VP" "$PS" > "$OUT/verdicts.json"
cat "$OUT/verdicts.json"
[ "$V1" = "PASS exit=0" ] && [ "$V2" = "PASS exit=0" ] && [ "$CMP" -eq 0 ] && [ "$PS" = "IDENTICAL" ]
