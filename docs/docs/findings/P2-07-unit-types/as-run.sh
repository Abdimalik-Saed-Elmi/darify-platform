#!/usr/bin/env bash
# P2-07 (issue #105) - THE WRITE COMPARATOR AS IT WAS RUN FOR THE PORT OF EVERY UNIT-TYPE WRITE, BOTH MOUNTS.
# Not a tool: the exact sequence, kept so the committed reports beside it can be recomputed. The shape of
# ../P2-06-facilities-rest/as-run.sh, with one addition (THE MONEY CHECKSUM, below).
#
#   bash as-run.sh <pin-worktree> <head-worktree> <outdir> <dbpath-prefix>
#
# The comparator is used as #143 left it (tooling frozen). After the deletion there is no single tree with both
# arms, so this runs the PIN tree's OWN run-lane.sh for every step but `serve`, and starts the two arms here
# with run-lane.sh's own command line and environment - arm A (MongoDB) the Express routes at the pin, arm B
# (PostgreSQL) the NestJS routes at HEAD:
#
#   route                                              lane tree   arm A (Express)   arm B (NestJS)
#   POST   /api/v1/{admin,manager}/unit-types           <pin>       <pin>             <head>
#   POST   /api/v1/{admin,manager}/unit-types/bulk      <pin>       <pin>             <head>
#   PUT    /api/v1/{admin,manager}/unit-types/:id       <pin>       <pin>             <head>
#   DELETE /api/v1/{admin,manager}/unit-types/:id       <pin>       <pin>             <head>
#
# <pin> is the last commit with the unit-type registrations on Express (its bindings, scenario files and
# in-process recording are committed there); run.ts reads each route's model set from core-writes/inventory.json,
# which still lists them at the pin. The PUT and DELETE scenarios read the Owner's Units tab (GET
# /owners/:ownerId/units, still Express on both arms) after each rate write, so the RESOLVED Management Charge of
# each Unit is compared as a response.
#
# THE MONEY CHECKSUM (#105: "prove rates and any money field by table checksum, not only by response"). The
# comparator's planted-cent arms are Facility/AuditLog-shaped and the tooling is frozen, so a planted cent in
# UnitType.serviceChargeRate cannot be expressed there. Instead, after each run's compare and before anything is
# stopped, this takes ONE sha256 per arm over the whole unit-type table - every row, every company - as lines
# "<company name>|<unit type name>|<serviceChargeRate>|<isActive>|<isDeleted>", ordered bytewise by company name
# then name, computed INSIDE each database (psql on PostgreSQL; mongosh on MongoDB). The two must be equal, in run 1
# and in run 2. The rate is rendered by each database's own shortest round-trip float text. The ids differ by
# design across the arms (ADR-055), so no id is in the line. Written to <slug>/runN/money-checksum.json.
#
# Per route: a fresh PostgreSQL database and the fixture loaded, run 1; a fresh load and fresh arms, run 2;
# the two reports must be byte-identical (cmp). Every PID started is recorded and stopped by PID; the database
# is dropped. THE VERDICT IS THE EXIT CODE: 0 = for every route run 1 PASS, run 2 PASS, cmp 0, and the money
# checksums equal on both arms in both runs.
set -u
export MSYS_NO_PATHCONV=1
PIN="$(cd "${1:?pin}" && pwd)"; HEAD="$(cd "${2:?head}" && pwd)"
OUT="${3:?outdir}"; DBP="${4:?dbpath-prefix}"
mkdir -p "$OUT" && OUT="$(cd "$OUT" && pwd)"
export P2_MONGO_PORT="${P2_MONGO_PORT:-27806}" P2_PG_DB="${P2_PG_DB:-p202_w105}"
export P2_ARM_MONGO_PORT="${P2_ARM_MONGO_PORT:-4853}" P2_ARM_PG_PORT="${P2_ARM_PG_PORT:-4854}"
gitin() { local d="$1"; shift; (cd "$d" && git "$@"); }  # MSYS_NO_PATHCONV=1 would hand git.exe a /c/... path for -C
say() { printf '%s\n' "$*" >&2; }
winpath() { cygpath -w "$1"; }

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
money_checksum() { # run-dir -> writes money-checksum.json; returns 0 when the two arms agree
  local dir="$1" pg mg
  pg="$(docker exec sukaan-pg psql -U sukaan -d "$P2_PG_DB" -tAc "SELECT encode(sha256(convert_to(coalesce(string_agg(c.name||'|'||u.name||'|'||coalesce(u.service_charge_rate::text,'null')||'|'||u.is_active::text||'|'||u.is_deleted::text, E'\\n' ORDER BY convert_to(c.name,'UTF8'), convert_to(u.name,'UTF8')),''),'UTF8')),'hex')||' '||count(*) FROM unit_type u JOIN company c ON c.id = u.company_id" | tr -d '\r')"
  mg="$(mongosh --quiet "$P2_MONGO_URL" --eval '
    const cmp = (a, b) => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
    const rows = db.UnitType.aggregate([{ $lookup: { from: "Company", localField: "companyId", foreignField: "_id", as: "c" } }]).toArray()
      .map((u) => ({ c: u.c[0].name, l: [u.c[0].name, u.name, u.serviceChargeRate == null ? "null" : String(u.serviceChargeRate), String(u.isActive), String(u.isDeleted)].join("|"), n: u.name }))
      .sort((a, b) => cmp(a.c, b.c) || cmp(a.n, b.n));
    print(require("crypto").createHash("sha256").update(rows.map((r) => r.l).join("\n"), "utf8").digest("hex") + " " + rows.length);' | tr -d '\r')"
  local same=false; [ -n "$pg" ] && [ "$pg" = "$mg" ] && same=true
  printf '{"table":"UnitType (every row, every company)","line":"<company name>|<name>|<serviceChargeRate>|<isActive>|<isDeleted>, bytewise by company name then name","postgres":"%s","mongo":"%s","equal":%s}\n' "$pg" "$mg" "$same" > "$dir/money-checksum.json"
  say "money checksum $dir: postgres $pg / mongo $mg -> equal $same"
  [ "$same" = true ]
}
: > "$OUT/pids"
ALL=0
VERDICTS="$OUT/verdicts.json"; printf '[' > "$VERDICTS"; SEP=""

