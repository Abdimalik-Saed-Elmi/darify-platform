#!/usr/bin/env bash
# P3 M25 (issue #204, plan phase-3/02-remaining-money.md slice M25) - THE WRITE COMPARATOR AS IT WAS RUN, pin against
# head, for the fourteen writes of /global/plans and /global/promo-codes. Not a tool: the exact sequence, kept so the
# committed reports beside it can be recomputed. The shape of ../P3-02-unit-type-rulings/as-run.sh, with a checksum per
# money table.
#
#   bash as-run.sh <pin-worktree> <head-worktree> <outdir> <dbpath-prefix>
#
# <pin> and <head> may be the SAME tree: that is the dry run at the pin (Express on MongoDB against Express on
# PostgreSQL), which is where an engine difference shows before any port code exists. RUNS=1 makes it a measurement.
#
# The comparator is frozen: the PIN tree's run-lane.sh does every step but `serve` and `compare`; arm A (MongoDB) is
# <pin>/apps/api, arm B (PostgreSQL) <head>/apps/api, each started with run-lane.sh's own command line; run.ts is the
# PIN's, with run-lane.sh's own command line, plus --scenarios=<the route's -ruled.json> for a ruled file.
#
# PER ROUTE, one mongod and one PostgreSQL database; the fixture RE-LOADED and the arms RESTARTED before each run:
#   preserved/run1, preserved/run2   the binding's file: each PASS, the reports byte-identical (cmp), and every
#                                    money table's checksum equal on the two arms after each.
#   ruled/run1, ruled/run2           (routes with a -ruled.json only) run.ts answers FAIL/1 (the arms differ on
#                                    purpose); the two reports byte-identical; each arm's checksum written. THE JUDGE
#                                    compares each with its pinned value, never with the other arm's.
#
# THE MONEY CHECKSUM (plan 01 section 2 items 2-3; plan 02 section 2 proof b): after each run, per arm, ONE sha256 PER
# TABLE over EVERY row - money-checksum-m25.ts beside this file, over #202's one map
# (apps/api/scripts/p2/write-comparator/money-checksum.ts: MONEY_CHECKSUM_TABLES, moneyChecksumSql computed INSIDE
# PostgreSQL, moneyChecksumLine over the MongoDB documents). Lines keyed by names, never ids:
#   SubscriptionPlan, SubscriptionPlanVersion, PromoCode, PromoCodeUsage   the map's money columns
#   SubscriptionPlanFeature, CompanyMembership, PromoCodeCompanies          the state that decides money, the same way
# money-checksum.json holds each table's "<sha> <rows>" per arm and, as `postgres` and `mongo`, one sha256 over the
# lines "<table> <checksum>" (what ruled-writes.ts reads).
# SEEN RED, ONCE PER TABLE, in the promo-codes POST route's preserved run 1 (its promo rows exist by then): a plant on
# the PostgreSQL arm in a column no response of that route returns - a cent on a plan's price, a cent on a version's
# price, a feature value's text, a cent on a promo code's discount, a day on the membership's end, a Company added to a
# code's list - read back to have landed, the checksum red for THAT table, then reverted and equal again.
# checksum-seen-red.json. PromoCodeUsage is not planted: it has no row on either arm and no route of this slice writes
# one (the payment path, M26, does); its checksum is held equal at "<empty sha> 0".
#
# THE JUDGE: <head>'s ruled-writes.ts over all the reports and <head>'s scripts/owner-ruled-differences.json, then its
# four refusals planted (judge-plants.json), as P3-02. SKIP_JUDGE=1 skips it (the dry run at the pin).
#
# Every PID started is recorded and stopped by PID; each database is dropped. THE VERDICT IS THE EXIT CODE.
# ONLY="slug ..." runs just those routes.
set -u
export MSYS_NO_PATHCONV=1
PIN="$(cd "${1:?pin}" && pwd)"; HEAD="$(cd "${2:?head}" && pwd)"
OUT="${3:?outdir}"; DBP="${4:?dbpath-prefix}"
mkdir -p "$OUT" && OUT="$(cd "$OUT" && pwd)"
export P2_MONGO_PORT="${P2_MONGO_PORT:-27826}" P2_PG_DB="${P2_PG_DB:-p202_m25}"
export P2_ARM_MONGO_PORT="${P2_ARM_MONGO_PORT:-4961}" P2_ARM_PG_PORT="${P2_ARM_PG_PORT:-4962}"
gitin() { local d="$1"; shift; (cd "$d" && git "$@"); }
say() { printf '%s\n' "$*" >&2; }
winpath() { cygpath -w "$1"; }

