#!/usr/bin/env bash
# P3-2 (issue #146, the owner's unit-type rulings of 7 Dec; RUN.md backlog rows 14-16) - THE WRITE COMPARATOR AS IT
# WAS RUN, pin against head, for every unit-type write on both mounts. Not a tool: the exact sequence, kept so the
# committed reports beside it can be recomputed. The shape of ../P2-07-unit-types/as-run.sh, with the checksum seen
# red of ../P3-01-overrides/as-run.sh, and the split plan 01 section 3 asks for: TWO SCENARIO FILES PER ROUTE.
#
#   bash as-run.sh <pin-worktree> <head-worktree> <outdir> <dbpath-prefix>
#
# The comparator is frozen (owner ruling 6 Dec): run-lane.sh, run.ts, judge.ts, serve-arm.ts are used as they are.
# This runs the PIN tree's OWN run-lane.sh for every step but `serve` and `compare`, and starts the two arms with
# run-lane.sh's own command line and environment - arm A (MongoDB) the Express routes at the pin, arm B (PostgreSQL)
# the NestJS routes at <head> - and runs the PIN's run.ts with run-lane.sh's own command line (run_once), plus
# --scenarios=<the route's -ruled.json> for the ruled file. <pin> is the commit in pin.txt: 52ed5fba's code, the F1
# sub-cent PUT recorded (60c524e7), and the scenario split with its bindings (d71f4b5a).
#
# PER ROUTE, one mongod and one PostgreSQL database, the fixture RE-LOADED and the arms RESTARTED before each of four
# runs, so each starts from the fixture as loaded:
#   preserved/run1, preserved/run2  the binding's own file. Each run PASS, the two reports byte-identical (cmp), and
#                                   the UnitType checksum equal on the two arms after each.
#   ruled/run1, ruled/run2          the route's -ruled.json. run.ts answers FAIL (the arms differ on purpose) and
#                                   exit 1; anything else stops the run. The two reports byte-identical (cmp), and
#                                   each arm's checksum is written; THE JUDGE (below) compares each with its pinned
#                                   value, never with the other arm's.
#
# THE MONEY CHECKSUM (plan 01 section 2, items 2 and 3): after each run, ONE sha256 per arm over EVERY row of
# UnitType, every company, computed INSIDE each database, lines
#   "<company name>|<name>|round(serviceChargeRate * 100)|<serviceChargeRate as the database prints it>|<isActive>|<isDeleted>"
# ordered bytewise. The rate is in it twice: as whole cents, written the same way on both sides (PostgreSQL through
# numeric, so a half rounds away from zero as Math.round does) as plan 01 asks; and as each database's own shortest
# round-trip text (P2-07's form), so a change finer than a cent cannot hide in the rounding.
# THE CHECKSUM IS SEEN RED ONCE before it is trusted, in the first route's preserved run 1: one cent is added on the
# PostgreSQL arm to the fixture's Shop (15 -> 15.01) - a row no response of POST /admin/unit-types returns - the plant
# is read back to have landed, the checksum must differ, then the cent is taken off and the checksum must be equal
# again. money-checksum-planted.json, money-checksum-reverted.json, checksum-seen-red.json.
#
# THE JUDGE (plan 01 section 3), after every route: <head>'s ruled-writes.ts over all the reports and <head>'s
# scripts/owner-ruled-differences.json, run 1 and run 2 each judged: ruled-writes.json, its exit code in the verdict.
# Then ITS FOUR REFUSALS, each planted in a copy of the differences file and run through the same runner on the same
# reports; each must exit 1 with the planted entry named under its refusal (judge-plants.json):
#   unexplained  one ruled entry removed;   stale     an entry added for a preserved scenario;
#   changed      one entry's headSha altered;   no-ruling  one entry's ruling emptied.
# JUDGE_ONLY=1 runs just the judge and its plants on an <outdir> whose runs are already there.
#
# Every PID started is recorded and stopped by PID; each database is dropped. THE VERDICT IS THE EXIT CODE: 0 = for
# every route preserved run 1 and run 2 PASS, cmp 0, checksums equal; ruled run 1 and run 2 FAIL/1 with reports, cmp
# 0; the checksum seen red; the judge PASS; and its four plants each red as named. ONLY="slug ..." runs just those
# routes (resume). RUNS=1 is a MEASUREMENT (run 1 of each file only) and always exits non-zero.
set -u
export MSYS_NO_PATHCONV=1
PIN="$(cd "${1:?pin}" && pwd)"; HEAD="$(cd "${2:?head}" && pwd)"
OUT="${3:?outdir}"; DBP="${4:?dbpath-prefix}"
mkdir -p "$OUT" && OUT="$(cd "$OUT" && pwd)"
HERE="$(cd "$(dirname "$0")" && pwd)"
export P2_MONGO_PORT="${P2_MONGO_PORT:-27814}" P2_PG_DB="${P2_PG_DB:-p202_w146}"
export P2_ARM_MONGO_PORT="${P2_ARM_MONGO_PORT:-4951}" P2_ARM_PG_PORT="${P2_ARM_PG_PORT:-4952}"
gitin() { local d="$1"; shift; (cd "$d" && git "$@"); }  # MSYS_NO_PATHCONV=1 would hand git.exe a /c/... path for -C
say() { printf '%s\n' "$*" >&2; }
winpath() { cygpath -w "$1"; }

