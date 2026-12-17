#!/usr/bin/env bash
# P3 M05 (issue #207, plan phase-3/02-remaining-money.md slice M05) - THE WRITE COMPARATOR AS IT WAS RUN, pin against
# head, for the fifteen ownership, fee-settings, assignment and handover writes (POST /units/:unitId/ownerships, PUT and
# DELETE /ownerships/:ownershipId, PUT /units/:unitId/assignment, PUT /units/:unitId/fee-settings, POST
# /units/:unitId/owners/bootstrap, POST /owners/:ownerId/ownerships/bulk on the admin and the manager mount; POST
# /units/:unitId/handover on the admin mount). Not a tool: the exact sequence, kept so the committed reports beside it
# can be recomputed. The shape of ../P3-M01-cash-bank/as-run.sh, with two changes:
#   1. NO FIXTURE ADDITION: every row the scenarios name is in sukaan_b23_test as the lane copies it.
#   1b. ENABLED_MODULES=sales on both arms: layer 0 of the handover's Module switch (sales released on this deployment),
#      as P2-15's as-run; the scenarios that need the Company's sales Entitlement set it by a setup edit.
#   2. THE MONEY CHECKSUM is ownership-checksum.ts, built on the F3 helper (scripts/p2/write-comparator/money-checksum.ts)
#      over six tables: Ownership, UnitFeeSettings, ManagementMandate, UnitEvent, Unit, RentalProfile - keyed by names
#      (a Unit by its Building's name and number, an Owner by e-mail, a Person by name), Ownership, ManagementMandate
#      and UnitEvent key-only (no money column; their keys carry the fee terms frozen on a closed Mandate).
#   SEEN RED, once per table, after the admin PUT /fee-settings route's preserved run 1: a plant on the PostgreSQL
#   arm (the first row of the table by id), read back to have landed, the checksum red for THAT table, reverted to the
#   value read before, equal again. checksum-seen-red.json.
#
#   bash as-run.sh <pin-worktree> <head-worktree> <outdir> <dbpath-prefix>
#
# <pin> and <head> may be the SAME tree: that is the dry run at the pin (Express on MongoDB against Express on
# PostgreSQL). RUNS=1 makes it a measurement; SKIP_JUDGE=1 skips the ruled-writes judge. ONLY="slug ..." runs just those.
#
# The comparator is frozen at the pin: the PIN tree's run-lane.sh does every step but `serve` and `compare`; arm A
# (MongoDB) is <pin>/apps/api, arm B (PostgreSQL) <head>/apps/api, each started with run-lane.sh's own command line;
# run.ts is the PIN's, plus --scenarios=<the route's -ruled.json> for a ruled file.
#
# PER ROUTE, one mongod and one PostgreSQL database; the fixture RE-LOADED and the arms RESTARTED before each run:
#   preserved/run1, preserved/run2   the binding's file: each PASS, the reports byte-identical (cmp), and every
#                                    money table's checksum equal on the two arms after each.
#   ruled/run1, ruled/run2           (the admin fee-settings route) run.ts answers FAIL/1 (the arms differ on
#                                    purpose: ruling 6); the two reports byte-identical; each arm's checksum written.
#
# Databases: the PostgreSQL database is p202_m05 (run-lane.sh refuses a name not starting p202_), the mongod port 27824,
# the arms 4975 and 4976. Every PID started is recorded and stopped by PID; each database is dropped.
# THE VERDICT IS THE EXIT CODE.
set -u
export MSYS_NO_PATHCONV=1
PIN="$(cd "${1:?pin}" && pwd)"; HEAD="$(cd "${2:?head}" && pwd)"
OUT="${3:?outdir}"; DBP="${4:?dbpath-prefix}"
mkdir -p "$OUT" && OUT="$(cd "$OUT" && pwd)"
HERE="$(cd "$(dirname "$0")" && pwd)"
export P2_MONGO_PORT="${P2_MONGO_PORT:-27824}" P2_PG_DB="${P2_PG_DB:-p202_m05}"
export P2_ARM_MONGO_PORT="${P2_ARM_MONGO_PORT:-4975}" P2_ARM_PG_PORT="${P2_ARM_PG_PORT:-4976}"
gitin() { local d="$1"; shift; (cd "$d" && git "$@"); }
say() { printf '%s\n' "$*" >&2; }
winpath() { cygpath -w "$1"; }