for w in "$PIN" "$HEAD"; do [ -z "$(gitin "$w" status --porcelain -- apps/api package.json pnpm-lock.yaml scripts)" ] || { say "$w is dirty"; exit 2; }; done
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

run_ts() {
  local report="$1"; shift
  rm -f "$report"
  (cd "$PIN/apps/api" && P2_MONGO_URL="$P2_MONGO_URL" P2_PG_URL="$DATABASE_URL_POSTGRES" P2_ARMS_FROZEN_NOW="$FROZEN_NOW" \
    P2_MONGO_BASE="http://127.0.0.1:$P2_ARM_MONGO_PORT" P2_PG_BASE="http://127.0.0.1:$P2_ARM_PG_PORT" \
    npx ts-node -r tsconfig-paths/register --transpile-only scripts/p2/write-comparator/run.ts \
      "--route=$P2_ROUTE" "--report=$(winpath "$report")" "$@") > "${report%.json}.log" 2>&1
}

# ---- the money checksum: one sha256 per table per arm, from #202's map (money-checksum-m25.ts beside this file) -------
TABLES="CompanyMembership PromoCode PromoCodeCompanies PromoCodeUsage SubscriptionPlan SubscriptionPlanFeature SubscriptionPlanVersion"
money_checksum() { # run-dir file ; writes <file>; 0 when every table agrees
  local dir="$1" file="$2" rc
  (cd "$PIN/apps/api" && npx ts-node --transpile-only -P tsconfig.json "$(winpath "$PIN/docs/docs/findings/P3-M25-platform-catalogue/money-checksum-m25.ts")" \
    "--pg=$DATABASE_URL_POSTGRES" "--mongo=$P2_MONGO_URL" "--out=$(winpath "$dir/$file")") > "$dir/${file%.json}.log" 2>&1
  rc=$?
  [ -f "$dir/$file" ] || { say "money checksum wrote no file ($dir/$file, exit $rc)"; return 2; }
  say "money checksum $dir/$file: exit $rc"
  return "$rc"
}
table_equal() { node -e "const r=require(process.argv[1]);process.stdout.write(String(r.tables[process.argv[2]].equal))" "$(winpath "$1")" "$2"; }
checksum_seen_red() { # run-dir ; 0 when, for every table, the plant landed, that table went red, and came back equal
  local dir="$1" rc=0 out="" t read plant revert before landed after red back
  mkdir -p "$dir/seen-red"
  while IFS='~' read -r t read plant revert; do
    [ -n "$t" ] || continue
    before="$(pg "$read")"; pg "$plant" > /dev/null; landed="$(pg "$read")"
    money_checksum "$dir/seen-red" "planted-$t.json" > /dev/null 2>&1
    red="$( [ "$(table_equal "$dir/seen-red/planted-$t.json" "$t")" = false ] && echo true || echo false )"
    pg "$revert" > /dev/null; after="$(pg "$read")"
    money_checksum "$dir/seen-red" "reverted-$t.json" > /dev/null 2>&1
    back="$(table_equal "$dir/seen-red/reverted-$t.json" "$t")"
    local ok=false; [ -n "$before" ] && [ "$landed" != "$before" ] && [ "$after" = "$before" ] && [ "$red" = true ] && [ "$back" = true ] && ok=true
    [ "$ok" = true ] || rc=1
    out="$out{\"table\":\"$t\",\"before\":\"$before\",\"planted\":\"$landed\",\"afterRevert\":\"$after\",\"redWhenPlanted\":$red,\"equalAfterRevert\":$back,\"ok\":$ok},"
    say "seen red $t: $before -> $landed, red $red, back $back"
  done <<'EOF'
SubscriptionPlan~SELECT monthly_price::text FROM subscription_plan WHERE name = 'Unlimited'~UPDATE subscription_plan SET monthly_price = monthly_price + 0.01 WHERE name = 'Unlimited'~UPDATE subscription_plan SET monthly_price = 1000 WHERE name = 'Unlimited'
SubscriptionPlanVersion~SELECT v.monthly_price::text FROM subscription_plan_version v JOIN subscription_plan p ON p.id = v.plan_id WHERE p.name = 'Unlimited' AND v.version = 1~UPDATE subscription_plan_version v SET monthly_price = v.monthly_price + 0.01 FROM subscription_plan p WHERE p.id = v.plan_id AND p.name = 'Unlimited' AND v.version = 1~UPDATE subscription_plan_version v SET monthly_price = 1000 FROM subscription_plan p WHERE p.id = v.plan_id AND p.name = 'Unlimited' AND v.version = 1
SubscriptionPlanFeature~SELECT f.value FROM subscription_plan_feature f JOIN subscription_plan p ON p.id = f.plan_id WHERE p.name = 'Starter' AND f.feature_key = 'support'~UPDATE subscription_plan_feature f SET value = f.value || ' (planted)' FROM subscription_plan p WHERE p.id = f.plan_id AND p.name = 'Starter' AND f.feature_key = 'support'~UPDATE subscription_plan_feature f SET value = 'Business hours' FROM subscription_plan p WHERE p.id = f.plan_id AND p.name = 'Starter' AND f.feature_key = 'support'
PromoCode~SELECT discount_value::text FROM promo_code WHERE code = 'M25-FIXED'~UPDATE promo_code SET discount_value = discount_value + 0.01 WHERE code = 'M25-FIXED'~UPDATE promo_code SET discount_value = 25 WHERE code = 'M25-FIXED'
CompanyMembership~SELECT end_date::text FROM company_membership~UPDATE company_membership SET end_date = end_date + interval '1 day'~UPDATE company_membership SET end_date = end_date - interval '1 day'
PromoCodeCompanies~SELECT count(*)::text FROM promo_code_company pc JOIN promo_code c ON c.id = pc.promo_code_id WHERE c.code = 'M25-FIXED'~INSERT INTO promo_code_company (promo_code_id, company_id) SELECT c.id, (SELECT id FROM company ORDER BY name LIMIT 1) FROM promo_code c WHERE c.code = 'M25-FIXED'~DELETE FROM promo_code_company pc USING promo_code c WHERE c.id = pc.promo_code_id AND c.code = 'M25-FIXED'
EOF
  printf '{"plantedOn":"postgres","route":"%s","tables":[%s],"exit":%s}\n' "$P2_ROUTE" "${out%,}" "$rc" > "$dir/checksum-seen-red.json"
  say "checksum seen red ($dir): exit $rc"
  return "$rc"
}

