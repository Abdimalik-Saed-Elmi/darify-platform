#!/usr/bin/env bash
# P2-17 (issue #214) - THE WRITE COMPARATOR AS IT WAS RUN FOR THE PORT OF HRM PEOPLE'S SIX WRITES.
# Not a tool: the exact sequence, kept so the committed reports beside it can be recomputed. The shape of
# ../P2-16-tenants/as-run.sh (a fresh mongod and database per run), with no seed, no extra index and no checksum:
#
#   no seed         the fixture holds five Employees (two with a login, each with three payroll lines) and no Designation;
#                   nothing is prepared. A Designation's edit or delete addresses one its scenario's own POST made.
#   no checksum     no HRM people write writes money (core-writes classes HR1-HR6, observed at the pin: Designation,
#                   Employee and User only - the delete of a staff member with payroll lines included).
#   ENABLED_MODULES not set: /hrm has no module gate.
#
#   bash as-run.sh <pin-worktree> <head-worktree> <outdir> <dbpath-prefix>
#   PIN_SHA=<pin> must name <pin-worktree>'s commit; DRY=1 skips the pin and clean-tree checks (the calibration runs:
#   Express against Express, <head-worktree> = <pin-worktree>).
#
# The comparator is frozen (owner ruling 6 Dec): run-lane.sh, run.ts, judge.ts, serve-arm.ts are used as they are.
# The PIN tree's own run-lane.sh runs every step but `serve`; arm A (MongoDB) is the Express routes at the pin, arm B
# (PostgreSQL) the NestJS routes at HEAD.
#
#   POST /api/v1/admin/hrm/designations     PUT, DELETE /api/v1/admin/hrm/designations/:designationId
#   POST /api/v1/admin/hrm/staff            PUT, DELETE /api/v1/admin/hrm/staff/:employeeId
#
# A staff login's 2xx, the Employee write failing after its login, a body naming a row by id and the four reads are
# proven by src/gateway/hr-people-handover.test.ts; the login's answer on PostgreSQL by
# src/areas/hr/people/infrastructure/prisma-people.postgres.test.ts.
# THE VERDICT IS THE EXIT CODE: 0 = for every route run 1 PASS (and, without RUNS=1, run 2 PASS and cmp 0).
# ONLY="slug ..." runs just those routes (resume); RUNS=1 stops after run 1 (the owner's emergency rule of 16 Dec: one
# comparator run of record for a non-money slice).
set -u
export MSYS_NO_PATHCONV=1
PIN="$(cd "${1:?pin}" && pwd)"; HEAD="$(cd "${2:?head}" && pwd)"
OUT="${3:?outdir}"; DBP="${4:?dbpath-prefix}"
mkdir -p "$OUT" && OUT="$(cd "$OUT" && pwd)"
export P2_MONGO_PORT="${P2_MONGO_PORT:-27828}" P2_PG_DB="${P2_PG_DB:-p202_stf_w214}"
export P2_ARM_MONGO_PORT="${P2_ARM_MONGO_PORT:-4991}" P2_ARM_PG_PORT="${P2_ARM_PG_PORT:-4992}"
gitin() { local d="$1"; shift; (cd "$d" && git "$@"); }  # MSYS_NO_PATHCONV=1 would hand git.exe a /c/... path for -C
say() { printf '%s\n' "$*" >&2; }
winpath() { cygpath -w "$1"; }

case "$(gitin "$PIN" rev-parse HEAD)" in ${PIN_SHA:-__unset__}*) ;; *) [ "${DRY:-0}" = 1 ] || { say "pin is not ${PIN_SHA:-the stated pin}"; exit 2; } ;; esac
[ "${DRY:-0}" = 1 ] || for w in "$PIN" "$HEAD"; do [ -z "$(gitin "$w" status --porcelain -- apps/api package.json pnpm-lock.yaml)" ] || { say "$w is dirty"; exit 2; }; done
{ echo "pin $(gitin "$PIN" rev-parse HEAD)"; echo "head $(gitin "$HEAD" rev-parse HEAD)"; } > "$OUT/trees.txt"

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
  for port in "$P2_ARM_MONGO_PORT" "$P2_ARM_PG_PORT"; do
    local ok=0 body
    for _ in $(seq 1 180); do body="$(curl -s --max-time 2 "http://127.0.0.1:$port/__p2/identity")"; case "$body" in *'"provider"'*) ok=1; break ;; esac; sleep 1; done
    [ "$ok" -eq 1 ] || { say "arm on $port never stated its identity"; exit 2; }
    printf '%s %s\n' "$port" "$body" >> "$CUR/identity.txt"; say "arm $port: $body"
  done
}
arms_up() { CUR="$1"; start_arm mongo "$P2_ARM_MONGO_PORT" "$2/apps/api"; start_arm postgres "$P2_ARM_PG_PORT" "$HEAD/apps/api"; await_arms; }
arms_down() {
  local keep="$OUT/.keep"; : > "$keep"
  while read -r pid label; do
    case "$label" in arm-*) powershell.exe -NoProfile -Command "Stop-Process -Id $pid -ErrorAction SilentlyContinue" > /dev/null 2>&1 < /dev/null; say "stopped $label (PID $pid)" ;; *) printf '%s %s\n' "$pid" "$label" >> "$keep" ;; esac
  done < "$OUT/pids"
  mv "$keep" "$OUT/pids"
  for port in "$P2_ARM_MONGO_PORT" "$P2_ARM_PG_PORT"; do for _ in $(seq 1 30); do (exec 3<>/dev/tcp/127.0.0.1/$port) 2>/dev/null || break; sleep 1; done; done
}
verdict() { node -e "const r=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.stdout.write(r.verdict+' exit='+r.exitCode)" "$(winpath "$1")"; }
: > "$OUT/pids"
ALL=0
VERDICTS="$OUT/verdicts.json"; printf '[' > "$VERDICTS"; SEP=""