PIN_SHA="$(tr -d '\r\n' < "$HERE/pin.txt")"
case "$(gitin "$PIN" rev-parse HEAD)" in "$PIN_SHA"*) ;; *) say "pin is not $PIN_SHA (pin.txt)"; exit 2 ;; esac
for w in "$PIN" "$HEAD"; do [ -z "$(gitin "$w" status --porcelain -- apps/api package.json pnpm-lock.yaml scripts)" ] || { say "$w is dirty"; exit 2; }; done
# The runs record their trees in trees.txt; a JUDGE_ONLY pass (after the measured entries are committed) records its own.
TREES="$OUT/trees.txt"; [ "${JUDGE_ONLY:-0}" = 1 ] && TREES="$OUT/judge-trees.txt"
{ echo "pin $(gitin "$PIN" rev-parse HEAD)"; echo "head $(gitin "$HEAD" rev-parse HEAD)"; } > "$TREES"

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
arms_up() { CUR="$1"; start_arm mongo "$P2_ARM_MONGO_PORT" "$PIN/apps/api"; start_arm postgres "$P2_ARM_PG_PORT" "$HEAD/apps/api"; await_arms; }
arms_down() {
  local keep="$OUT/.keep"; : > "$keep"
  while read -r pid label; do
    case "$label" in arm-*) powershell.exe -NoProfile -Command "Stop-Process -Id $pid -ErrorAction SilentlyContinue" > /dev/null 2>&1 < /dev/null; say "stopped $label (PID $pid)" ;; *) printf '%s %s\n' "$pid" "$label" >> "$keep" ;; esac
  done < "$OUT/pids"
  mv "$keep" "$OUT/pids"
  for port in "$P2_ARM_MONGO_PORT" "$P2_ARM_PG_PORT"; do for _ in $(seq 1 30); do (exec 3<>/dev/tcp/127.0.0.1/$port) 2>/dev/null || break; sleep 1; done; done
}
verdict() { node -e "const r=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.stdout.write(r.verdict+' exit='+r.exitCode)" "$(winpath "$1")"; }

# run-lane.sh's run_once, with its environment, from the PIN tree: report-path [extra run.ts args]. Echoes the exit code.
run_ts() {
  local report="$1"; shift
  rm -f "$report"
  (cd "$PIN/apps/api" && P2_MONGO_URL="$P2_MONGO_URL" P2_PG_URL="$DATABASE_URL_POSTGRES" P2_ARMS_FROZEN_NOW="$FROZEN_NOW" \
    P2_MONGO_BASE="http://127.0.0.1:$P2_ARM_MONGO_PORT" P2_PG_BASE="http://127.0.0.1:$P2_ARM_PG_PORT" \
    npx ts-node -r tsconfig-paths/register --transpile-only scripts/p2/write-comparator/run.ts \
      "--route=$P2_ROUTE" "--report=$(winpath "$report")" "$@") > "${report%.json}.log" 2>&1
}

