#!/usr/bin/env bash
# P3 M02 (issue #222, plan phase-3/02-remaining-money.md slice M02) - THE WRITE COMPARATOR AS IT WAS RUN, pin against
# head, for the six invoice writes that move (cancel, DELETE, send-reminder, each on the admin and the manager mount).
# Not a tool: the exact sequence, kept so the committed reports beside it can be recomputed. ../P3-M02-invoices/as-run.sh
# with this slice's routes, ports, database (p202_m02), checksum (invoices-checksum.ts, nine tables) and fixture
# preparation (prep-fixture.cjs adds no row: it writes float noise as its cent).
# THE CHECKSUM IS SEEN RED once per table, after the admin cancel route's preserved run 1: a plant on the PostgreSQL arm,
# read back to have landed, red for THAT table, reverted to the value read before, equal again. checksum-seen-red.json.
#
#   bash as-run.sh <pin-worktree> <head-worktree> <outdir> <dbpath-prefix>
#
# <pin> and <head> may be the SAME tree: the dry run at the pin (Express on MongoDB against Express on PostgreSQL).
# RUNS=1 makes it a measurement; ONLY="slug ..." runs just those. No route of this slice has a -ruled.json file: none of the
# three writes answers differently on PostgreSQL by a ruling. The ruled-writes judge is run over the run of record apart.
#
# PER ROUTE, one mongod and one PostgreSQL database; the fixture RE-LOADED and the arms RESTARTED before each run: both
# runs PASS, the two reports byte-identical (cmp), every table's checksum equal on the two arms after each.
# Every PID started is recorded and stopped by PID; each database is dropped. THE VERDICT IS THE EXIT CODE.
set -u
export MSYS_NO_PATHCONV=1
PIN="$(cd "${1:?pin}" && pwd)"; HEAD="$(cd "${2:?head}" && pwd)"
OUT="${3:?outdir}"; DBP="${4:?dbpath-prefix}"
mkdir -p "$OUT" && OUT="$(cd "$OUT" && pwd)"
HERE="$(cd "$(dirname "$0")" && pwd)"
export P2_MONGO_PORT="${P2_MONGO_PORT:-27821}" P2_PG_DB="${P2_PG_DB:-p202_m02}"
export P2_ARM_MONGO_PORT="${P2_ARM_MONGO_PORT:-4973}" P2_ARM_PG_PORT="${P2_ARM_PG_PORT:-4974}"
gitin() { local d="$1"; shift; (cd "$d" && git "$@"); }
say() { printf '%s\n' "$*" >&2; }
winpath() { cygpath -w "$1"; }

for w in "$PIN" "$HEAD"; do [ -z "$(gitin "$w" status --porcelain -- apps/api package.json pnpm-lock.yaml scripts docs/docs/findings/P3-M02-invoices/*.ts docs/docs/findings/P3-M02-invoices/*.cjs docs/docs/findings/P3-M02-invoices/*.mjs)" ] || { say "$w is dirty"; exit 2; }; done
TREES="$OUT/trees.txt"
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