: > "$OUT/pids"
ALL=0
VERDICTS="$OUT/verdicts.json"
b() { [ "$1" -eq 0 ] && echo true || echo false; }
RED_SLUG="promo-post"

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
  money_checksum "$dir" money-checksum.json; CK_RC=$?
  [ "$kind" = preserved ] || CK_RC=0
  if [ "$kind" = preserved ] && [ "$n" = 1 ] && [ "$SLUG" = "$RED_SLUG" ]; then checksum_seen_red "$dir"; RED=$?; fi
  arms_down
}

one_route() { # slug route [ruled-file]
  SLUG="$1"; local route="$2"
  if [ -n "${ONLY:-}" ]; then case " $ONLY " in *" $SLUG "*) ;; *) return 0 ;; esac; fi
  RULED_FILE="${3:-}"
  LANE="$PIN/apps/api/scripts/p2/write-comparator/run-lane.sh"; D="$DBP-$SLUG"
  R0="$OUT/$SLUG/preserved/run1"; mkdir -p "$R0"
  export P2_ROUTE="$route"
  lane() { bash "$LANE" "$@"; local rc=$?; [ "$rc" -eq 0 ] || { say "run-lane.sh $2 ($route) exit $rc"; arms_down; bash "$LANE" "$R0" "$D" stop dropdbs; exit "$rc"; }; }
  lane "$R0" "$D" mongod replset source pgdb ddl load
  local P1 P2 Q1=1 Q2=1 C1 C2 PC RCC=0 RC1=true
  one_run "$R0" "$R0" preserved 1; P1=$RUN_RC; C1=$CK_RC
  if [ "${RUNS:-2}" = 1 ]; then
    [ -z "$RULED_FILE" ] || { one_run "$OUT/$SLUG/ruled/run1" "$R0" ruled 1; Q1=$RUN_RC; }
    bash "$LANE" "$R0" "$D" stop dropdbs
    printf '{"slug":"%s","route":"%s","measurementOnly":true,"preserved":{"run1":"%s","moneyChecksumEqual":%s},"ruled":%s}\n' "$SLUG" "$route" "$(verdict "$R0/report-run1.json")" "$(b "$C1")" \
      "$([ -n "$RULED_FILE" ] && printf '{"run1":"%s"}' "$(verdict "$OUT/$SLUG/ruled/run1/report-run1.json")" || echo null)" >> "$VERDICTS"
    ALL=1
    return 0
  fi
  one_run "$OUT/$SLUG/preserved/run2" "$R0" preserved 2; P2=$RUN_RC; C2=$CK_RC
  if [ -n "$RULED_FILE" ]; then
    one_run "$OUT/$SLUG/ruled/run1" "$R0" ruled 1; Q1=$RUN_RC
    one_run "$OUT/$SLUG/ruled/run2" "$R0" ruled 2; Q2=$RUN_RC
  fi
  bash "$LANE" "$R0" "$D" stop dropdbs
  cmp "$OUT/$SLUG/preserved/run1/report-run1.json" "$OUT/$SLUG/preserved/run2/report-run2.json" > "$OUT/$SLUG/preserved/cmp-run1-run2.txt" 2>&1; PC=$?
  printf 'cmp preserved/run1/report-run1.json preserved/run2/report-run2.json -> exit %s\n' "$PC" >> "$OUT/$SLUG/preserved/cmp-run1-run2.txt"
  local RULED_JSON=null
  if [ -n "$RULED_FILE" ]; then
    cmp "$OUT/$SLUG/ruled/run1/report-run1.json" "$OUT/$SLUG/ruled/run2/report-run2.json" > "$OUT/$SLUG/ruled/cmp-run1-run2.txt" 2>&1; RCC=$?
    printf 'cmp ruled/run1/report-run1.json ruled/run2/report-run2.json -> exit %s\n' "$RCC" >> "$OUT/$SLUG/ruled/cmp-run1-run2.txt"
    RC1="$(node -e "const a=require(process.argv[1]),b=require(process.argv[2]);process.stdout.write(String(a.postgres===b.postgres&&a.mongo===b.mongo))" "$(winpath "$OUT/$SLUG/ruled/run1/money-checksum.json")" "$(winpath "$OUT/$SLUG/ruled/run2/money-checksum.json")")"
    RULED_JSON="$(printf '{"file":"%s","run1":"%s","run2":"%s","cmpExit":%s,"checksumsSameInBothRuns":%s}' "$RULED_FILE" "$(verdict "$OUT/$SLUG/ruled/run1/report-run1.json")" "$(verdict "$OUT/$SLUG/ruled/run2/report-run2.json")" "$RCC" "$RC1")"
    [ "$Q1" -eq 1 ] && [ "$Q2" -eq 1 ] && [ "$RCC" -eq 0 ] && [ "$RC1" = true ] || ALL=1
  fi
  printf '{"slug":"%s","route":"%s","preserved":{"run1":"%s","run2":"%s","cmpExit":%s,"moneyChecksumEqual":{"run1":%s,"run2":%s}},"ruled":%s}\n' \
    "$SLUG" "$route" "$(verdict "$OUT/$SLUG/preserved/run1/report-run1.json")" "$(verdict "$OUT/$SLUG/preserved/run2/report-run2.json")" "$PC" "$(b "$C1")" "$(b "$C2")" "$RULED_JSON" >> "$VERDICTS"
  [ "$P1" -eq 0 ] && [ "$P2" -eq 0 ] && [ "$PC" -eq 0 ] && [ "$C1" -eq 0 ] && [ "$C2" -eq 0 ] || ALL=1
}