for w in "$PIN" "$HEAD"; do [ -z "$(gitin "$w" status --porcelain -- apps/api package.json pnpm-lock.yaml scripts docs/docs/findings/P3-M05-ownership/*.ts docs/docs/findings/P3-M05-ownership/*.cjs docs/docs/findings/P3-M05-ownership/*.mjs)" ] || { say "$w is dirty"; exit 2; }; done
TREES="$OUT/trees.txt"; [ "${JUDGE_ONLY:-0}" = 1 ] && TREES="$OUT/judge-trees.txt"
{ echo "pin $(gitin "$PIN" rev-parse HEAD)"; echo "head $(gitin "$HEAD" rev-parse HEAD)"; } > "$TREES"

FROZEN_NOW="2026-12-01T12:00:00.000Z"
LANE_MONGO="mongodb://127.0.0.1:$P2_MONGO_PORT"
export JWT_SECRET_KEY="p2-02-write-comparator-harness-secret-not-a-real-one"
export DATABASE_URL_POSTGRES="postgresql://sukaan:sukaan@localhost:5432/$P2_PG_DB"
P2_MONGO_URL="$LANE_MONGO/p202_mongo?replicaSet=p202"
pg() { docker exec sukaan-pg psql -U sukaan -d "$P2_PG_DB" -v ON_ERROR_STOP=1 -tAc "$1" | tr -d '\r'; }
# THE IMPORT'S STRING REFERENCES, TRANSLATED ON THE POSTGRESQL ARM AFTER EVERY LOAD. The lane's load translates every id
# COLUMN (legacy_id kept), but not an id held as plain text: core_unit_events.source_ref and person_ids keep their MongoDB
# ObjectIds (measured before at M2: scripts/ab-comparator/lane-m2-core-admin.ts, "every migrated source_ref still holds
# its MongoDB ObjectId"). syncOwnershipHistory matches an Ownership's events by source_ref = the Ownership's id, so on
# the untranslated load every ownership write on PostgreSQL ALSO appends a CORRECTION and a fresh OWNERSHIP_BEGAN that
# MongoDB never writes (dry run at e1eee04d, own-delete-admin). That is the load's gap, not the route's: the OWNERSHIP
# events' source_ref and every event's person_ids are re-pointed here to the rows' PostgreSQL ids, as the import must
# (#207 reports it). Counts per load in <run>/pg-refs-translated.txt.
# One level deeper (dry run at 20ee38d3, own-put-admin deactivate-an-ownership): an OWNERSHIP event's summary.facts.state
# carries ownerUserId, the User's MongoDB id after the load, while the live row's owner_id is the PostgreSQL id. The
# planner (unit-history-rules.ts planSourceEvents) compares the folded state with the row's, so on the untranslated load
# a deactivate wrote a CORRECTION where MongoDB writes OWNERSHIP_ENDED. ownerUserId is re-pointed by the User's legacy_id.
translate_refs() { # dir
  { pg "UPDATE core_unit_events e SET source_ref = o.id FROM ownership o WHERE e.source_kind = 'OWNERSHIP' AND e.source_ref = o.legacy_id RETURNING e.id" | grep -v '^UPDATE [0-9]*$' | grep -c . | sed 's/^/ownership source_ref: /'
    pg "UPDATE core_unit_events e SET person_ids = (SELECT array_agg(coalesce(p.id, x) ORDER BY i) FROM unnest(e.person_ids) WITH ORDINALITY AS u(x, i) LEFT JOIN core_persons p ON p.legacy_id = u.x) WHERE EXISTS (SELECT 1 FROM unnest(e.person_ids) x JOIN core_persons p ON p.legacy_id = x) RETURNING e.id" | grep -v '^UPDATE [0-9]*$' | grep -c . | sed 's/^/person_ids: /'
    pg "UPDATE core_unit_events e SET summary = jsonb_set(e.summary, '{facts,state,ownerUserId}', to_jsonb(u.id)) FROM \"user\" u WHERE e.source_kind = 'OWNERSHIP' AND e.summary #>> '{facts,state,ownerUserId}' = u.legacy_id RETURNING e.id" | grep -v '^UPDATE [0-9]*$' | grep -c . | sed 's/^/summary ownerUserId: /'
  } > "$1/pg-refs-translated.txt" 2>&1
}
# THE LETTING GUARD, CLEARED ON BOTH ARMS BEFORE EVERY RE-LOAD. pm_unit_letting_guards is not in model-set.txt, so the
# lane's re-load (fixture-lane.ts) touches it on NEITHER arm: run 1's guards survive into run 2. Head run at 371e15a2:
# fee-put-admin run 2 FAIL - a MongoDB guard's _id IS its Unit's id, so run.ts, building its fixture names from the
# documents present, named that id `UnitLettingGuard:<id>` on MongoDB and `Unit:<id>` on PostgreSQL. Head run at
# 8e3807a4 (MongoDB cleared only): run 2 CANNOT ANSWER, "UnitLettingGuard has 0 documents and 4 rows". The fixture holds
# no guard, so both arms start each run with none. Counts per re-load in <run>/guards-cleared.txt.
clear_guards() { # dir
  { (cd "$PIN/apps/api" && node -e 'const { MongoClient } = require("mongodb"); (async () => { const c = await MongoClient.connect(process.argv[1]); const r = await c.db().collection("pm_unit_letting_guards").deleteMany({}); console.log("mongodb pm_unit_letting_guards removed: " + r.deletedCount); await c.close(); })().catch((e) => { console.error(e); process.exit(2); });' "$P2_MONGO_URL") \
      && ids="$(docker exec sukaan-pg psql -U sukaan -d "$P2_PG_DB" -v ON_ERROR_STOP=1 -tAc "DELETE FROM pm_unit_letting_guards RETURNING id")" && echo "postgresql pm_unit_letting_guards removed: $(printf '%s\n' "$ids" | grep -v '^DELETE [0-9]*$' | grep -c .)"
  } > "$1/guards-cleared.txt" 2>&1 || { say "could not clear pm_unit_letting_guards (see $1/guards-cleared.txt)"; exit 2; }
}