# ---- the money checksum: invoices-checksum.ts (the PIN's copy), one sha256 per table per arm ------------------------
TABLES="Invoice UtilityCharge RentSchedule FinancialPayment InvoiceReminder DocumentNumberCounter LedgerAccount JournalEntry JournalLine"
money_checksum() { # run-dir file ; writes <file>; 0 when every table agrees
  local dir="$1" file="$2" rc
  (cd "$PIN/apps/api" && npx ts-node --transpile-only "$(winpath "$PIN/docs/docs/findings/P3-M02-invoices/invoices-checksum.ts")" \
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
Invoice~SELECT total_amount::text FROM invoice WHERE invoice_number = 'INV-26-000062'~UPDATE invoice SET total_amount = total_amount + 0.01 WHERE invoice_number = 'INV-26-000062'~UPDATE invoice SET total_amount = {before} WHERE invoice_number = 'INV-26-000062'
UtilityCharge~SELECT c.amount::text FROM utility_charge c WHERE c.id = (SELECT min(id) FROM utility_charge)~UPDATE utility_charge SET amount = amount + 0.01 WHERE id = (SELECT min(id) FROM utility_charge)~UPDATE utility_charge SET amount = {before} WHERE id = (SELECT min(id) FROM utility_charge)
RentSchedule~SELECT expected_amount::text FROM rent_schedule WHERE id = (SELECT min(id) FROM rent_schedule)~UPDATE rent_schedule SET expected_amount = expected_amount + 0.01 WHERE id = (SELECT min(id) FROM rent_schedule)~UPDATE rent_schedule SET expected_amount = {before} WHERE id = (SELECT min(id) FROM rent_schedule)
FinancialPayment~SELECT amount::text FROM financial_payment WHERE id = (SELECT min(id) FROM financial_payment)~UPDATE financial_payment SET amount = amount + 0.01 WHERE id = (SELECT min(id) FROM financial_payment)~UPDATE financial_payment SET amount = {before} WHERE id = (SELECT min(id) FROM financial_payment)
InvoiceReminder~SELECT count(*)::text FROM invoice_reminder~INSERT INTO invoice_reminder (id, channels, channel_results, company_id, invoice_id, tenant_id, sent_by_id) SELECT 'm02-seen-red', '{sms}', '[]'::jsonb, i.company_id, i.id, i.tenant_id, (SELECT min(id) FROM "user") FROM invoice i WHERE i.invoice_number = 'INV-26-000062'~DELETE FROM invoice_reminder WHERE id = 'm02-seen-red'
DocumentNumberCounter~SELECT last_number::text FROM document_number_counter WHERE id = (SELECT min(id) FROM document_number_counter)~UPDATE document_number_counter SET last_number = last_number + 1 WHERE id = (SELECT min(id) FROM document_number_counter)~UPDATE document_number_counter SET last_number = {before} WHERE id = (SELECT min(id) FROM document_number_counter)
LedgerAccount~SELECT is_active::text FROM ledger_account WHERE id = (SELECT min(id) FROM ledger_account)~UPDATE ledger_account SET is_active = NOT is_active WHERE id = (SELECT min(id) FROM ledger_account)~UPDATE ledger_account SET is_active = {before} WHERE id = (SELECT min(id) FROM ledger_account)
JournalEntry~SELECT total_amount::text FROM journal_entry WHERE id = (SELECT min(id) FROM journal_entry)~UPDATE journal_entry SET total_amount = total_amount + 0.01 WHERE id = (SELECT min(id) FROM journal_entry)~UPDATE journal_entry SET total_amount = {before} WHERE id = (SELECT min(id) FROM journal_entry)
JournalLine~SELECT debit::text FROM journal_line WHERE id = (SELECT min(id) FROM journal_line)~UPDATE journal_line SET debit = debit + 0.01 WHERE id = (SELECT min(id) FROM journal_line)~UPDATE journal_line SET debit = {before} WHERE id = (SELECT min(id) FROM journal_line)
EOF
  printf '{"plantedOn":"postgres","route":"%s","tables":[%s],"exit":%s}\n' "$P2_ROUTE" "${out%,}" "$rc" > "$dir/checksum-seen-red.json"
  say "checksum seen red ($dir): exit $rc"
  return "$rc"
}

: > "$OUT/pids"
ALL=0
VERDICTS="$OUT/verdicts.json"
b() { [ "$1" -eq 0 ] && echo true || echo false; }
RED_SLUG="cancel-admin"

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
  lane "$R0" "$D" mongod replset source
  # THE FIXTURE ADDITION, into the lane's source copy, before the first load (every re-load reads the same copy).
  (cd "$PIN/apps/api" && node "$(winpath "$HERE/prep-fixture.cjs")" "$LANE_MONGO/?replicaSet=p202" p202_src) > "$R0/03b-prep-fixture.json" 2> "$R0/03b-prep-fixture.err" \
    || { say "prep-fixture.cjs failed ($route)"; bash "$LANE" "$R0" "$D" stop dropdbs; exit 2; }
  lane "$R0" "$D" pgdb ddl load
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

: > "$VERDICTS"
RED=1
for M in admin manager; do
  I="/api/v1/$M/financial/invoices"
  one_route "remind-$M" "POST $I/:invoiceId/send-reminder"
  one_route "cancel-$M" "POST $I/:invoiceId/cancel"
  one_route "delete-$M" "DELETE $I/:invoiceId"
done
if [ -z "${ONLY:-}" ] || case " $ONLY " in *" $RED_SLUG "*) true ;; *) false ;; esac; then printf '{"checksumSeenRed":%s}\n' "$(b "$RED")" >> "$VERDICTS"; [ "$RED" -eq 0 ] || ALL=1; fi
cat "$VERDICTS"
exit "$ALL"
