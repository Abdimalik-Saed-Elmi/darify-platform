#!/usr/bin/env bash
# P2-09 (issue #107) - THE WRITE COMPARATOR AS IT WAS RUN FOR THE PORT OF THE BUILDING PICTURE UPLOADS -
# POST /buildings/upload/:buildingId/image (B2) and .../gallery (B3) - ON THEIR THREE REGISTRATIONS (admin
# /buildings, admin /branches alias, manager /buildings). Not a tool: the exact sequence, kept so the committed
# reports beside it can be recomputed. The shape of ../P2-09-building-put/as-run.sh, one route at a time, with
# #141's planted red (upload-byte-flipped) as a third run per route.
#
#   bash as-run.sh <pin-worktree> <head-worktree> <outdir> <dbpath-prefix>
#
# The comparator is frozen (owner ruling 6 Dec): run-lane.sh, run.ts, judge.ts, serve-arm.ts are used as
# they are. After a deletion there is no single tree with both arms, so this runs the pin tree's OWN
# run-lane.sh for every step but `serve`, and starts the two arms here with run-lane.sh's own command line
# and environment - arm A (MongoDB) the Express route at the pinned ref, arm B (PostgreSQL) the NestJS route
# at HEAD:
#
#   route                                                       lane tree   arm A (Express)   arm B
#   POST /api/v1/admin/buildings/upload/:buildingId/image         <pin>       <pin>             <head>
#   POST /api/v1/admin/buildings/upload/:buildingId/gallery       <pin>       <pin>             <head>
#   POST /api/v1/admin/branches/upload/:buildingId/image          <pin>       <pin>             <head>
#   POST /api/v1/admin/branches/upload/:buildingId/gallery        <pin>       <pin>             <head>
#   POST /api/v1/manager/buildings/upload/:buildingId/image       <pin>       <pin>             <head>
#   POST /api/v1/manager/buildings/upload/:buildingId/gallery     <pin>       <pin>             <head>
#
# <pin> is 71617e45, the last commit with the routes on Express; its bindings and scenarios are committed there.
# All six registrations are run: each was live on Express (Building.Routes.ts buildCoreRoutes).
#
# THE PLANT: run-lane.sh's own plants step restarts BOTH arms from the lane's tree (the pin), which would put
# Express on arm B. So the plant is the lane's run.ts, called here exactly as run-lane.sh's run_once calls it
# (the same command line, the same environment, which run-lane.sh exports and this script exports again from
# the same values) against the as-run's arms: arm A at the pin, arm B at HEAD. It must answer FAIL, exit 1, with
# plant.landed true - on every route.
#
# Per route: a fresh mongod and PostgreSQL database, the fixture loaded, run 1; then ANOTHER fresh mongod (a new
# dbpath) and PostgreSQL database, the fixture loaded, and fresh arms, run 2; the two reports must be byte-identical (cmp). Every PID started is recorded and stopped by PID; the
# database is dropped. Then a THIRD fresh start for the plant. THE VERDICT IS THE EXIT CODE: 0 = for every route
# run 1 PASS, run 2 PASS, cmp 0, and the plant FAIL exit 1 with plant.landed true.
set -u
export MSYS_NO_PATHCONV=1
PIN="$(cd "${1:?pin}" && pwd)"; HEAD="$(cd "${2:?head}" && pwd)"
OUT="${3:?outdir}"; DBP="${4:?dbpath-prefix}"
mkdir -p "$OUT" && OUT="$(cd "$OUT" && pwd)"
export P2_MONGO_PORT="${P2_MONGO_PORT:-27829}" P2_PG_DB="${P2_PG_DB:-p202_w107c_pics}"
export P2_ARM_MONGO_PORT="${P2_ARM_MONGO_PORT:-4961}" P2_ARM_PG_PORT="${P2_ARM_PG_PORT:-4962}"
gitin() { local d="$1"; shift; (cd "$d" && git "$@"); }  # MSYS_NO_PATHCONV=1 would hand git.exe a /c/... path for -C
say() { printf '%s\n' "$*" >&2; }
winpath() { cygpath -w "$1"; }