one_route() { # slug route lane-tree arm-a-tree
  local slug="$1" route="$2" lane_tree="$3" arm_a="$4" R1 R2 rc
  # Resume (#105): ONLY="slug slug ..." runs just those routes, the same sequence; unset runs all eight.
  if [ -n "${ONLY:-}" ]; then case " $ONLY " in *" $slug "*) ;; *) return 0 ;; esac; fi
  local LANE="$lane_tree/apps/api/scripts/p2/write-comparator/run-lane.sh" D="$DBP-$slug"
  R1="$OUT/$slug/run1"; R2="$OUT/$slug/run2"; mkdir -p "$R1" "$R2"
  export P2_ROUTE="$route"
  lane() { bash "$LANE" "$@"; rc=$?; [ "$rc" -eq 0 ] || { say "run-lane.sh $2 ($route) exit $rc"; arms_down; bash "$LANE" "$R1" "$D" stop dropdbs; exit "$rc"; }; }
  lane "$R1" "$D" mongod replset source pgdb ddl load
  arms_up "$R1" "$arm_a"
  lane "$R1" "$D" compare
  say "$route run 1: $(verdict "$R1/report-run1.json")"
  money_checksum "$R1"; local M1=$?
  arms_down
  cp "$R1/03-collections.txt" "$R2/03-collections.txt"
  lane "$R2" "$D" load
  arms_up "$R2" "$arm_a"
  lane "$R2" "$D" compare
  mv "$R2/report-run1.json" "$R2/report-run2.json"; mv "$R2/report-run1.log" "$R2/report-run2.log"
  say "$route run 2: $(verdict "$R2/report-run2.json")"
  money_checksum "$R2"; local M2=$?
  arms_down
  cmp "$R1/report-run1.json" "$R2/report-run2.json" > "$OUT/$slug/cmp-run1-run2.txt" 2>&1; local CMP=$?
  printf 'cmp run1/report-run1.json run2/report-run2.json -> exit %s\n' "$CMP" >> "$OUT/$slug/cmp-run1-run2.txt"
  bash "$LANE" "$R1" "$D" stop dropdbs
  local V1 V2; V1="$(verdict "$R1/report-run1.json")"; V2="$(verdict "$R2/report-run2.json")"
  printf '%s{"route":"%s","run1":"%s","run2":"%s","cmpExit":%s,"moneyChecksumEqual":{"run1":%s,"run2":%s}}' "$SEP" "$route" "$V1" "$V2" "$CMP" "$([ "$M1" -eq 0 ] && echo true || echo false)" "$([ "$M2" -eq 0 ] && echo true || echo false)" >> "$VERDICTS"; SEP=","
  [ "$V1" = "PASS exit=0" ] && [ "$V2" = "PASS exit=0" ] && [ "$CMP" -eq 0 ] && [ "$M1" -eq 0 ] && [ "$M2" -eq 0 ] || ALL=1
}

one_route admin-post "POST /api/v1/admin/unit-types" "$PIN" "$PIN"
one_route admin-bulk "POST /api/v1/admin/unit-types/bulk" "$PIN" "$PIN"
one_route admin-put "PUT /api/v1/admin/unit-types/:unitTypeId" "$PIN" "$PIN"
one_route admin-delete "DELETE /api/v1/admin/unit-types/:unitTypeId" "$PIN" "$PIN"
one_route manager-post "POST /api/v1/manager/unit-types" "$PIN" "$PIN"
one_route manager-bulk "POST /api/v1/manager/unit-types/bulk" "$PIN" "$PIN"
one_route manager-put "PUT /api/v1/manager/unit-types/:unitTypeId" "$PIN" "$PIN"
one_route manager-delete "DELETE /api/v1/manager/unit-types/:unitTypeId" "$PIN" "$PIN"
printf ']\n' >> "$VERDICTS"
cat "$VERDICTS"
exit "$ALL"
