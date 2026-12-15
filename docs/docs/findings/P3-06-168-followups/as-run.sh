#!/usr/bin/env bash
# P3-6 (issue #168 item 2, taken on the recommendation of the #167 review, 15 Dec: every amount the strict money rule
# guards is refused above 999,999,999.99, and a JSON -0 is written as 0) - THE WRITE COMPARATOR AS IT WAS RUN, pin
# against head. Not a tool: the exact sequence, kept so the committed reports beside it can be recomputed. A copy of
# ../P3-05-cleared-rent/as-run.sh with a third pin and ../P3-02-unit-type-rulings/as-run.sh's UnitType checksum for
# the unit-type routes.
#
#   bash as-run.sh <unit-type-pin> <units-pin> <buildings-pin> <head-worktree> <outdir> <dbpath-prefix>
#
# The comparator is frozen (owner ruling 6 Dec): run-lane.sh, run.ts, judge.ts, serve-arm.ts are used as they are.
# Each route runs ITS PIN tree's own run-lane.sh for every step but `serve` and `compare`, starts the two arms with
# run-lane.sh's own command line and environment - arm A (MongoDB) the Express routes at the pin, arm B (PostgreSQL)
# the NestJS routes at <head> - and runs the pin's run.ts with run-lane.sh's own command line, plus
# --scenarios=<the route's -ruled.json> for the ruled file. The three pins, each its predecessor slice's pin with ONE
# commit adding, per route, an above-the-bound scenario to its -ruled.json and an at-the-bound one (999,999,999.99,
# accepted on both arms) to its preserved file:
#   pin-unit-types.txt  branch p3/168-pin-unit-types, on #146's pin 1e168e69 (P3-02).
#   pin-units.txt       branch p3/168-pin-units, on #170's pin a7d27435 (P3-05).
#   pin-buildings.txt   branch p3/168-pin-buildings, on #170's buildings pin 0067abb9 (P3-05).
#
# THE ROUTES: the admin door of each request schema the bound changes. POST, POST bulk and PUT /admin/unit-types
# (UnitType checksum); POST .../units, POST .../units/bulk and PUT .../units/:unitId on /admin/buildings (Unit and
# RentalProfile checksums); POST /admin/buildings, four fresh runs (Unit and RentalProfile). The /manager/unit-types,
# /admin/branches and /manager/buildings mounts parse with the SAME schemas (strictServiceChargeRate, strictRent) and
# are not re-run; the judge reads their committed runs of record (below). -0 cannot be carried by a scenario (the
# comparator re-serialises a JSON body, and JSON.stringify(-0) is "0"); it is proven by the unit and PostgreSQL tests.
#
# PER ROUTE, one mongod and one PostgreSQL database, the fixture RE-LOADED and the arms RESTARTED before each run:
#   preserved/run1, preserved/run2  the binding's own file. Each run PASS, the two reports byte-identical (cmp), and
#                                   the money checksum equal on the two arms after each.
#   ruled/run1, ruled/run2          the route's -ruled.json. run.ts answers FAIL (the arms differ on purpose) and
#                                   exit 1. The two reports byte-identical (cmp), and each arm's checksum written; THE
#                                   JUDGE compares each with its pinned value, never with the other arm's.
#
# THE MONEY CHECKSUMS are the predecessors', unchanged: UnitType (../P3-02-unit-type-rulings/as-run.sh) for the
# unit-type routes, Unit and RentalProfile (../P3-05-cleared-rent/as-run.sh) for the rest. EACH IS SEEN RED ONCE
# before it is trusted, in the first preserved run 1 that uses it: one cent added on the PostgreSQL arm (UnitType
# Hamar Homes / Shop; then Unit 401 of Hodan Towers' annual rent on its RentalProfile and on the Unit), read back to
# have landed, the checksum must differ, then the cent is taken off and the checksum must be equal again.
#
# THE JUDGE, after every route: <head>'s ruled-writes.ts over a runs directory (judge-runs/) holding this run's route
# directories, then each route directory of the committed runs of record of #170 (P3-05), #171 (P3-04), #155 (P3-03)
# and #146 (P3-02) that this run does not repeat, attributed by the reports' own route field. Then its four refusals,
# each planted in a copy of the differences file on the first #168 entry (judge-plants.json): unexplained, stale,
# changed, no-ruling - each must exit 1 with the planted entry named in both runs.
# JUDGE_ONLY=1 runs just the judge and its plants on an <outdir> whose runs are already there.
#
# Every PID started is recorded and stopped by PID; each database is dropped. THE VERDICT IS THE EXIT CODE: 0 = every
# route's preserved runs PASS, cmp 0, checksums equal; ruled runs FAIL/1, cmp 0, checksums the same in both runs; both
# checksums seen red; the judge PASS; its four plants red as named. ONLY="slug ..." runs just those routes (resume).
set -u
export MSYS_NO_PATHCONV=1
PINUT="$(cd "${1:?unit-type-pin}" && pwd)"; PIN="$(cd "${2:?units-pin}" && pwd)"; PINB="$(cd "${3:?buildings-pin}" && pwd)"
HEAD="$(cd "${4:?head}" && pwd)"; OUT="${5:?outdir}"; DBP="${6:?dbpath-prefix}"
mkdir -p "$OUT" && OUT="$(cd "$OUT" && pwd)"
HERE="$(cd "$(dirname "$0")" && pwd)"
export P2_MONGO_PORT="${P2_MONGO_PORT:-27816}" P2_PG_DB="${P2_PG_DB:-p202_w168}"
export P2_ARM_MONGO_PORT="${P2_ARM_MONGO_PORT:-4957}" P2_ARM_PG_PORT="${P2_ARM_PG_PORT:-4958}"
gitin() { local d="$1"; shift; (cd "$d" && git "$@"); }  # MSYS_NO_PATHCONV=1 would hand git.exe a /c/... path for -C
say() { printf '%s\n' "$*" >&2; }
winpath() { cygpath -w "$1"; }