start_arm() { # label port api-dir
  local label="$1" port="$2" api="$3" pid
  if (exec 3<>/dev/tcp/127.0.0.1/$port) 2>/dev/null; then say "port $port is already held"; exit 2; fi
  if [ "$label" = mongo ]; then export SUKAAN_DB=mongo DATABASE_URL="$P2_MONGO_URL"; else export SUKAAN_DB=postgres; unset DATABASE_URL; fi
  ENABLED_MODULES=sales P2_ARM_PORT="$port" HARNESS_FROZEN_NOW="$FROZEN_NOW" NODE_ENV=test \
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

# ---- the money checksum: ownership-checksum.ts (the PIN's copy), one sha256 per table per arm ------------------------
TABLES="Ownership UnitFeeSettings ManagementMandate UnitEvent Unit RentalProfile"
money_checksum() { # run-dir file ; writes <file>; 0 when every table agrees
  local dir="$1" file="$2" rc
  (cd "$PIN/apps/api" && npx ts-node --transpile-only "$(winpath "$PIN/docs/docs/findings/P3-M05-ownership/ownership-checksum.ts")" \
    "--mongo=$P2_MONGO_URL" --db=p202_mongo "--pg-db=$P2_PG_DB" "--out=$(winpath "$dir/$file")" "--lines=$(winpath "$dir/${file%.json}-lines")") > /dev/null 2> "$dir/${file%.json}.err"
  rc=$?
  [ -f "$dir/$file" ] || { say "the checksum wrote nothing ($dir/$file, exit $rc)"; return 2; }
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
    pg "${revert//\{before\}/$before}" > /dev/null; after="$(pg "$read")"
    money_checksum "$dir/seen-red" "reverted-$t.json" > /dev/null 2>&1
    back="$(table_equal "$dir/seen-red/reverted-$t.json" "$t")"
    local ok=false; [ -n "$before" ] && [ "$landed" != "$before" ] && [ "$after" = "$before" ] && [ "$red" = true ] && [ "$back" = true ] && ok=true
    [ "$ok" = true ] || rc=1
    out="$out{\"table\":\"$t\",\"before\":\"$before\",\"planted\":\"$landed\",\"afterRevert\":\"$after\",\"redWhenPlanted\":$red,\"equalAfterRevert\":$back,\"ok\":$ok},"
    say "seen red $t: $before -> $landed, red $red, back $back"
  done <<'EOF'
Ownership~SELECT coalesce(owner_share::text,'NULL') FROM ownership WHERE id = (SELECT id FROM ownership ORDER BY id LIMIT 1)~UPDATE ownership SET owner_share = coalesce(owner_share, 10000) - 1 WHERE id = (SELECT id FROM ownership ORDER BY id LIMIT 1)~UPDATE ownership SET owner_share = {before} WHERE id = (SELECT id FROM ownership ORDER BY id LIMIT 1)
UnitFeeSettings~SELECT service_fee_value::text FROM unit_fee_settings WHERE id = (SELECT id FROM unit_fee_settings ORDER BY id LIMIT 1)~UPDATE unit_fee_settings SET service_fee_value = service_fee_value + 0.01 WHERE id = (SELECT id FROM unit_fee_settings ORDER BY id LIMIT 1)~UPDATE unit_fee_settings SET service_fee_value = {before} WHERE id = (SELECT id FROM unit_fee_settings ORDER BY id LIMIT 1)
ManagementMandate~SELECT fees_are_assumed::text FROM pm_management_mandates WHERE id = (SELECT id FROM pm_management_mandates ORDER BY id LIMIT 1)~UPDATE pm_management_mandates SET fees_are_assumed = NOT fees_are_assumed WHERE id = (SELECT id FROM pm_management_mandates ORDER BY id LIMIT 1)~UPDATE pm_management_mandates SET fees_are_assumed = {before} WHERE id = (SELECT id FROM pm_management_mandates ORDER BY id LIMIT 1)
UnitEvent~SELECT source_deleted::text FROM core_unit_events WHERE id = (SELECT id FROM core_unit_events ORDER BY id LIMIT 1)~UPDATE core_unit_events SET source_deleted = NOT source_deleted WHERE id = (SELECT id FROM core_unit_events ORDER BY id LIMIT 1)~UPDATE core_unit_events SET source_deleted = {before} WHERE id = (SELECT id FROM core_unit_events ORDER BY id LIMIT 1)
Unit~SELECT coalesce(monthly_rent::text,'NULL') FROM unit WHERE id = (SELECT id FROM unit ORDER BY id LIMIT 1)~UPDATE unit SET monthly_rent = coalesce(monthly_rent, 0) + 0.01 WHERE id = (SELECT id FROM unit ORDER BY id LIMIT 1)~UPDATE unit SET monthly_rent = {before} WHERE id = (SELECT id FROM unit ORDER BY id LIMIT 1)
RentalProfile~SELECT coalesce(monthly_rent::text,'NULL') FROM pm_rental_profiles WHERE id = (SELECT id FROM pm_rental_profiles ORDER BY id LIMIT 1)~UPDATE pm_rental_profiles SET monthly_rent = coalesce(monthly_rent, 0) + 0.01 WHERE id = (SELECT id FROM pm_rental_profiles ORDER BY id LIMIT 1)~UPDATE pm_rental_profiles SET monthly_rent = {before} WHERE id = (SELECT id FROM pm_rental_profiles ORDER BY id LIMIT 1)
EOF
  printf '{"plantedOn":"postgres","route":"%s","tables":[%s],"exit":%s}\n' "$P2_ROUTE" "${out%,}" "$rc" > "$dir/checksum-seen-red.json"
  say "checksum seen red ($dir): exit $rc"
  return "$rc"
}

: > "$OUT/pids"
ALL=0
VERDICTS="$OUT/verdicts.json"
b() { [ "$1" -eq 0 ] && echo true || echo false; }
RED_SLUG="fee-put-admin"

one_run() { # dir lane-dir kind(preserved|ruled) n ; sets RUN_RC, CK_RC
  local dir="$1" lanedir="$2" kind="$3" n="$4" report
  mkdir -p "$dir"
  [ "$dir" = "$lanedir" ] || { cp "$lanedir/03-collections.txt" "$dir/03-collections.txt"; clear_guards "$dir"; lane "$dir" "$D" load; translate_refs "$dir"; }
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
  lane "$R0" "$D" mongod replset source
  lane "$R0" "$D" pgdb ddl load
  translate_refs "$R0"
  local P1 P2 Q1=1 Q2=1 C1 C2 PC RCC=0 RC1=true
  one_run "$R0" "$R0" preserved 1; P1=$RUN_RC; C1=$CK_RC
  if [ "${RUNS:-2}" = 1 ]; then
    [ -z "$RULED_FILE" ] || { one_run "$OUT/$SLUG/ruled/run1" "$R0" ruled 1; Q1=$RUN_RC; }
    bash "$LANE" "$R0" "$D" stop dropdbs
    printf '{"slug":"%s","route":"%s","measurementOnly":true,"preserved":{"run1":"%s","moneyChecksumEqual":%s},"ruled":%s}\n' "$SLUG" "$route" "$(verdict "$R0/report-run1.json")" "$(b "$C1")" \
      "$([ -n "$RULED_FILE" ] && printf '{"run1":"%s"}' "$(verdict "$OUT/$SLUG/ruled/run1/report-run1.json")" || echo null)" >> "$VERDICTS"
    [ "$P1" -eq 0 ] && [ "$C1" -eq 0 ] || ALL=1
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

if [ "${JUDGE_ONLY:-0}" != 1 ]; then
  : > "$VERDICTS"
  RED=1
  for M in admin manager; do
    P="/api/v1/$M"
    RF=""; [ "$M" = admin ] && RF="scenarios-admin-units-fee-settings-put-ruled.json"
    one_route "own-post-$M" "POST $P/units/:unitId/ownerships"
    one_route "own-put-$M" "PUT $P/ownerships/:ownershipId"
    one_route "own-delete-$M" "DELETE $P/ownerships/:ownershipId"
    one_route "assign-put-$M" "PUT $P/units/:unitId/assignment"
    one_route "fee-put-$M" "PUT $P/units/:unitId/fee-settings" $RF
    one_route "bootstrap-$M" "POST $P/units/:unitId/owners/bootstrap"
    one_route "bulk-$M" "POST $P/owners/:ownerId/ownerships/bulk"
    [ "$M" = admin ] && one_route "handover-admin" "POST $P/units/:unitId/handover"
  done
  if [ -z "${ONLY:-}" ] || case " $ONLY " in *" $RED_SLUG "*) true ;; *) false ;; esac; then printf '{"checksumSeenRed":%s}\n' "$(b "$RED")" >> "$VERDICTS"; [ "$RED" -eq 0 ] || ALL=1; fi
  cat "$VERDICTS"
