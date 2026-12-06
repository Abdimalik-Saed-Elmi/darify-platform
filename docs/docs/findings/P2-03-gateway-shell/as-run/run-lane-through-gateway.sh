#!/usr/bin/env bash
# P2-03 - ONE A/B COMPARATOR LANE, FROM NOTHING, WITH BOTH HARNESS SIDES SERVING THROUGH THE NESTJS GATEWAY.
#
# The lane's own committed driver (apps/api/scripts/m2/retake-<lane>.sh) does every step - its own
# mongod, its own copy of the shared fixture (READ only), its own PostgreSQL database, its loads, its
# two harness sides, its comparator runs - on resources THIS script assigns (P2-03's own ports, dbpath
# and database, so no other lane's are touched). What is P2-03's: serve-aggregate.ts now serves through
# the gateway (its boot line says which handler the http.Server holds, read from the server).
#
# The driver's `stop` step is NEVER run: it stops whatever holds a port. Instead every long-running
# process the driver starts (its mongod, its two harness servers) is RECORDED BY PID, read from the
# operating system the moment it starts listening on a port that was asserted free before, and only
# those PIDs are stopped (taskkill /PID <pid> /T /F; MSYS_NO_PATHCONV=1 is set, so the switches are written with ONE slash) at the end. The PID records are written to the
# scratch directory given as $3, not committed.
#
#   bash run-lane-through-gateway.sh <lane> <outdir> <piddir> <build-steps> <compare-steps> [rounds]
#
# Verdict: this script's exit code. 0 = every comparator run's report says PASS with exit 0; 1 = a
# run said FAIL; 2 = something could not answer. Each run's verdict is read from its JSON report.
set -u
export MSYS_NO_PATHCONV=1
LANE="${1:?lane}"; OUT="${2:?outdir}"; PIDS="${3:?piddir}"; BUILD="${4:?build steps}"; COMPARE="${5:?compare steps}"; ROUNDS="${6:-1}"
ROOT="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
M2="$ROOT/apps/api/scripts/m2"
mkdir -p "$OUT" "$PIDS"; OUT="$(cd "$OUT" && pwd)"
say() { printf '%s\n' "$*" >&2; }

# ---- P2-03's own resources ---------------------------------------------------------------------
MONGO_PORT=27931; HM=4931; HP=4932
DBPATH="C:/dev/p203-lanes/$LANE-mongo"; PG_DB="p203_$(printf '%s' "$LANE" | tr '-' '_')_pg"; REPLSET=p203rs
case "$LANE" in
  core-admin) WRAPPER="$M2/retake-core-admin.sh"
    export P66_MONGO_PORT=$MONGO_PORT P66_REPLSET=$REPLSET P66_DBPATH=$DBPATH P66_PG_DB=$PG_DB P66_HARNESS_MONGO_PORT=$HM P66_HARNESS_PG_PORT=$HP ;;
  core-manager) WRAPPER="$M2/retake-core-manager.sh"
    export M2_CM_MONGO_PORT=$MONGO_PORT M2_CM_REPLSET=$REPLSET M2_CM_DBPATH=$DBPATH M2_CM_PG_DB=$PG_DB M2_CM_HARNESS_MONGO_PORT=$HM M2_CM_HARNESS_PG_PORT=$HP ;;
  auth-audit) WRAPPER="$M2/retake-auth-audit.sh"
    export M2_AUD_MONGO_PORT=$MONGO_PORT M2_AUD_REPLSET=$REPLSET M2_AUD_DBPATH=$DBPATH M2_AUD_PG_DB=$PG_DB M2_AUD_HARNESS_MONGO_PORT=$HM M2_AUD_HARNESS_PG_PORT=$HP ;;
  global-platform|owner-tenant-financials)
    # These two drivers hard-code their resources. An AS-RUN COPY is made beside them (so its HERE and
    # every relative path are the driver's own) with ONLY the resource lines substituted; the copy is
    # committed under as-run/ and the temporary one is deleted at the end.
    WRAPPER="$M2/p203-retake-$LANE.sh"
    sed -e "s|^MONGO_PORT=.*|MONGO_PORT=$MONGO_PORT|" -e "s|^REPLSET=.*|REPLSET=$REPLSET|" -e "s|^DBPATH=.*|DBPATH=\"$DBPATH\"|" \
        -e "s|^PG_DB=.*|PG_DB=$PG_DB|" -e "s|^HARNESS_MONGO_PORT=.*|HARNESS_MONGO_PORT=$HM|" -e "s|^HARNESS_PG_PORT=.*|HARNESS_PG_PORT=$HP|" \
        "$M2/retake-$LANE.sh" > "$WRAPPER"
    cp "$WRAPPER" "$(dirname "$0")/as-run-retake-$LANE.sh" ;;
  *) say "unknown lane $LANE"; exit 2 ;;
esac