PINUT_SHA="$(tr -d '\r\n' < "$HERE/pin-unit-types.txt")"
case "$(gitin "$PINUT" rev-parse HEAD)" in "$PINUT_SHA"*) ;; *) say "unit-type pin is not $PINUT_SHA (pin-unit-types.txt)"; exit 2 ;; esac
PIN_SHA="$(tr -d '\r\n' < "$HERE/pin-units.txt")"
case "$(gitin "$PIN" rev-parse HEAD)" in "$PIN_SHA"*) ;; *) say "units pin is not $PIN_SHA (pin-units.txt)"; exit 2 ;; esac
PINB_SHA="$(tr -d '\r\n' < "$HERE/pin-buildings.txt")"
case "$(gitin "$PINB" rev-parse HEAD)" in "$PINB_SHA"*) ;; *) say "buildings pin is not $PINB_SHA (pin-buildings.txt)"; exit 2 ;; esac
for w in "$PINUT" "$PIN" "$HEAD" "$PINB"; do [ -z "$(gitin "$w" status --porcelain -- apps/api package.json pnpm-lock.yaml scripts)" ] || { say "$w is dirty"; exit 2; }; done
TREES="$OUT/trees.txt"; [ "${JUDGE_ONLY:-0}" = 1 ] && TREES="$OUT/judge-trees.txt"
{ echo "unit-type-pin $(gitin "$PINUT" rev-parse HEAD)"; echo "units-pin $(gitin "$PIN" rev-parse HEAD)"; echo "head $(gitin "$HEAD" rev-parse HEAD)"; echo "buildings-pin $(gitin "$PINB" rev-parse HEAD)"; } > "$TREES"
ARM_PIN="$PIN"  # the tree arm A and the lane run from: each route sets it to its own pin

FROZEN_NOW="2026-12-01T12:00:00.000Z"
LANE_MONGO="mongodb://127.0.0.1:$P2_MONGO_PORT"
export JWT_SECRET_KEY="p2-02-write-comparator-harness-secret-not-a-real-one"
export DATABASE_URL_POSTGRES="postgresql://sukaan:sukaan@localhost:5432/$P2_PG_DB"
P2_MONGO_URL="$LANE_MONGO/p202_mongo?replicaSet=p202"
pg() { docker exec sukaan-pg psql -U sukaan -d "$P2_PG_DB" -v ON_ERROR_STOP=1 -tAc "$1" | tr -d '\r'; }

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
arms_up() { CUR="$1"; start_arm mongo "$P2_ARM_MONGO_PORT" "$ARM_PIN/apps/api"; start_arm postgres "$P2_ARM_PG_PORT" "$HEAD/apps/api"; await_arms; }
arms_down() {
  local keep="$OUT/.keep"; : > "$keep"
  while read -r pid label; do
    case "$label" in arm-*) powershell.exe -NoProfile -Command "Stop-Process -Id $pid -ErrorAction SilentlyContinue" > /dev/null 2>&1 < /dev/null; say "stopped $label (PID $pid)" ;; *) printf '%s %s\n' "$pid" "$label" >> "$keep" ;; esac
  done < "$OUT/pids"
  mv "$keep" "$OUT/pids"
  for port in "$P2_ARM_MONGO_PORT" "$P2_ARM_PG_PORT"; do for _ in $(seq 1 30); do (exec 3<>/dev/tcp/127.0.0.1/$port) 2>/dev/null || break; sleep 1; done; done
}
verdict() { node -e "const r=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.stdout.write(r.verdict+' exit='+r.exitCode)" "$(winpath "$1")"; }

# run-lane.sh's run_once, with its environment, from the PIN tree: report-path [extra run.ts args].
run_ts() {
  local report="$1"; shift
  rm -f "$report"
  (cd "$ARM_PIN/apps/api" && P2_MONGO_URL="$P2_MONGO_URL" P2_PG_URL="$DATABASE_URL_POSTGRES" P2_ARMS_FROZEN_NOW="$FROZEN_NOW" \
    P2_MONGO_BASE="http://127.0.0.1:$P2_ARM_MONGO_PORT" P2_PG_BASE="http://127.0.0.1:$P2_ARM_PG_PORT" \
    npx ts-node -r tsconfig-paths/register --transpile-only scripts/p2/write-comparator/run.ts \
      "--route=$P2_ROUTE" "--report=$(winpath "$report")" "$@") > "${report%.json}.log" 2>&1
}