case "$(gitin "$PIN" rev-parse HEAD)" in 71617e45*) ;; *) say "pin is not 71617e45"; exit 2 ;; esac
for w in "$PIN" "$HEAD"; do [ -z "$(gitin "$w" status --porcelain -- apps/api package.json pnpm-lock.yaml)" ] || { say "$w is dirty"; exit 2; }; done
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
  local slug="$1" route="$2" lane_tree="$3" arm_a="$4" R1 R2 R3 rc
  local LANE="$lane_tree/apps/api/scripts/p2/write-comparator/run-lane.sh" D="$DBP-$slug" D2="$DBP-$slug-run2" D3="$DBP-$slug-plant"
  R1="$OUT/$slug/run1"; R2="$OUT/$slug/run2"; R3="$OUT/$slug/plant"; mkdir -p "$R1" "$R2" "$R3"
  export P2_ROUTE="$route"
  lane() { bash "$LANE" "$@"; rc=$?; [ "$rc" -eq 0 ] || { say "run-lane.sh $2 ($route) exit $rc"; arms_down; bash "$LANE" "$1" "$2" stop dropdbs; exit "$rc"; }; }
  lane "$R1" "$D" mongod replset source pgdb ddl load
  arms_up "$R1" "$arm_a"
  lane "$R1" "$D" compare
  say "$route run 1: $(verdict "$R1/report-run1.json")"
  arms_down
  # Run 2 starts from NOTHING, as run 1 did: a new mongod on a new dbpath and the PostgreSQL database
  # re-created. A re-load alone (P2-06's sequence) restores only the lane's copied collections, and this
  # route's 2xx writes Documents, and a fresh start keeps every run's starting state the same by construction.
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
  # The plant, from nothing again, against the as-run's arms (see the header).
  lane "$R3" "$D3" mongod replset source pgdb ddl load
  arms_up "$R3" "$arm_a"
  local P="$R3/report-plant-upload-byte-flipped.json"
  (cd "$lane_tree/apps/api" && P2_MONGO_BASE="http://127.0.0.1:$P2_ARM_MONGO_PORT" P2_PG_BASE="http://127.0.0.1:$P2_ARM_PG_PORT" \
     P2_MONGO_URL="$P2_MONGO_URL" P2_PG_URL="$DATABASE_URL_POSTGRES" P2_ARMS_FROZEN_NOW="$FROZEN_NOW" \
     npx ts-node -r tsconfig-paths/register --transpile-only scripts/p2/write-comparator/run.ts \
     "--route=$route" "--report=$(winpath "$P")" "--plant=upload-byte-flipped") > "${P%.json}.log" 2>&1
  local PRC=$?
  arms_down
  bash "$LANE" "$R3" "$D3" stop dropdbs
  local V1 V2 VP; V1="$(verdict "$R1/report-run1.json")"; V2="$(verdict "$R2/report-run2.json")"
  VP="$([ -f "$P" ] && node -e "const r=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.stdout.write(r.verdict+' exit='+r.exitCode+' landed='+Boolean(r.plant&&r.plant.landed))" "$(winpath "$P")" || echo "NO REPORT")"
  say "$route plant: $VP (process exit $PRC)"
  printf '%s{"route":"%s","run1":"%s","run2":"%s","cmpExit":%s,"plant":"%s","plantProcessExit":%s}' "$SEP" "$route" "$V1" "$V2" "$CMP" "$VP" "$PRC" >> "$VERDICTS"; SEP=","
  [ "$V1" = "PASS exit=0" ] && [ "$V2" = "PASS exit=0" ] && [ "$CMP" -eq 0 ] && [ "$VP" = "FAIL exit=1 landed=true" ] && [ "$PRC" -eq 1 ] || ALL=1
}

for kind in image gallery; do
  one_route "admin-buildings-$kind" "POST /api/v1/admin/buildings/upload/:buildingId/$kind" "$PIN" "$PIN"
  one_route "admin-branches-$kind" "POST /api/v1/admin/branches/upload/:buildingId/$kind" "$PIN" "$PIN"
  one_route "manager-buildings-$kind" "POST /api/v1/manager/buildings/upload/:buildingId/$kind" "$PIN" "$PIN"
done
printf ']\n' >> "$VERDICTS"
cat "$VERDICTS"
exit "$ALL"