G=/api/v1/global
if [ "${JUDGE_ONLY:-0}" != 1 ]; then
  : > "$VERDICTS"
  RED=1
  one_route promo-post "POST $G/promo-codes" scenarios-global-promo-codes-post-ruled.json
  one_route promo-put "PUT $G/promo-codes/:id" scenarios-global-promo-codes-put-ruled.json
  one_route promo-delete "DELETE $G/promo-codes/:id"
  one_route promo-apply "POST $G/promo-codes/:id/apply"
  one_route plans-post "POST $G/plans" scenarios-global-plans-post-ruled.json
  one_route plans-put "PUT $G/plans/:id" scenarios-global-plans-put-ruled.json
  one_route plans-pricing "PUT $G/plans/:id/pricing"
  one_route plans-retire "POST $G/plans/:id/retire"
  one_route plans-unretire "POST $G/plans/:id/unretire"
  one_route plans-features-put "PUT $G/plans/:id/features" scenarios-global-plans-features-put-ruled.json
  one_route features-post "POST $G/plans/features"
  one_route features-key-put "PUT $G/plans/features/:key"
  one_route features-key-delete "DELETE $G/plans/features/:key"
  one_route membership-version "PUT $G/plans/memberships/:membershipId/version"
  if [ -z "${ONLY:-}" ] || case " $ONLY " in *" $RED_SLUG "*) true ;; *) false ;; esac; then printf '{"checksumSeenRed":%s}\n' "$(b "$RED")" >> "$VERDICTS"; [ "$RED" -eq 0 ] || ALL=1; fi
  cat "$VERDICTS"