# The six money columns, as PostgreSQL columns and as MongoDB fields, in the line's order.
PG_COLS="service_charge_override monthly_rent daily_rent weekly_rent bi_annual_rent annual_rent"
pg_pairs() { # alias -> "||'|'||round(a.x*100)||'|'||a.x" for each column
  local a="$1" c out=""
  for c in $PG_COLS; do out="$out||'|'||coalesce(round($a.$c::numeric*100)::text,'null')||'|'||coalesce($a.$c::text,'null')"; done
  printf '%s' "$out"
}
unit_money_checksum() { # run-dir file ; writes <file>; returns 0 when the two arms agree on both tables
  local dir="$1" file="$2" pgu pgr mg mgu mgr pgs mgs
  pgu="$(pg "SELECT 'Unit '||encode(sha256(convert_to(coalesce(string_agg(l, E'\\n' ORDER BY convert_to(b,'UTF8'), convert_to(n,'UTF8'), convert_to(l,'UTF8')),''),'UTF8')),'hex')||' '||count(*) FROM (SELECT b.name AS b, u.unit_number AS n, c.name||'|'||b.name||'|'||u.unit_number||'|'||coalesce(t.name,'null')||'|'||u.is_deleted::text$(pg_pairs u) AS l FROM unit u JOIN company c ON c.id = u.company_id JOIN building b ON b.id = u.building_id LEFT JOIN unit_type t ON t.id = u.unit_type_id) x")"
  pgr="$(pg "SELECT 'RentalProfile '||encode(sha256(convert_to(coalesce(string_agg(l, E'\\n' ORDER BY convert_to(b,'UTF8'), convert_to(n,'UTF8'), convert_to(l,'UTF8')),''),'UTF8')),'hex')||' '||count(*) FROM (SELECT b.name AS b, u.unit_number AS n, c.name||'|'||b.name||'|'||u.unit_number$(pg_pairs r) AS l FROM pm_rental_profiles r JOIN unit u ON u.id = r.unit_id JOIN company c ON c.id = r.company_id JOIN building b ON b.id = u.building_id) x")"
  mg="$(mongosh --quiet "$P2_MONGO_URL" --eval '
    const cmp = (a, b) => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
    const s = (v) => (v == null ? "null" : String(v));
    const r = (v) => (v == null ? "null" : String(Math.round(v * 100)));
    const F = ["serviceChargeOverride", "monthlyRent", "dailyRent", "weeklyRent", "biAnnualRent", "annualRent"];
    const pairs = (d) => F.map((f) => r(d[f]) + "|" + s(d[f])).join("|");
    const by = (m) => { const o = {}; db.getCollection(m).find().forEach((d) => { o[d._id.toHexString()] = d; }); return o; };
    const C = by("Company"), Bd = by("Building"), T = by("UnitType"), Un = by("Unit");
    const hash = (label, rows) => { rows.sort((a, b) => cmp(a.b, b.b) || cmp(a.n, b.n) || cmp(a.l, b.l)); return label + " " + require("crypto").createHash("sha256").update(rows.map((x) => x.l).join("\n"), "utf8").digest("hex") + " " + rows.length; };
    const units = Object.values(Un).filter((u) => u.buildingId && Bd[u.buildingId.toHexString()]).map((u) => { const b = Bd[u.buildingId.toHexString()].name; const t = u.unitTypeId ? T[u.unitTypeId.toHexString()] : null;
      return { b, n: u.unitNumber, l: [C[u.companyId.toHexString()].name, b, u.unitNumber, t ? t.name : "null", String(u.isDeleted === true)].join("|") + "|" + pairs(u) }; });
    const rps = db.getCollection("pm_rental_profiles").find().toArray().map((p) => { const u = Un[p.unitId.toHexString()]; const b = Bd[u.buildingId.toHexString()].name;
      return { b, n: u.unitNumber, l: [C[p.companyId.toHexString()].name, b, u.unitNumber].join("|") + "|" + pairs(p) }; });
    print(hash("Unit", units) + " / " + hash("RentalProfile", rps));' | tr -d '\r')"
  mgu="${mg%% / *}"; mgr="${mg#* / }"
  pgs="$pgu / $pgr"; mgs="$mgu / $mgr"
  local same=false; [ -n "$pgu" ] && [ -n "$pgr" ] && [ "$pgs" = "$mgs" ] && same=true
  printf '{"tables":"Unit and RentalProfile (every row, every company)","unitLine":"<company>|<building>|<unitNumber>|<unit type name>|<isDeleted>, then for serviceChargeOverride, monthlyRent, dailyRent, weeklyRent, biAnnualRent, annualRent: |round(x*100)|<x as the database prints it>","rentalProfileLine":"<company>|<building>|<unitNumber>, then the same six pairs","order":"bytewise by building, unit number, line","postgres":"%s","mongo":"%s","equal":%s}\n' "$pgs" "$mgs" "$same" > "$dir/$file"
  say "money checksum $dir/$file: postgres [$pgs] / mongo [$mgs] -> equal $same"
  [ "$same" = true ]
}
unit_checksum_seen_red() { # run-dir ; 0 when each plant landed, the checksum went red, and came back equal
  local dir="$1" rc=0 t before landed after rec="" sep=""
  for t in pm_rental_profiles unit; do
    local where
    if [ "$t" = unit ]; then where="id = (SELECT u.id FROM unit u JOIN building b ON b.id = u.building_id JOIN company c ON c.id = b.company_id WHERE c.name = 'Hamar Homes' AND b.name = 'Hodan Towers' AND u.unit_number = '401')"
    else where="unit_id = (SELECT u.id FROM unit u JOIN building b ON b.id = u.building_id JOIN company c ON c.id = b.company_id WHERE c.name = 'Hamar Homes' AND b.name = 'Hodan Towers' AND u.unit_number = '401')"; fi
    before="$(pg "SELECT coalesce(annual_rent::text,'null') FROM $t WHERE $where")"
    pg "UPDATE $t SET annual_rent = coalesce(annual_rent, 0) + 0.01 WHERE $where" > /dev/null
    landed="$(pg "SELECT coalesce(annual_rent::text,'null') FROM $t WHERE $where")"
    local ok
    ok="$(node -e "const [b,l]=process.argv.slice(1);const x=b==='null'?0:Number(b);process.stdout.write(String(b!==''&&l!==''&&Math.round((Number(l)-x)*100)===1))" "$before" "$landed")"
    [ "$ok" = true ] || { say "the planted cent did not land on $t ($before -> $landed)"; rc=1; }
    if unit_money_checksum "$dir" "money-checksum-planted-$t.json"; then say "THE PLANTED CENT ON $t LEFT THE CHECKSUM EQUAL"; rc=1; fi
    if [ "$before" = null ]; then pg "UPDATE $t SET annual_rent = NULL WHERE $where" > /dev/null; else pg "UPDATE $t SET annual_rent = $before WHERE $where" > /dev/null; fi
    after="$(pg "SELECT coalesce(annual_rent::text,'null') FROM $t WHERE $where")"
    [ "$after" = "$before" ] || rc=1
    unit_money_checksum "$dir" "money-checksum-reverted-$t.json" || rc=1
    rec="$rec$sep{\"table\":\"$t\",\"row\":\"Hamar Homes / Hodan Towers / Unit 401, annual rent (no response of POST .../units returns it)\",\"before\":\"$before\",\"planted\":\"$landed\",\"afterRevert\":\"$after\",\"plantedChecksumFile\":\"money-checksum-planted-$t.json\",\"revertedChecksumFile\":\"money-checksum-reverted-$t.json\"}"; sep=","
  done
  printf '{"plantedOn":"postgres","plants":[%s],"exit":%s}\n' "$rec" "$rc" > "$dir/checksum-seen-red.json"
  say "checksum seen red ($dir): exit $rc"
  return "$rc"
}