money_checksum() { # run-dir file ; writes <file>; returns 0 when the two arms agree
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
checksum_seen_red() { # run-dir ; 0 when the plant landed, the checksum went red, and came back equal
  local dir="$1" before landed after rc=0
  before="$(pg "SELECT u.service_charge_rate::text FROM unit_type u JOIN company c ON c.id = u.company_id WHERE c.name = 'Hamar Homes' AND u.name = 'Shop'")"
  pg "UPDATE unit_type u SET service_charge_rate = service_charge_rate + 0.01 FROM company c WHERE c.id = u.company_id AND c.name = 'Hamar Homes' AND u.name = 'Shop'" > /dev/null
  landed="$(pg "SELECT u.service_charge_rate::text FROM unit_type u JOIN company c ON c.id = u.company_id WHERE c.name = 'Hamar Homes' AND u.name = 'Shop'")"
  [ "$before" = "15" ] && [ "$landed" = "15.01" ] || { say "the planted cent did not land ($before -> $landed)"; rc=1; }
  if money_checksum "$dir" money-checksum-planted.json; then say "THE PLANTED CENT LEFT THE CHECKSUM EQUAL"; rc=1; fi
  pg "UPDATE unit_type u SET service_charge_rate = 15 FROM company c WHERE c.id = u.company_id AND c.name = 'Hamar Homes' AND u.name = 'Shop'" > /dev/null
  after="$(pg "SELECT u.service_charge_rate::text FROM unit_type u JOIN company c ON c.id = u.company_id WHERE c.name = 'Hamar Homes' AND u.name = 'Shop'")"
  [ "$after" = "15" ] || rc=1
  money_checksum "$dir" money-checksum-reverted.json || rc=1
  printf '{"plantedOn":"postgres","row":"UnitType Hamar Homes / Shop (no response of POST /admin/unit-types returns it)","rateBefore":"%s","ratePlanted":"%s","rateAfterRevert":"%s","plantedChecksumFile":"money-checksum-planted.json","revertedChecksumFile":"money-checksum-reverted.json","exit":%s}\n' "$before" "$landed" "$after" "$rc" > "$dir/checksum-seen-red.json"
  say "checksum seen red ($dir): exit $rc"
  return "$rc"
}

: > "$OUT/pids"
ALL=0
VERDICTS="$OUT/verdicts.json"
b() { [ "$1" -eq 0 ] && echo true || echo false; }
RED_DONE=1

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
  if [ "$kind" = preserved ]; then money_checksum "$dir" money-checksum.json; CK_RC=$?; else money_checksum "$dir" money-checksum.json; CK_RC=0; fi
  if [ "$kind" = preserved ] && [ "$n" = 1 ] && [ "$RED_DONE" = 1 ]; then checksum_seen_red "$dir"; RED=$?; RED_DONE=0; fi
  arms_down
}

one_route() { # slug route ruled-file
  local slug="$1" route="$2"
  if [ -n "${ONLY:-}" ]; then case " $ONLY " in *" $slug "*) ;; *) return 0 ;; esac; fi
  RULED_FILE="$3"
  LANE="$PIN/apps/api/scripts/p2/write-comparator/run-lane.sh"; D="$DBP-$slug"
  R0="$OUT/$slug/preserved/run1"; mkdir -p "$R0"
  export P2_ROUTE="$route"
  lane() { bash "$LANE" "$@"; local rc=$?; [ "$rc" -eq 0 ] || { say "run-lane.sh $2 ($route) exit $rc"; arms_down; bash "$LANE" "$R0" "$D" stop dropdbs; exit "$rc"; }; }
  lane "$R0" "$D" mongod replset source pgdb ddl load
  local P1 P2 Q1 Q2 C1 C2 RC1 RC2
  one_run "$R0" "$R0" preserved 1; P1=$RUN_RC; C1=$CK_RC
  if [ "${RUNS:-2}" = 1 ]; then
    # A MEASUREMENT, not a verdict: run 1 of each file only (RUNS=1). It never counts as the run of record.
    one_run "$OUT/$slug/ruled/run1" "$R0" ruled 1; Q1=$RUN_RC
    bash "$LANE" "$R0" "$D" stop dropdbs
    printf '{"slug":"%s","route":"%s","measurementOnly":true,"preserved":{"run1":"%s","moneyChecksumEqual":%s},"ruled":{"run1":"%s"}}\n' "$slug" "$route" "$(verdict "$R0/report-run1.json")" "$(b "$C1")" "$(verdict "$OUT/$slug/ruled/run1/report-run1.json")" >> "$VERDICTS"
    ALL=1
    return 0
  fi
  one_run "$OUT/$slug/preserved/run2" "$R0" preserved 2; P2=$RUN_RC; C2=$CK_RC
  one_run "$OUT/$slug/ruled/run1" "$R0" ruled 1; Q1=$RUN_RC
  one_run "$OUT/$slug/ruled/run2" "$R0" ruled 2; Q2=$RUN_RC
  bash "$LANE" "$R0" "$D" stop dropdbs
  cmp "$OUT/$slug/preserved/run1/report-run1.json" "$OUT/$slug/preserved/run2/report-run2.json" > "$OUT/$slug/preserved/cmp-run1-run2.txt" 2>&1; local PC=$?
  printf 'cmp preserved/run1/report-run1.json preserved/run2/report-run2.json -> exit %s\n' "$PC" >> "$OUT/$slug/preserved/cmp-run1-run2.txt"
  cmp "$OUT/$slug/ruled/run1/report-run1.json" "$OUT/$slug/ruled/run2/report-run2.json" > "$OUT/$slug/ruled/cmp-run1-run2.txt" 2>&1; local RCC=$?
  printf 'cmp ruled/run1/report-run1.json ruled/run2/report-run2.json -> exit %s\n' "$RCC" >> "$OUT/$slug/ruled/cmp-run1-run2.txt"
  RC1="$(node -e "const a=require(process.argv[1]),b=require(process.argv[2]);process.stdout.write(String(a.postgres===b.postgres&&a.mongo===b.mongo))" "$(winpath "$OUT/$slug/ruled/run1/money-checksum.json")" "$(winpath "$OUT/$slug/ruled/run2/money-checksum.json")")"
  printf '{"slug":"%s","route":"%s","preserved":{"run1":"%s","run2":"%s","cmpExit":%s,"moneyChecksumEqual":{"run1":%s,"run2":%s}},"ruled":{"file":"%s","run1":"%s","run2":"%s","cmpExit":%s,"checksumsSameInBothRuns":%s}}\n' \
    "$slug" "$route" "$(verdict "$OUT/$slug/preserved/run1/report-run1.json")" "$(verdict "$OUT/$slug/preserved/run2/report-run2.json")" "$PC" "$(b "$C1")" "$(b "$C2")" \
    "$RULED_FILE" "$(verdict "$OUT/$slug/ruled/run1/report-run1.json")" "$(verdict "$OUT/$slug/ruled/run2/report-run2.json")" "$RCC" "$RC1" >> "$VERDICTS"
  [ "$P1" -eq 0 ] && [ "$P2" -eq 0 ] && [ "$PC" -eq 0 ] && [ "$C1" -eq 0 ] && [ "$C2" -eq 0 ] || ALL=1
  [ "$Q1" -eq 1 ] && [ "$Q2" -eq 1 ] && [ "$RCC" -eq 0 ] && [ "$RC1" = true ] || ALL=1
}

