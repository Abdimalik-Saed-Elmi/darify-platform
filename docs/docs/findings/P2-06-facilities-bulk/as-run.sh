#!/usr/bin/env bash
# P2-06 (issue #104) - THE WRITE COMPARATOR AS IT WAS RUN FOR THE PORT OF POST /facilities/bulk (both mounts)
# AND FOR THE MANAGER MOUNT OF POST /facilities (the #132 review's follow-up). Not a tool: the exact
# sequence, kept so the committed reports beside it can be recomputed. The shape of
# ../P2-05-post-facilities/as-run.sh, one route at a time.
#
#   bash as-run.sh <pin104-worktree> <pin103-worktree> <cmp103-worktree> <head-worktree> <outdir> <dbpath-prefix>
#
# The comparator is frozen (owner ruling 6 Dec): run-lane.sh, run.ts, judge.ts, serve-arm.ts are used as
# they are. After a deletion there is no single tree with both arms, so, as P2-05 did, this runs a lane
# tree's OWN run-lane.sh for every step but `serve`, and starts the two arms here with run-lane.sh's own
# command line and environment - arm A (MongoDB) the Express route at its pinned ref, arm B (PostgreSQL)
# the NestJS route at HEAD:
#
#   route                                  lane tree (run.ts, bindings, inventory)   arm A (Express)   arm B
#   POST /api/v1/admin/facilities/bulk     <pin104>                                  <pin104>          <head>
#   POST /api/v1/manager/facilities/bulk   <pin104>                                  <pin104>          <head>
#   POST /api/v1/manager/facilities        <cmp103>                                  <pin103>          <head>
#
# <pin104> is the last commit with POST /facilities/bulk on Express (its bindings and scenarios are
# committed there). <pin103> is f4eee62a, #103's pinned ref, the last commit with POST /facilities on
# Express, checked out clean. <cmp103> is f4eee62a too, with exactly two files laid over it from <pin104>:
# scripts/p2/write-comparator/bindings.ts and scenarios-manager-facilities.json - because run.ts reads
# the route's model set from core-writes/inventory.json, which lost POST /manager/facilities when #103
# deleted it; at f4eee62a the inventory still holds it (the comparator dir is byte-identical between
# f4eee62a and <pin104> apart from those files: `git diff f4eee62a <pin104> -- apps/api/scripts/p2/write-comparator`).
#
# Per route: a fresh mongod and PostgreSQL database, the fixture loaded, run 1; a fresh load and fresh arms,
# run 2; the two reports must be byte-identical (cmp). Every PID started is recorded and stopped by PID; the
# database is dropped. THE VERDICT IS THE EXIT CODE: 0 = for every route run 1 PASS, run 2 PASS, cmp 0.
set -u
export MSYS_NO_PATHCONV=1
P104="$(cd "${1:?pin104}" && pwd)"; P103="$(cd "${2:?pin103}" && pwd)"; C103="$(cd "${3:?cmp103}" && pwd)"; HEAD="$(cd "${4:?head}" && pwd)"
OUT="${5:?outdir}"; DBP="${6:?dbpath-prefix}"
mkdir -p "$OUT" && OUT="$(cd "$OUT" && pwd)"
export P2_MONGO_PORT="${P2_MONGO_PORT:-27825}" P2_PG_DB="${P2_PG_DB:-p202_p206}"
export P2_ARM_MONGO_PORT="${P2_ARM_MONGO_PORT:-4851}" P2_ARM_PG_PORT="${P2_ARM_PG_PORT:-4852}"
gitin() { local d="$1"; shift; (cd "$d" && git "$@"); }  # MSYS_NO_PATHCONV=1 would hand git.exe a /c/... path for -C
say() { printf '%s\n' "$*" >&2; }
winpath() { cygpath -w "$1"; }