ut_money_checksum() { # run-dir file ; writes <file>; returns 0 when the two arms agree
  local dir="$1" file="$2" pgs mg
  pgs="$(pg "SELECT encode(sha256(convert_to(coalesce(string_agg(l, E'\\n' ORDER BY convert_to(l,'UTF8')),''),'UTF8')),'hex')||' '||count(*) FROM (SELECT c.name||'|'||u.name||'|'||coalesce(round(u.service_charge_rate::numeric*100)::text,'null')||'|'||coalesce(u.service_charge_rate::text,'null')||'|'||u.is_active::text||'|'||u.is_deleted::text AS l FROM unit_type u JOIN company c ON c.id = u.company_id) x")"
  mg="$(mongosh --quiet "$P2_MONGO_URL" --eval '
    const cmp = (a, b) => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
    const C = {}; db.Company.find({}, { name: 1 }).forEach((c) => { C[c._id.toHexString()] = c.name; });
    const r = (v) => (v == null ? "null" : String(Math.round(v * 100)));
    const rows = db.UnitType.find().toArray().map((u) => [C[u.companyId.toHexString()], u.name, r(u.serviceChargeRate), u.serviceChargeRate == null ? "null" : String(u.serviceChargeRate), String(u.isActive), String(u.isDeleted)].join("|"));
    rows.sort(cmp);
    print(require("crypto").createHash("sha256").update(rows.join("\n"), "utf8").digest("hex") + " " + rows.length);' | tr -d '\r')"
  local same=false; [ -n "$pgs" ] && [ "$pgs" = "$mg" ] && same=true
  printf '{"table":"UnitType (every row, every company)","line":"<company name>|<name>|round(serviceChargeRate*100)|<serviceChargeRate as the database prints it>|<isActive>|<isDeleted>, bytewise","postgres":"%s","mongo":"%s","equal":%s}\n' "$pgs" "$mg" "$same" > "$dir/$file"
  say "money checksum $dir/$file: postgres $pgs / mongo $mg -> equal $same"
  [ "$same" = true ]
}
ut_checksum_seen_red() { # run-dir ; 0 when the plant landed, the checksum went red, and came back equal
  local dir="$1" before landed after rc=0
  before="$(pg "SELECT u.service_charge_rate::text FROM unit_type u JOIN company c ON c.id = u.company_id WHERE c.name = 'Hamar Homes' AND u.name = 'Shop'")"
  pg "UPDATE unit_type u SET service_charge_rate = service_charge_rate + 0.01 FROM company c WHERE c.id = u.company_id AND c.name = 'Hamar Homes' AND u.name = 'Shop'" > /dev/null
  landed="$(pg "SELECT u.service_charge_rate::text FROM unit_type u JOIN company c ON c.id = u.company_id WHERE c.name = 'Hamar Homes' AND u.name = 'Shop'")"
  [ "$before" = "15" ] && [ "$landed" = "15.01" ] || { say "the planted cent did not land ($before -> $landed)"; rc=1; }
  if ut_money_checksum "$dir" money-checksum-planted.json; then say "THE PLANTED CENT LEFT THE CHECKSUM EQUAL"; rc=1; fi
  pg "UPDATE unit_type u SET service_charge_rate = 15 FROM company c WHERE c.id = u.company_id AND c.name = 'Hamar Homes' AND u.name = 'Shop'" > /dev/null
  after="$(pg "SELECT u.service_charge_rate::text FROM unit_type u JOIN company c ON c.id = u.company_id WHERE c.name = 'Hamar Homes' AND u.name = 'Shop'")"
  [ "$after" = "15" ] || rc=1
  ut_money_checksum "$dir" money-checksum-reverted.json || rc=1
  printf '{"plantedOn":"postgres","row":"UnitType Hamar Homes / Shop (no response of POST /admin/unit-types returns it)","rateBefore":"%s","ratePlanted":"%s","rateAfterRevert":"%s","plantedChecksumFile":"money-checksum-planted.json","revertedChecksumFile":"money-checksum-reverted.json","exit":%s}\n' "$before" "$landed" "$after" "$rc" > "$dir/checksum-seen-red.json"
  say "checksum seen red ($dir): exit $rc"
  return "$rc"
}