fi

# ---- the judge, then its four refusals planted through the same runner (as ../P3-M25-platform-catalogue/as-run.sh) ---
if [ "${SKIP_JUDGE:-0}" != 1 ]; then
  # judge-runs/: this run's ruled route directories, then the committed run of record the differences file names at
  # this branch's merge of main (M01's final-r11, which already holds M25's and P3-06..P3-02's), each route only once - attributed by the
  # reports' own route field (check-ruled-writes-of-record.mjs reads this directory; writesRunOfRecord is repointed
  # here in the same commit, as its header says the next slice must).
  JR="$OUT/judge-runs"; rm -rf "$JR"; mkdir -p "$JR"
  for d in "$OUT"/*/; do
    [ -d "$d/preserved" ] && [ -d "$d/ruled" ] || continue
    slug="$(basename "$d")"; [ "$slug" = judge-runs ] && continue
    mkdir -p "$JR/$slug"; cp -r "$d/preserved" "$d/ruled" "$JR/$slug/"
  done
  for d in "$HERE"/../P3-M01-cash-bank/pin-vs-head/final-r11/judge-runs/*/; do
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
const mine = w.filter((x) => /\/api\/v1\/admin\/units\/:unitId\/fee-settings/.test(x.route));
if (!mine.length) { console.error("no M05 writes entry to plant on"); process.exit(2); }
const first = mine[0];
const others = w.filter((x) => x !== first);
const put = (name, writes, target) => {
  fs.writeFileSync(path.join(dir, `differences-${name}.json`), JSON.stringify({ ...base, writes }, null, 2) + "\n");
  fs.writeFileSync(path.join(dir, `target-${name}.json`), JSON.stringify(target) + "\n");
};
const stale = { route: "PUT /api/v1/admin/units/:unitId/fee-settings", scenario: "set-fee-terms" };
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
