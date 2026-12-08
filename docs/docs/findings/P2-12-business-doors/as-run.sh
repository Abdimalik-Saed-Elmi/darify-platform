#!/usr/bin/env bash
# P2-12 (issue #110) - THE WRITE COMPARATOR AS IT WAS RUN FOR THE PORT OF THE SEVEN NO-MONEY BUSINESS-DOOR WRITES.
# Not a tool: the exact sequence, kept so the committed reports beside it can be recomputed. The shape of
# ../P2-11-buildings-post/as-run.sh (a fresh mongod and database per run, the Unit/RentalProfile money checksum), with:
#
#   seed            the m2-associations seed (scripts/m2/seed-delta-associations.mjs apply) on the lane's source copy,
#                   between `source` and `load`: it attaches Waberi Heights and Bakara Plaza to an Association (with
#                   Waberi's shared parts and committee), so the association writes have open periods on both arms.
#   pm_owner_index  after the load: the shared source holds pm_building_owners WITHOUT the
#                   @@unique([companyId, buildingId, openSlot]) the schema declares, so copy-indexes.mjs has none to
#                   copy and run.ts refuses the MongoDB arm; the index is created on the arm's database (a cutover
#                   item: the live MongoDB database very likely lacks it too).
#   ENABLED_MODULES both arms start with assoc and sales released (layer 0); each scenario sets the Entitlement.
#
#   bash as-run.sh <pin-worktree> <head-worktree> <outdir> <dbpath-prefix>
#   PIN_SHA=<pin> must name <pin-worktree>'s commit; DRY=1 skips the pin and clean-tree checks (the calibration runs).
#
# The comparator is frozen (owner ruling 6 Dec): run-lane.sh, run.ts, judge.ts, serve-arm.ts are used as they are.
# The PIN tree's own run-lane.sh runs every step but `serve`; arm A (MongoDB) is the Express routes at the pin, arm B
# (PostgreSQL) the NestJS routes at HEAD.
#
#   route                                                                     lane tree   arm A (Express)   arm B
#   POST  /api/v1/admin/pm/buildings/:buildingId/attachment/owner             <pin>       <pin>             <head>
#   PATCH /api/v1/admin/associations/buildings/:buildingId/attachment         <pin>       <pin>             <head>
#   POST  /api/v1/admin/associations/buildings/:buildingId/attachment/shared-parts
#   POST  /api/v1/admin/associations/buildings/:buildingId/attachment/committee
#   POST  /api/v1/admin/sales/buildings/:buildingId/attachment/end
#   POST  /api/v1/admin/sales/buildings/:buildingId/title-chain
#   POST  /api/v1/admin/sales/buildings/:buildingId/title-chain/evidence
#
# The three door READS (GET .../attachments on pm, assoc and sales) are proven by src/gateway/business-doors-handover.test.ts.
# THE VERDICT IS THE EXIT CODE: 0 = for every route run 1 PASS, run 2 PASS, cmp 0, and the money checksum equal in
# both runs. ONLY="slug ..." runs just those routes (resume); RUNS=1 stops after run 1.
set -u
export MSYS_NO_PATHCONV=1
PIN="$(cd "${1:?pin}" && pwd)"; HEAD="$(cd "${2:?head}" && pwd)"
OUT="${3:?outdir}"; DBP="${4:?dbpath-prefix}"
mkdir -p "$OUT" && OUT="$(cd "$OUT" && pwd)"
export P2_MONGO_PORT="${P2_MONGO_PORT:-27824}" P2_PG_DB="${P2_PG_DB:-p202_w110}"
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
# The association and sales Modules are switched (layer 0, ENABLED_MODULES): without them released, every assoc and
# sales door write answers 403 MODULE_DISABLED before the body is read. Both arms are started with them released; the
# Company's own Entitlement (layer 1) still decides, and the scenarios set it.
export ENABLED_MODULES="assoc,sales"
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
money_checksum() { # run-dir -> writes money-checksum.json; returns 0 when the two arms agree on both tables
  local dir="$1" pgu pgr mg mgu mgr
  pgu="$(docker exec sukaan-pg psql -U sukaan -d "$P2_PG_DB" -tAc "SELECT encode(sha256(convert_to(coalesce(string_agg(l, E'\\n' ORDER BY convert_to(b,'UTF8'), convert_to(n,'UTF8'), convert_to(l,'UTF8')),''),'UTF8')),'hex')||' '||count(*) FROM (SELECT b.name AS b, u.unit_number AS n, c.name||'|'||b.name||'|'||u.unit_number||'|'||coalesce(t.name,'null')||'|'||coalesce(u.service_charge_override::text,'null')||'|'||coalesce(u.monthly_rent::text,'null')||'|'||coalesce(u.daily_rent::text,'null')||'|'||coalesce(u.weekly_rent::text,'null')||'|'||coalesce(u.bi_annual_rent::text,'null')||'|'||coalesce(u.annual_rent::text,'null')||'|'||u.is_deleted::text AS l FROM unit u JOIN company c ON c.id = u.company_id JOIN building b ON b.id = u.building_id LEFT JOIN unit_type t ON t.id = u.unit_type_id) x" | tr -d '\r')"
  pgr="$(docker exec sukaan-pg psql -U sukaan -d "$P2_PG_DB" -tAc "SELECT encode(sha256(convert_to(coalesce(string_agg(l, E'\\n' ORDER BY convert_to(b,'UTF8'), convert_to(n,'UTF8'), convert_to(l,'UTF8')),''),'UTF8')),'hex')||' '||count(*) FROM (SELECT b.name AS b, u.unit_number AS n, c.name||'|'||b.name||'|'||u.unit_number||'|'||coalesce(r.service_charge_override::text,'null')||'|'||coalesce(r.monthly_rent::text,'null')||'|'||coalesce(r.daily_rent::text,'null')||'|'||coalesce(r.weekly_rent::text,'null')||'|'||coalesce(r.bi_annual_rent::text,'null')||'|'||coalesce(r.annual_rent::text,'null') AS l FROM pm_rental_profiles r JOIN unit u ON u.id = r.unit_id JOIN company c ON c.id = r.company_id JOIN building b ON b.id = u.building_id) x" | tr -d '\r')"
  mg="$(mongosh --quiet "$P2_MONGO_URL" --eval '
    const cmp = (a, b) => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
    const s = (v) => (v == null ? "null" : String(v));
    const by = (m) => { const o = {}; db.getCollection(m).find().forEach((d) => { o[d._id.toHexString()] = d; }); return o; };
    const C = by("Company"), Bd = by("Building"), T = by("UnitType"), Un = by("Unit");
    const hash = (rows) => { rows.sort((a, b) => cmp(a.b, b.b) || cmp(a.n, b.n) || cmp(a.l, b.l)); return require("crypto").createHash("sha256").update(rows.map((r) => r.l).join("\n"), "utf8").digest("hex") + " " + rows.length; };
    const units = Object.values(Un).map((u) => { const b = Bd[u.buildingId.toHexString()].name; const t = u.unitTypeId ? T[u.unitTypeId.toHexString()] : null;
      return { b, n: u.unitNumber, l: [C[u.companyId.toHexString()].name, b, u.unitNumber, t ? t.name : "null", s(u.serviceChargeOverride), s(u.monthlyRent), s(u.dailyRent), s(u.weeklyRent), s(u.biAnnualRent), s(u.annualRent), String(u.isDeleted === true)].join("|") }; });
    const rps = db.getCollection("pm_rental_profiles").find().toArray().map((r) => { const u = Un[r.unitId.toHexString()]; const b = Bd[u.buildingId.toHexString()].name;
      return { b, n: u.unitNumber, l: [C[r.companyId.toHexString()].name, b, u.unitNumber, s(r.serviceChargeOverride), s(r.monthlyRent), s(r.dailyRent), s(r.weeklyRent), s(r.biAnnualRent), s(r.annualRent)].join("|") }; });
    print(hash(units) + "/" + hash(rps));' | tr -d '\r')"
  mgu="${mg%%/*}"; mgr="${mg#*/}"
  local same=false; [ -n "$pgu" ] && [ "$pgu" = "$mgu" ] && [ -n "$pgr" ] && [ "$pgr" = "$mgr" ] && same=true
  printf '{"tables":"Unit and RentalProfile (every row, every company)","unitLine":"<company>|<building>|<unitNumber>|<unit type name>|<serviceChargeOverride>|<monthlyRent>|<dailyRent>|<weeklyRent>|<biAnnualRent>|<annualRent>|<isDeleted>","rentalProfileLine":"<company>|<building>|<unitNumber>|<serviceChargeOverride>|<monthlyRent>|<dailyRent>|<weeklyRent>|<biAnnualRent>|<annualRent>","postgres":{"Unit":"%s","RentalProfile":"%s"},"mongo":{"Unit":"%s","RentalProfile":"%s"},"equal":%s}\n' "$pgu" "$pgr" "$mgu" "$mgr" "$same" > "$dir/money-checksum.json"
  say "money checksum $dir: Unit pg $pgu / mongo $mgu; RentalProfile pg $pgr / mongo $mgr -> equal $same"
  [ "$same" = true ]
}
seed() { # run-dir ; the m2-associations seed, applied to the lane's source copy before the load (both arms)
  (cd "$PIN/apps/api" && M2_LANE_MONGO_URI="$LANE_MONGO/?replicaSet=p202" M2_LANE_MONGO_SRC_DB=p202_src node scripts/m2/seed-delta-associations.mjs apply scripts/m2/seed-delta-associations.ejson) > "$1/04b-seed-associations.log" 2>&1     || { say "the association seed did not apply ($1/04b-seed-associations.log)"; return 1; }
  say "association seed applied: $(tail -1 "$1/04b-seed-associations.log")"
}
pm_owner_index() { # run-dir ; after the load, before the compare
  # The schema declares @@unique([companyId, buildingId, openSlot]) on PmBuildingOwner, but the shared source holds
  # pm_building_owners WITHOUT it (its only index is _id), so copy-indexes.mjs has none to copy and run.ts refuses the
  # MongoDB arm. The index a `prisma db push` would create, under its Prisma name, is created on the arm's database.
  mongosh --quiet "$P2_MONGO_URL" --eval 'print(db.getCollection("pm_building_owners").createIndex({ companyId: 1, buildingId: 1, openSlot: 1 }, { unique: true, name: "pm_building_owners_companyId_buildingId_openSlot_key" }))' > "$1/08b-pm-owner-index.log" 2>&1     || { say "the PmBuildingOwner unique index could not be created ($1/08b-pm-owner-index.log)"; return 1; }
  say "PmBuildingOwner unique index on the MongoDB arm: $(tr -d '\r' < "$1/08b-pm-owner-index.log")"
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
  lane "$R1" "$D" mongod replset source
  seed "$R1" || { bash "$LANE" "$R1" "$D" stop dropdbs; exit 2; }
  lane "$R1" "$D" pgdb ddl load
  pm_owner_index "$R1" || { bash "$LANE" "$R1" "$D" stop dropdbs; exit 2; }
  arms_up "$R1" "$arm_a"
  lane "$R1" "$D" compare
  say "$route run 1: $(verdict "$R1/report-run1.json")"
  money_checksum "$R1"; local M1=$?
  arms_down
  if [ "${RUNS:-2}" = 1 ]; then
    bash "$LANE" "$R1" "$D" stop dropdbs
    printf '%s{"route":"%s","run1":"%s","moneyChecksumEqual":{"run1":%s}}' "$SEP" "$route" "$(verdict "$R1/report-run1.json")" "$([ "$M1" -eq 0 ] && echo true || echo false)" >> "$VERDICTS"; SEP=","
    [ "$(verdict "$R1/report-run1.json")" = "PASS exit=0" ] && [ "$M1" -eq 0 ] || ALL=1
    return 0
  fi
  # Run 2 starts from NOTHING, as run 1 did: a new mongod on a new dbpath and the PostgreSQL database
  # re-created. A re-load alone (P2-06's sequence) restores only the lane's copied collections, and this
  # route's 2xx CREATES rows outside them (an Address for the edited Building), which a re-load would leave.
  bash "$LANE" "$R1" "$D" stop dropdbs
  lane "$R2" "$D2" mongod replset source
  seed "$R2" || { bash "$LANE" "$R2" "$D2" stop dropdbs; exit 2; }
  lane "$R2" "$D2" pgdb ddl load
  pm_owner_index "$R2" || { bash "$LANE" "$R2" "$D2" stop dropdbs; exit 2; }
  arms_up "$R2" "$arm_a"
  lane "$R2" "$D2" compare
  mv "$R2/report-run1.json" "$R2/report-run2.json"; mv "$R2/report-run1.log" "$R2/report-run2.log"
  say "$route run 2: $(verdict "$R2/report-run2.json")"
  money_checksum "$R2"; local M2=$?
  arms_down
  cmp "$R1/report-run1.json" "$R2/report-run2.json" > "$OUT/$slug/cmp-run1-run2.txt" 2>&1; local CMP=$?
  printf 'cmp run1/report-run1.json run2/report-run2.json -> exit %s\n' "$CMP" >> "$OUT/$slug/cmp-run1-run2.txt"
  bash "$LANE" "$R2" "$D2" stop dropdbs
  local V1 V2; V1="$(verdict "$R1/report-run1.json")"; V2="$(verdict "$R2/report-run2.json")"
  printf '%s{"route":"%s","run1":"%s","run2":"%s","cmpExit":%s,"moneyChecksumEqual":{"run1":%s,"run2":%s}}' "$SEP" "$route" "$V1" "$V2" "$CMP" "$([ "$M1" -eq 0 ] && echo true || echo false)" "$([ "$M2" -eq 0 ] && echo true || echo false)" >> "$VERDICTS"; SEP=","
  [ "$V1" = "PASS exit=0" ] && [ "$V2" = "PASS exit=0" ] && [ "$CMP" -eq 0 ] && [ "$M1" -eq 0 ] && [ "$M2" -eq 0 ] || ALL=1
}

one_route pm-building-owner "POST /api/v1/admin/pm/buildings/:buildingId/attachment/owner" "$PIN" "$PIN"
one_route assoc-building-attachment-patch "PATCH /api/v1/admin/associations/buildings/:buildingId/attachment" "$PIN" "$PIN"
one_route assoc-shared-parts "POST /api/v1/admin/associations/buildings/:buildingId/attachment/shared-parts" "$PIN" "$PIN"
one_route assoc-committee "POST /api/v1/admin/associations/buildings/:buildingId/attachment/committee" "$PIN" "$PIN"
one_route sales-building-end "POST /api/v1/admin/sales/buildings/:buildingId/attachment/end" "$PIN" "$PIN"
one_route sales-title-chain "POST /api/v1/admin/sales/buildings/:buildingId/title-chain" "$PIN" "$PIN"
one_route sales-title-evidence "POST /api/v1/admin/sales/buildings/:buildingId/title-chain/evidence" "$PIN" "$PIN"
printf ']\n' >> "$VERDICTS"
cat "$VERDICTS"
exit "$ALL"