# The checksum a route uses: CK=ut (UnitType, P3-02's) or CK=unit (Unit and RentalProfile, P3-05's). Each is seen red once.
money_checksum() { if [ "$CK" = ut ]; then ut_money_checksum "$@"; else unit_money_checksum "$@"; fi; }
RED_UT=1; RED_UNIT=1; RED_UT_DONE=1; RED_UNIT_DONE=1
seen_red_once() { # run-dir
  if [ "$CK" = ut ] && [ "$RED_UT_DONE" = 1 ]; then ut_checksum_seen_red "$1"; RED_UT=$?; RED_UT_DONE=0; fi
  if [ "$CK" = unit ] && [ "$RED_UNIT_DONE" = 1 ]; then unit_checksum_seen_red "$1"; RED_UNIT=$?; RED_UNIT_DONE=0; fi
  return 0
}

: > "$OUT/pids"
ALL=0
VERDICTS="$OUT/verdicts.json"
b() { [ "$1" -eq 0 ] && echo true || echo false; }

one_run() { # dir lane-dir kind(preserved|ruled) n ; sets RUN_RC, CK_RC
  local dir="$1" lanedir="$2" kind="$3" n="$4" report
  mkdir -p "$dir"
  [ "$dir" = "$lanedir" ] || { cp "$lanedir/03-collections.txt" "$dir/03-collections.txt"; lane "$dir" "$D" load; }
  arms_up "$dir"
  report="$dir/report-run$n.json"
  if [ "$kind" = preserved ]; then run_ts "$report"; else run_ts "$report" "--scenarios=scripts/p2/write-comparator/$RULED_FILE"; fi
  RUN_RC=$?
  [ -f "$report" ] || { say "run.ts wrote no report ($report, exit $RUN_RC)"; arms_down; bash "$LANE" "$R0" "$D" stop dropdbs; exit 2; }
  say "$P2_ROUTE $kind run $n: $(verdict "$report") (exit $RUN_RC)"
  money_checksum "$dir" money-checksum.json; CK_RC=$?; [ "$kind" = preserved ] || CK_RC=0
  if [ "$kind" = preserved ] && [ "$n" = 1 ]; then seen_red_once "$dir"; fi
  arms_down
}