if [ "${JUDGE_ONLY:-0}" != 1 ]; then
  : > "$VERDICTS"
  RED=1
  one_route admin-post "POST /api/v1/admin/unit-types" scenarios-admin-unit-types-ruled.json
  one_route admin-bulk "POST /api/v1/admin/unit-types/bulk" scenarios-admin-unit-types-bulk-ruled.json
  one_route admin-put "PUT /api/v1/admin/unit-types/:unitTypeId" scenarios-admin-unit-types-put-ruled.json
  one_route admin-delete "DELETE /api/v1/admin/unit-types/:unitTypeId" scenarios-admin-unit-types-delete-ruled.json
  one_route manager-post "POST /api/v1/manager/unit-types" scenarios-manager-unit-types-ruled.json
  one_route manager-bulk "POST /api/v1/manager/unit-types/bulk" scenarios-manager-unit-types-bulk-ruled.json
  one_route manager-put "PUT /api/v1/manager/unit-types/:unitTypeId" scenarios-manager-unit-types-put-ruled.json
  one_route manager-delete "DELETE /api/v1/manager/unit-types/:unitTypeId" scenarios-manager-unit-types-delete-ruled.json
  if [ -z "${ONLY:-}" ] || case " $ONLY " in *" admin-post "*) true ;; *) false ;; esac; then printf '{"checksumSeenRed":%s}\n' "$(b "$RED")" >> "$VERDICTS"; [ "$RED" -eq 0 ] || ALL=1; fi
  cat "$VERDICTS"
fi

# ---- the judge, then its four refusals planted through the same runner ----
if [ "${SKIP_JUDGE:-0}" != 1 ]; then
  JUDGE() { (cd "$HEAD/apps/api" && npx ts-node --transpile-only scripts/p2/write-comparator/ruled-writes.ts "--runs=$(winpath "$OUT")" "--report=$(winpath "$1")" "${@:2}") 2> "${1%.json}.log"; }
  JUDGE "$OUT/ruled-writes.json"; J=$?
  say "ruled-writes judge: $(verdict "$OUT/ruled-writes.json") (exit $J)"
  [ "$J" -eq 0 ] || ALL=1
  DIFF="$HEAD/scripts/owner-ruled-differences.json"
  mkdir -p "$OUT/judge-plants"
  node - "$(winpath "$DIFF")" "$(winpath "$OUT/judge-plants")" <<'EOF'
const fs = require("fs"), path = require("path");
const [src, dir] = process.argv.slice(2);
const base = JSON.parse(fs.readFileSync(src, "utf8"));
const w = base.writes;
if (!w.length) { console.error("no writes entry to plant on"); process.exit(2); }
const first = w[0];
const put = (name, writes, target) => {
  fs.writeFileSync(path.join(dir, `differences-${name}.json`), JSON.stringify({ ...base, writes }, null, 2) + "\n");
  fs.writeFileSync(path.join(dir, `target-${name}.json`), JSON.stringify(target) + "\n");
};
put("unexplained", w.slice(1), { list: "unexplained", route: first.route, scenario: first.scenario });
put("stale", [...w, { ...first, scenario: "create-name-only", route: "POST /api/v1/admin/unit-types" }], { list: "stale", route: "POST /api/v1/admin/unit-types", scenario: "create-name-only" });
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