one_route() { # slug route lane-tree arm-a-tree
  local slug="$1" route="$2" lane_tree="$3" arm_a="$4" R1 R2 rc
  if [ -n "${ONLY:-}" ]; then case " $ONLY " in *" $slug "*) ;; *) return 0 ;; esac; fi
  local LANE="$lane_tree/apps/api/scripts/p2/write-comparator/run-lane.sh" D="$DBP-$slug" D2="$DBP-$slug-run2"
  R1="$OUT/$slug/run1"; R2="$OUT/$slug/run2"; mkdir -p "$R1" "$R2"
  export P2_ROUTE="$route"
  lane() { bash "$LANE" "$@"; rc=$?; [ "$rc" -eq 0 ] || { say "run-lane.sh $2 ($route) exit $rc"; arms_down; bash "$LANE" "$1" "$2" stop dropdbs; exit "$rc"; }; }
  lane "$R1" "$D" mongod replset source pgdb ddl load
  arms_up "$R1" "$arm_a"
  # A FAIL (exit 1) is a verdict: record it and go on to the next route. Anything else (2 = cannot answer) stops.
  bash "$LANE" "$R1" "$D" compare; rc=$?
  case "$rc" in 0|1) ;; *) say "run-lane.sh compare ($route) exit $rc"; arms_down; bash "$LANE" "$R1" "$D" stop dropdbs; exit "$rc" ;; esac
  say "$route run 1: $(verdict "$R1/report-run1.json")"
  arms_down
  if [ "${RUNS:-2}" = 1 ]; then
    bash "$LANE" "$R1" "$D" stop dropdbs
    printf '%s{"route":"%s","run1":"%s"}' "$SEP" "$route" "$(verdict "$R1/report-run1.json")" >> "$VERDICTS"; SEP=","
    [ "$(verdict "$R1/report-run1.json")" = "PASS exit=0" ] || ALL=1
    return 0
  fi
  # Run 2 starts from NOTHING, as run 1 did: a new mongod on a new dbpath and the PostgreSQL database re-created.
  bash "$LANE" "$R1" "$D" stop dropdbs
  lane "$R2" "$D2" mongod replset source pgdb ddl load
  arms_up "$R2" "$arm_a"
  lane "$R2" "$D2" compare
  mv "$R2/report-run1.json" "$R2/report-run2.json"; mv "$R2/report-run1.log" "$R2/report-run2.log"
  say "$route run 2: $(verdict "$R2/report-run2.json")"
  arms_down
  cmp "$R1/report-run1.json" "$R2/report-run2.json" > "$OUT/$slug/cmp-run1-run2.txt" 2>&1; local CMP=$?
  printf 'cmp run1/report-run1.json run2/report-run2.json -> exit %s\n' "$CMP" >> "$OUT/$slug/cmp-run1-run2.txt"
  bash "$LANE" "$R2" "$D2" stop dropdbs
  local V1 V2; V1="$(verdict "$R1/report-run1.json")"; V2="$(verdict "$R2/report-run2.json")"
  printf '%s{"route":"%s","run1":"%s","run2":"%s","cmpExit":%s}' "$SEP" "$route" "$V1" "$V2" "$CMP" >> "$VERDICTS"; SEP=","
  [ "$V1" = "PASS exit=0" ] && [ "$V2" = "PASS exit=0" ] && [ "$CMP" -eq 0 ] || ALL=1
}

H=/api/v1/admin/hrm
one_route "designations-post" "POST $H/designations" "$PIN" "$PIN"
one_route "designations-put" "PUT $H/designations/:designationId" "$PIN" "$PIN"
one_route "designations-delete" "DELETE $H/designations/:designationId" "$PIN" "$PIN"
one_route "staff-post" "POST $H/staff" "$PIN" "$PIN"
one_route "staff-put" "PUT $H/staff/:employeeId" "$PIN" "$PIN"
one_route "staff-delete" "DELETE $H/staff/:employeeId" "$PIN" "$PIN"
printf ']\n' >> "$VERDICTS"
cat "$VERDICTS"
exit "$ALL"