one_route() { # slug route ruled-file pin-dir checksum(ut|unit)
  local slug="$1" route="$2"
  if [ -n "${ONLY:-}" ]; then case " $ONLY " in *" $slug "*) ;; *) return 0 ;; esac; fi
  RULED_FILE="$3"; CK="$5"
  ARM_PIN="$4"; LANE="$ARM_PIN/apps/api/scripts/p2/write-comparator/run-lane.sh"; D="$DBP-$slug"
  R0="$OUT/$slug/preserved/run1"; mkdir -p "$R0"
  export P2_ROUTE="$route"
  lane() { bash "$LANE" "$@"; local rc=$?; [ "$rc" -eq 0 ] || { say "run-lane.sh $2 ($route) exit $rc"; arms_down; bash "$LANE" "$R0" "$D" stop dropdbs; exit "$rc"; }; }
  lane "$R0" "$D" mongod replset source pgdb ddl load
  local P1 P2 Q1 Q2 C1 C2 RC1
  one_run "$R0" "$R0" preserved 1; P1=$RUN_RC; C1=$CK_RC
  if [ "${RUNS:-2}" = 1 ]; then
    # A MEASUREMENT, not a verdict: run 1 of each file only (RUNS=1). It never counts as the run of record.
    [ "$RULED_FILE" = - ] || one_run "$OUT/$slug/ruled/run1" "$R0" ruled 1
    bash "$LANE" "$R0" "$D" stop dropdbs
    printf '{"slug":"%s","route":"%s","measurementOnly":true,"preserved":{"run1":"%s","moneyChecksumEqual":%s}}\n' "$slug" "$route" "$(verdict "$R0/report-run1.json")" "$(b "$C1")" >> "$VERDICTS"
    ALL=1
    return 0
  fi
  one_run "$OUT/$slug/preserved/run2" "$R0" preserved 2; P2=$RUN_RC; C2=$CK_RC
  if [ "$RULED_FILE" != - ]; then
    one_run "$OUT/$slug/ruled/run1" "$R0" ruled 1; Q1=$RUN_RC
    one_run "$OUT/$slug/ruled/run2" "$R0" ruled 2; Q2=$RUN_RC
  fi
  bash "$LANE" "$R0" "$D" stop dropdbs
  cmp "$OUT/$slug/preserved/run1/report-run1.json" "$OUT/$slug/preserved/run2/report-run2.json" > "$OUT/$slug/preserved/cmp-run1-run2.txt" 2>&1; local PC=$?
  printf 'cmp preserved/run1/report-run1.json preserved/run2/report-run2.json -> exit %s\n' "$PC" >> "$OUT/$slug/preserved/cmp-run1-run2.txt"
  [ "$P1" -eq 0 ] && [ "$P2" -eq 0 ] && [ "$PC" -eq 0 ] && [ "$C1" -eq 0 ] && [ "$C2" -eq 0 ] || ALL=1
  if [ "$RULED_FILE" = - ]; then
    printf '{"slug":"%s","route":"%s","preserved":{"run1":"%s","run2":"%s","cmpExit":%s,"moneyChecksumEqual":{"run1":%s,"run2":%s}},"ruled":null}\n' \
      "$slug" "$route" "$(verdict "$OUT/$slug/preserved/run1/report-run1.json")" "$(verdict "$OUT/$slug/preserved/run2/report-run2.json")" "$PC" "$(b "$C1")" "$(b "$C2")" >> "$VERDICTS"
    return 0
  fi
  cmp "$OUT/$slug/ruled/run1/report-run1.json" "$OUT/$slug/ruled/run2/report-run2.json" > "$OUT/$slug/ruled/cmp-run1-run2.txt" 2>&1; local RCC=$?
  printf 'cmp ruled/run1/report-run1.json ruled/run2/report-run2.json -> exit %s\n' "$RCC" >> "$OUT/$slug/ruled/cmp-run1-run2.txt"
  RC1="$(node -e "const a=require(process.argv[1]),b=require(process.argv[2]);process.stdout.write(String(a.postgres===b.postgres&&a.mongo===b.mongo))" "$(winpath "$OUT/$slug/ruled/run1/money-checksum.json")" "$(winpath "$OUT/$slug/ruled/run2/money-checksum.json")")"
  printf '{"slug":"%s","route":"%s","preserved":{"run1":"%s","run2":"%s","cmpExit":%s,"moneyChecksumEqual":{"run1":%s,"run2":%s}},"ruled":{"file":"%s","run1":"%s","run2":"%s","cmpExit":%s,"checksumsSameInBothRuns":%s}}\n' \
    "$slug" "$route" "$(verdict "$OUT/$slug/preserved/run1/report-run1.json")" "$(verdict "$OUT/$slug/preserved/run2/report-run2.json")" "$PC" "$(b "$C1")" "$(b "$C2")" \
    "$RULED_FILE" "$(verdict "$OUT/$slug/ruled/run1/report-run1.json")" "$(verdict "$OUT/$slug/ruled/run2/report-run2.json")" "$RCC" "$RC1" >> "$VERDICTS"
  [ "$Q1" -eq 1 ] && [ "$Q2" -eq 1 ] && [ "$RCC" -eq 0 ] && [ "$RC1" = true ] || ALL=1
}