# The overlay is checked, not trusted: <cmp103> must be f4eee62a plus exactly the two files, equal to <pin104>'s.
[ "$(gitin "$P103" rev-parse HEAD)" = f4eee62ae6072d1325300b967d9459371bc9766f ] || { say "pin103 is not f4eee62a"; exit 2; }
[ -z "$(gitin "$P103" status --porcelain)" ] || { say "pin103 is dirty"; exit 2; }
[ "$(gitin "$C103" rev-parse HEAD)" = f4eee62ae6072d1325300b967d9459371bc9766f ] || { say "cmp103 is not f4eee62a"; exit 2; }
for f in bindings.ts scenarios-manager-facilities.json; do
  gitin "$P104" show "HEAD:apps/api/scripts/p2/write-comparator/$f" > "$C103/apps/api/scripts/p2/write-comparator/$f"
done
DIRTY="$(gitin "$C103" status --porcelain | sort | tr '\n' ' ')"
[ "$DIRTY" = " M apps/api/scripts/p2/write-comparator/bindings.ts ?? apps/api/scripts/p2/write-comparator/scenarios-manager-facilities.json " ] || { say "cmp103 holds more than the overlay: $DIRTY"; exit 2; }
for w in "$P104" "$HEAD"; do [ -z "$(gitin "$w" status --porcelain -- apps/api package.json pnpm-lock.yaml)" ] || { say "$w is dirty"; exit 2; }; done
{ echo "pin104 $(gitin "$P104" rev-parse HEAD)"; echo "pin103 $(gitin "$P103" rev-parse HEAD)"; echo "cmp103 $(gitin "$C103" rev-parse HEAD) + overlay of bindings.ts and scenarios-manager-facilities.json from pin104"; echo "head $(gitin "$HEAD" rev-parse HEAD)"; } > "$OUT/trees.txt"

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
  local LANE="$lane_tree/apps/api/scripts/p2/write-comparator/run-lane.sh" D="$DBP-$slug"
  R1="$OUT/$slug/run1"; R2="$OUT/$slug/run2"; mkdir -p "$R1" "$R2"
  export P2_ROUTE="$route"
  lane() { bash "$LANE" "$@"; rc=$?; [ "$rc" -eq 0 ] || { say "run-lane.sh $2 ($route) exit $rc"; arms_down; bash "$LANE" "$R1" "$D" stop dropdbs; exit "$rc"; }; }
  lane "$R1" "$D" mongod replset source pgdb ddl load
  arms_up "$R1" "$arm_a"
  lane "$R1" "$D" compare
  say "$route run 1: $(verdict "$R1/report-run1.json")"
  arms_down
  cp "$R1/03-collections.txt" "$R2/03-collections.txt"
  lane "$R2" "$D" load
  arms_up "$R2" "$arm_a"
  lane "$R2" "$D" compare
  mv "$R2/report-run1.json" "$R2/report-run2.json"; mv "$R2/report-run1.log" "$R2/report-run2.log"
  say "$route run 2: $(verdict "$R2/report-run2.json")"
  arms_down
  cmp "$R1/report-run1.json" "$R2/report-run2.json" > "$OUT/$slug/cmp-run1-run2.txt" 2>&1; local CMP=$?
  printf 'cmp run1/report-run1.json run2/report-run2.json -> exit %s\n' "$CMP" >> "$OUT/$slug/cmp-run1-run2.txt"
  bash "$LANE" "$R1" "$D" stop dropdbs
  local V1 V2; V1="$(verdict "$R1/report-run1.json")"; V2="$(verdict "$R2/report-run2.json")"
  printf '%s{"route":"%s","run1":"%s","run2":"%s","cmpExit":%s}' "$SEP" "$route" "$V1" "$V2" "$CMP" >> "$VERDICTS"; SEP=","
  [ "$V1" = "PASS exit=0" ] && [ "$V2" = "PASS exit=0" ] && [ "$CMP" -eq 0 ] || ALL=1
}

one_route admin-bulk "POST /api/v1/admin/facilities/bulk" "$P104" "$P104"
one_route manager-bulk "POST /api/v1/manager/facilities/bulk" "$P104" "$P104"
one_route manager-create "POST /api/v1/manager/facilities" "$C103" "$P103"
printf ']\n' >> "$VERDICTS"
gitin "$C103" checkout -- apps/api/scripts/p2/write-comparator/bindings.ts; rm -f "$C103/apps/api/scripts/p2/write-comparator/scenarios-manager-facilities.json"
cat "$VERDICTS"
exit "$ALL"