pid_on() { powershell -NoProfile -Command "\$c = Get-NetTCPConnection -State Listen -LocalPort $1 -ErrorAction SilentlyContinue | Select-Object -First 1; if (\$c) { \$c.OwningProcess }" | tr -d '\r\n '; }
for p in $MONGO_PORT $HM $HP; do
  held="$(pid_on $p)"; [ -z "$held" ] || { say "port $p is already held by PID $held - not ours, refusing"; exit 2; }
done
[ -e "$DBPATH" ] && { say "$DBPATH exists; refusing"; exit 2; }
mkdir -p "$(dirname "$DBPATH")"

STARTED=()
record() { local name="$1" port="$2" pid; pid="$(pid_on "$port")"; [ -n "$pid" ] || { say "nothing listens on $port after starting $name"; return 1; }
  printf '%s %s port=%s\n' "$pid" "$name" "$port" >> "$PIDS/$LANE.pids"; STARTED+=("$pid"); say "recorded PID $pid ($name on $port)"; }
stop_recorded() { for pid in "${STARTED[@]}"; do taskkill /PID "$pid" /T /F > /dev/null 2>&1; printf 'stopped %s (taskkill exit %s)\n' "$pid" "$?" >> "$PIDS/$LANE.pids"; done; STARTED=(); }
step() { bash "$WRAPPER" "$OUT" "$@" >> "$OUT/driver.log" 2>&1; }

bash "$WRAPPER" "$OUT" mongod replset >> "$OUT/driver.log" 2>&1; rc=$?
record mongod $MONGO_PORT || rc=2
[ "$rc" -eq 0 ] || { say "mongod/replset exit $rc"; stop_recorded; exit 2; }
MONGO_PID="${STARTED[0]}"

verdicts=0; summary="$OUT/p203-verdicts.txt"; : > "$summary"
for round in $(seq 1 "$ROUNDS"); do
  # shellcheck disable=SC2086
  step $BUILD; rc=$?
  [ "$rc" -eq 0 ] || { say "round $round build exit $rc"; verdicts=2; break; }
  step serve; rc=$?
  record harness-mongo $HM || rc=2; record harness-postgres $HP || rc=2
  [ "$rc" -eq 0 ] || { say "serve exit $rc"; verdicts=2; break; }
  for side in mongo postgres; do
    line="$(grep -h 'GATEWAY:' "$OUT/serve/harness-$side.log" | tail -1)"
    printf 'round %s %s side: %s\n' "$round" "$side" "$line" >> "$summary"
    case "$line" in *"the NestJS gateway (legacy app as its fallback)"*) ;; *) say "the $side side is NOT serving through the gateway"; verdicts=2 ;; esac
  done
  # shellcheck disable=SC2086
  step $COMPARE; crc=$?
  for n in 1 2; do
    r="$OUT/comparator-report-run$n.json"; [ -f "$r" ] || r="$OUT/compare$n/comparator-report.json"  # core-manager's runner writes compareN/
    [ -f "$r" ] || continue
    v="$(node -e "const r=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.stdout.write(r.verdict+' comparisons='+(r.perRequest||[]).length)" "$(cygpath -w "$r")")"
    cp "$r" "$OUT/round$round-comparator-report-run$n.json"
    printf 'round %s run %s: verdict %s\n' "$round" "$n" "$v" >> "$summary"
    case "$v" in PASS*) ;; FAIL*) [ "$verdicts" -eq 2 ] || verdicts=1 ;; *) verdicts=2 ;; esac
  done
  printf 'round %s compare step exit %s\n' "$round" "$crc" >> "$summary"
  [ "$crc" -eq 0 ] || { [ "$verdicts" -eq 0 ] && verdicts=$crc; }
  # Stop this round's two harness servers (recorded PIDs only); the mongod stays for the next round.
  for pid in "${STARTED[@]:1}"; do taskkill /PID "$pid" /T /F > /dev/null 2>&1; printf 'stopped %s (taskkill exit %s)\n' "$pid" "$?" >> "$PIDS/$LANE.pids"; done
  STARTED=("$MONGO_PID")
  rm -f "$OUT/comparator-report-run1.json" "$OUT/comparator-report-run2.json" "$OUT/compare1/comparator-report.json" "$OUT/compare2/comparator-report.json"
done

stop_recorded
docker exec sukaan-pg psql -U sukaan -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $PG_DB WITH (FORCE)" >> "$OUT/driver.log" 2>&1
printf 'dropped %s (exit %s)\n' "$PG_DB" "$?" >> "$summary"
sleep 2; rm -rf "$DBPATH"; printf 'removed dbpath %s (exit %s)\n' "$DBPATH" "$?" >> "$summary"
case "$LANE" in global-platform|owner-tenant-financials) rm -f "$WRAPPER" ;; esac
for p in $MONGO_PORT $HM $HP; do held="$(pid_on $p)"; printf 'port %s after: %s\n' "$p" "${held:-free}" >> "$summary"; done
printf 'LANE %s verdict exit %s\n' "$LANE" "$verdicts" | tee -a "$summary"
exit "$verdicts"