# POST /buildings: every run from a new mongod (its own dbpath) and a re-created PostgreSQL database.
fresh_run() { # dir dbpath kind n ; sets RUN_RC, CK_RC
  local dir="$1" db="$2" kind="$3" n="$4" report
  mkdir -p "$dir"
  bash "$LANE" "$dir" "$db" mongod replset source pgdb ddl load || { say "run-lane.sh setup ($P2_ROUTE $kind run $n) failed"; bash "$LANE" "$dir" "$db" stop dropdbs; exit 2; }
  arms_up "$dir"
  report="$dir/report-run$n.json"
  if [ "$kind" = preserved ]; then run_ts "$report"; else run_ts "$report" "--scenarios=scripts/p2/write-comparator/$RULED_FILE"; fi
  RUN_RC=$?
  [ -f "$report" ] || { say "run.ts wrote no report ($report, exit $RUN_RC)"; arms_down; bash "$LANE" "$dir" "$db" stop dropdbs; exit 2; }
  say "$P2_ROUTE $kind run $n: $(verdict "$report") (exit $RUN_RC)"
  money_checksum "$dir" money-checksum.json; CK_RC=$?; [ "$kind" = preserved ] || CK_RC=0
  arms_down
  bash "$LANE" "$dir" "$db" stop dropdbs
}
one_route_fresh() { # slug route ruled-file
  local slug="$1" route="$2" P1 P2 Q1 Q2 C1 C2 RC1 PC RCC
  if [ -n "${ONLY:-}" ]; then case " $ONLY " in *" $slug "*) ;; *) return 0 ;; esac; fi
  RULED_FILE="$3"; CK=unit; ARM_PIN="$PINB"; LANE="$PINB/apps/api/scripts/p2/write-comparator/run-lane.sh"
  export P2_ROUTE="$route"
  fresh_run "$OUT/$slug/preserved/run1" "$DBP-$slug-p1" preserved 1; P1=$RUN_RC; C1=$CK_RC
  fresh_run "$OUT/$slug/preserved/run2" "$DBP-$slug-p2" preserved 2; P2=$RUN_RC; C2=$CK_RC
  fresh_run "$OUT/$slug/ruled/run1" "$DBP-$slug-r1" ruled 1; Q1=$RUN_RC
  fresh_run "$OUT/$slug/ruled/run2" "$DBP-$slug-r2" ruled 2; Q2=$RUN_RC
  ARM_PIN="$PIN"
  cmp "$OUT/$slug/preserved/run1/report-run1.json" "$OUT/$slug/preserved/run2/report-run2.json" > "$OUT/$slug/preserved/cmp-run1-run2.txt" 2>&1; PC=$?
  printf 'cmp preserved/run1/report-run1.json preserved/run2/report-run2.json -> exit %s\n' "$PC" >> "$OUT/$slug/preserved/cmp-run1-run2.txt"
  cmp "$OUT/$slug/ruled/run1/report-run1.json" "$OUT/$slug/ruled/run2/report-run2.json" > "$OUT/$slug/ruled/cmp-run1-run2.txt" 2>&1; RCC=$?
  printf 'cmp ruled/run1/report-run1.json ruled/run2/report-run2.json -> exit %s\n' "$RCC" >> "$OUT/$slug/ruled/cmp-run1-run2.txt"
  RC1="$(node -e "const a=require(process.argv[1]),b=require(process.argv[2]);process.stdout.write(String(a.postgres===b.postgres&&a.mongo===b.mongo))" "$(winpath "$OUT/$slug/ruled/run1/money-checksum.json")" "$(winpath "$OUT/$slug/ruled/run2/money-checksum.json")")"
  printf '{"slug":"%s","route":"%s","pin":"buildings-pin","preserved":{"run1":"%s","run2":"%s","cmpExit":%s,"moneyChecksumEqual":{"run1":%s,"run2":%s}},"ruled":{"file":"%s","run1":"%s","run2":"%s","cmpExit":%s,"checksumsSameInBothRuns":%s}}\n' \
    "$slug" "$route" "$(verdict "$OUT/$slug/preserved/run1/report-run1.json")" "$(verdict "$OUT/$slug/preserved/run2/report-run2.json")" "$PC" "$(b "$C1")" "$(b "$C2")" \
    "$RULED_FILE" "$(verdict "$OUT/$slug/ruled/run1/report-run1.json")" "$(verdict "$OUT/$slug/ruled/run2/report-run2.json")" "$RCC" "$RC1" >> "$VERDICTS"
  [ "$P1" -eq 0 ] && [ "$P2" -eq 0 ] && [ "$PC" -eq 0 ] && [ "$C1" -eq 0 ] && [ "$C2" -eq 0 ] || ALL=1
  [ "$Q1" -eq 1 ] && [ "$Q2" -eq 1 ] && [ "$RCC" -eq 0 ] && [ "$RC1" = true ] || ALL=1
}

if [ "${JUDGE_ONLY:-0}" != 1 ]; then
  [ -n "${ONLY:-}" ] || : > "$VERDICTS"
  one_route admin-unit-types-post "POST /api/v1/admin/unit-types" scenarios-admin-unit-types-ruled.json "$PINUT" ut
  one_route admin-unit-types-bulk "POST /api/v1/admin/unit-types/bulk" scenarios-admin-unit-types-bulk-ruled.json "$PINUT" ut
  one_route admin-unit-types-put "PUT /api/v1/admin/unit-types/:unitTypeId" scenarios-admin-unit-types-put-ruled.json "$PINUT" ut
  one_route admin-buildings-post "POST /api/v1/admin/buildings/:buildingId/units" scenarios-admin-buildings-units-ruled.json "$PIN" unit
  one_route admin-buildings-bulk "POST /api/v1/admin/buildings/:buildingId/units/bulk" scenarios-admin-buildings-units-bulk-ruled.json "$PIN" unit
  one_route admin-buildings-put "PUT /api/v1/admin/buildings/:buildingId/units/:unitId" scenarios-admin-buildings-units-put-ruled.json "$PIN" unit
  one_route_fresh admin-buildings-registration "POST /api/v1/admin/buildings" scenarios-admin-buildings-post-ruled.json
  if [ -z "${ONLY:-}" ] || case " $ONLY " in *" admin-unit-types-post "*) true ;; *) false ;; esac; then printf '{"checksumSeenRed":"UnitType","red":%s}\n' "$(b "$RED_UT")" >> "$VERDICTS"; [ "$RED_UT" -eq 0 ] || ALL=1; fi
  if [ -z "${ONLY:-}" ] || case " $ONLY " in *" admin-buildings-post "*) true ;; *) false ;; esac; then printf '{"checksumSeenRed":"Unit and RentalProfile","red":%s}\n' "$(b "$RED_UNIT")" >> "$VERDICTS"; [ "$RED_UNIT" -eq 0 ] || ALL=1; fi
  cat "$VERDICTS"
fi