fi

# ---- the judge, then its four refusals planted through the same runner (as ../P3-06-168-followups/as-run.sh) ----
# judge-runs/ holds this run's route directories, then each route directory of the committed run of record this slice
# succeeds - ../P3-06-168-followups/pin-vs-head/final/judge-runs (itself #168's run with #170, #171, #155 and #146's) -
# that this run does not repeat, attributed by the reports' own route field.
if [ "${SKIP_JUDGE:-0}" != 1 ]; then
  HERE="$HEAD/docs/docs/findings/P3-M25-platform-catalogue"
  JR="$OUT/judge-runs"; rm -rf "$JR"; mkdir -p "$JR"
  for d in "$OUT"/*/; do
    [ -d "$d/preserved" ] && [ -d "$d/ruled" ] || continue
    slug="$(basename "$d")"; [ "$slug" = judge-runs ] && continue
    mkdir -p "$JR/$slug"; cp -r "$d/preserved" "$d/ruled" "$JR/$slug/"
  done
  for d in "$HERE"/../P3-06-168-followups/pin-vs-head/final/judge-runs/*/; do
    [ -d "$d/preserved" ] && [ -d "$d/ruled" ] || continue
    slug="$(basename "$d")"
    ROUTES_HERE="$(node -e "const fs=require('fs'),p=require('path');const d=process.argv[1];const out=[];for(const s of fs.readdirSync(d)){const f=p.join(d,s,'preserved','run1','report-run1.json');if(fs.existsSync(f))out.push(JSON.parse(fs.readFileSync(f,'utf8')).route)}process.stdout.write(out.join('\\n'))" "$(winpath "$JR")")"
    route="$(node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).route)" "$(winpath "$d/preserved/run1/report-run1.json")")"
    if printf '%s\n' "$ROUTES_HERE" | grep -qxF "$route"; then say "judge-runs: $d ($route) is already there, not copied"; continue; fi
    [ -e "$JR/$slug" ] && { say "two route directories named $slug"; exit 2; }
    mkdir -p "$JR/$slug"; cp -r "$d/preserved" "$d/ruled" "$JR/$slug/"
  done
  ls "$JR" > "$OUT/judge-runs.txt"
  JUDGE() { (cd "$HEAD/apps/api" && npx ts-node --transpile-only scripts/p2/write-comparator/ruled-writes.ts "--runs=$(winpath "$JR")" "--report=$(winpath "$1")" "${@:2}") 2> "${1%.json}.log"; }
  if [ "${JUDGE_WRITE:-0}" = 1 ]; then JUDGE "$OUT/ruled-writes-measured.json" --write; say "ruled-writes --write: exit $? (3 = MEASURED)"; exit 0; fi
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
const mine = w.filter((x) => /\/api\/v1\/global\/(plans|promo-codes)/.test(x.route));
if (!mine.length) { console.error("no M25 writes entry to plant on"); process.exit(2); }
const first = mine[0];
const others = w.filter((x) => x !== first);
const put = (name, writes, target) => {
  fs.writeFileSync(path.join(dir, `differences-${name}.json`), JSON.stringify({ ...base, writes }, null, 2) + "\n");
  fs.writeFileSync(path.join(dir, `target-${name}.json`), JSON.stringify(target) + "\n");
};
const stale = { route: "POST /api/v1/global/promo-codes", scenario: "create-fixed" };
put("unexplained", others, { list: "unexplained", route: first.route, scenario: first.scenario });
put("stale", [...w, { ...first, ...stale }], { list: "stale", ...stale });
put("changed", w.map((x) => (x === first ? { ...x, headSha: "0".repeat(64) } : x)), { list: "changed", route: first.route, scenario: first.scenario });
put("no-ruling", w.map((x) => (x === first ? { ...x, ruling: "" } : x)), { list: "noRuling", route: first.route, scenario: first.scenario });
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