# ---- the judge, then its four refusals planted through the same runner ----
if [ "${SKIP_JUDGE:-0}" != 1 ]; then
  JR="$OUT/judge-runs"; rm -rf "$JR"; mkdir -p "$JR"
  for d in "$OUT"/*/; do
    [ -d "$d/preserved" ] && [ -d "$d/ruled" ] || continue
    slug="$(basename "$d")"; [ "$slug" = judge-runs ] && continue
    mkdir -p "$JR/$slug"; cp -r "$d/preserved" "$d/ruled" "$JR/$slug/"
  done
  # The committed runs of record of the routes this run does not repeat (#170, #171, #155, then #146). A route already
  # in judge-runs (this run's, or an earlier record's) is NOT copied again - attributed by the reports' own route field.
  for d in "$HERE"/../P3-05-cleared-rent/pin-vs-head/final/*/ "$HERE"/../P3-04-unit-audit-tx/pin-vs-head/final/*/ "$HERE"/../P3-03-unit-rulings/pin-vs-head/final/*/ "$HERE"/../P3-02-unit-type-rulings/pin-vs-head/final/*/; do
    [ -d "$d/preserved" ] && [ -d "$d/ruled" ] || continue
    slug="$(basename "$d")"; [ "$slug" = judge-runs ] && continue
    ROUTES_HERE="$(node -e "const fs=require('fs'),p=require('path');const d=process.argv[1];const out=[];for(const s of fs.readdirSync(d)){const f=p.join(d,s,'preserved','run1','report-run1.json');if(fs.existsSync(f))out.push(JSON.parse(fs.readFileSync(f,'utf8')).route)}process.stdout.write(out.join('\\n'))" "$(winpath "$JR")")"
    route="$(node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).route)" "$(winpath "$d/preserved/run1/report-run1.json")")"
    if printf '%s\n' "$ROUTES_HERE" | grep -qxF "$route"; then say "judge-runs: $d ($route) is already there, not copied"; continue; fi
    [ -e "$JR/$slug" ] && { say "two route directories named $slug"; exit 2; }
    mkdir -p "$JR/$slug"; cp -r "$d/preserved" "$d/ruled" "$JR/$slug/"
  done
  ls "$JR" > "$OUT/judge-runs.txt"
  JUDGE() { (cd "$HEAD/apps/api" && npx ts-node --transpile-only scripts/p2/write-comparator/ruled-writes.ts "--runs=$(winpath "$JR")" "--report=$(winpath "$1")" "${@:2}") 2> "${1%.json}.log"; }
  JUDGE "$OUT/ruled-writes.json"; J=$?
  say "ruled-writes judge: $(verdict "$OUT/ruled-writes.json") (exit $J)"
  [ "$J" -eq 0 ] || ALL=1
  DIFF="$HEAD/scripts/owner-ruled-differences.json"
  mkdir -p "$OUT/judge-plants"
  node - "$(winpath "$DIFF")" "$(winpath "$OUT/judge-plants")" <<'EOF'
const fs = require("fs"), path = require("path");
const [src, dir] = process.argv.slice(2);
const base = JSON.parse(fs.readFileSync(src, "utf8"));
const w = base.writes.filter((x) => /#168 /.test(x.ruling));
const others = base.writes.filter((x) => !/#168 /.test(x.ruling));
if (!w.length) { console.error("no #168 writes entry to plant on"); process.exit(2); }
const first = w[0];
const put = (name, writes, target) => {
  fs.writeFileSync(path.join(dir, `differences-${name}.json`), JSON.stringify({ ...base, writes: [...others, ...writes] }, null, 2) + "\n");
  fs.writeFileSync(path.join(dir, `target-${name}.json`), JSON.stringify(target) + "\n");
};
const preservedRoute = "POST /api/v1/admin/buildings/:buildingId/units";
put("unexplained", w.slice(1), { list: "unexplained", route: first.route, scenario: first.scenario });
put("stale", [...w, { ...first, scenario: "create-number-and-floor-only", route: preservedRoute }], { list: "stale", route: preservedRoute, scenario: "create-number-and-floor-only" });
put("changed", [{ ...first, headSha: "0".repeat(64) }, ...w.slice(1)], { list: "changed", route: first.route, scenario: first.scenario });
put("no-ruling", [{ ...first, ruling: "" }, ...w.slice(1)], { list: "noRuling", route: first.route, scenario: first.scenario });
EOF
  PLANTS_OK=0; printf '[' > "$OUT/judge-plants.json"; SEP=""
  for p in unexplained stale changed no-ruling; do
    JUDGE "$OUT/judge-plants/report-$p.json" "--differences=$(winpath "$OUT/judge-plants/differences-$p.json")"; rc=$?
    named="$(node -e "
      const r=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')), t=JSON.parse(require('fs').readFileSync(process.argv[2],'utf8'));
      const hit=r.runs&&r.runs.every((run)=>(run.judgement[t.list]||[]).some((x)=>x.route===t.route&&x.scenario===t.scenario));
      process.stdout.write(String(Boolean(hit)));" "$(winpath "$OUT/judge-plants/report-$p.json")" "$(winpath "$OUT/judge-plants/target-$p.json")")"
    red=false; [ "$rc" -eq 1 ] && [ "$named" = true ] && red=true
    [ "$red" = true ] || PLANTS_OK=1
    printf '%s{"plant":"%s","exit":%s,"namedInBothRuns":%s,"red":%s}' "$SEP" "$p" "$rc" "$named" "$red" >> "$OUT/judge-plants.json"; SEP=","
    say "judge plant $p: exit $rc, named $named"
  done
  printf ']\n' >> "$OUT/judge-plants.json"
  [ "$PLANTS_OK" -eq 0 ] || ALL=1
  cat "$OUT/judge-plants.json"
fi
exit "$ALL"
