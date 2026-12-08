#!/usr/bin/env bash
# P3-1 (issue #153, M4 - THE FIRST MONEY WRITE ON POSTGRESQL) - THE WRITE COMPARATOR AS IT WAS RUN FOR THE COMPANY
# OVERRIDES: grant (POST /global/selling/:companyId/overrides) and revoke (POST /global/selling/overrides/:overrideId/
# revoke), each 2xx read back through GET /:companyId/billing and GET /:companyId/overrides. Not a tool: the exact
# sequence, kept so the committed reports beside it can be recomputed. The shape of ../P2-11-buildings-post/as-run.sh.
#
#   bash as-run.sh <pin-worktree> <head-worktree> <outdir> <dbpath-prefix>
#
# The comparator is frozen (owner ruling 6 Dec): run-lane.sh, run.ts, judge.ts, serve-arm.ts are used as they are.
# After the deletion there is no single tree with both arms, so this runs the PIN tree's OWN run-lane.sh for every step
# but `serve`, and starts the two arms here with run-lane.sh's own command line and environment - arm A (MongoDB) the
# Express routes at the pin, arm B (PostgreSQL) the tree given as <head>.
#
#   MEASURE=1 with <head> = the MEASURE commit (the pin with the kind fix taken back - branch p3/153-measure): THE BUG
#   MEASURED FIRST (plan 01 section 6, slice 3-1). Express on MongoDB against Express on PostgreSQL without the fix,
#   run 1 only, and NOT stopped by a red compare: the report, the checksum and the charge probe are all written. It
#   is expected RED - that is the plant for the whole slice.
#
# <pin> is the commit named in pin.txt, the last commit with the routes on Express; its bindings and scenarios are
# committed there.
#
# THE PLANTED FIXTURE (the fixture holds no override). Each row has its own createdAt (08:01 ... 08:06): listOverrides
# orders by createdAt alone, and rows planted at one instant tie, which MongoDB and PostgreSQL break differently (the
# first pin-vs-head run, attempt-1/, failed on exactly that; a finding, not a difference the code makes). After `load` and before the arms start, on BOTH arms, the same
# rows, each read back and counted (planted-<arm>.json; the step's exit code counts in the verdict):
#   - Hamar Homes' pinned version (Enterprise v1) made to bite on buildings: maxBuildings 5 -> 3, pricePerExtraBuilding
#     0 -> 25, so the Company's 4 live Buildings are 1 over unless a grant covers it;
#   - six CompanyOverride rows on Hamar Homes, granted by global@gmail.com: LIVE discount_amount 12.50, LIVE
#     discount_percent 10, LIVE extra_buildings 1, a REVOKED discount_amount 40, a FUTURE discount_percent 50 (from
#     2027-01-01) and an ENDED extra_buildings 3 (to 2026-11-30). The arms' clock is frozen at 2026-12-01T12:00Z. On
#     PostgreSQL each is stored as the import would store it: the lower-case value of the enum, legacy_id = the
#     MongoDB _id, the granter translated through legacy_id.
#
# THE MONEY CHECKSUM (plan 01 section 2, items 2 and 3): after each run's compare, ONE sha256 per arm over EVERY row of
# CompanyOverride - every column verdicts.json rules MONEY or BASIS_POINTS (amount, percent) and the grant (buildings),
# the keys (Company name, reason), the kind, the dates, the granter's email and the revoked flag and reason - computed
# INSIDE each database. Amounts are written round(x * 100) as an integer on both sides (PostgreSQL through numeric, so
# a half rounds away from zero as Math.round does). computeBilling writes nothing; the charge probe's PlatformPayment is
# deleted by the probe, and a PlatformPayment line (count, round(sum * 100)) is checksummed after it to show so.
# IN RUN 1 THE CHECKSUM IS SEEN RED before it is trusted: one cent is added on the PostgreSQL arm to the REVOKED
# discount's amount (40 -> 40.01) - a column no response of these scenarios returns (the bill omits a revoked row and
# GET /overrides lists live ones) - the plant is read back to have landed, the checksum must differ (exit 1, the table
# named), then the cent is taken off and the checksum must be equal again. money-checksum-planted.json,
# money-checksum-reverted.json.
#
# THE CHARGE PROBE (#153 acceptance: "a PostgreSQL-arm test with a real CompanyOverride row shows the charged amount is
# the discounted one"): in run 1, after the checksum, <head>'s scripts/p2/write-comparator/evidence-153/charge-probe.ts
# writes three live overrides through each arm's REAL client in that client's spelling and drives
# MembershipController.createSubscriptionPaymentIntent, then puts everything back. charge-probe-<arm>.json; its exit
# code counts in the verdict.
#
# Per route: a fresh mongod and PostgreSQL database, the fixture loaded and planted, run 1; then ANOTHER fresh mongod (a
# new dbpath) and PostgreSQL database, loaded and planted, fresh arms, run 2; the two reports must be byte-identical
# (cmp). Every PID started is recorded and stopped by PID; the database is dropped. THE VERDICT IS THE EXIT CODE: 0 =
# for every route run 1 PASS, run 2 PASS, cmp 0, the plant landed, the money checksum equal in both runs and seen red
# once, and both charge probes PASS. ONLY="slug ..." runs just those routes (resume); RUNS=1 stops after run 1.
set -u
export MSYS_NO_PATHCONV=1
PIN="$(cd "${1:?pin}" && pwd)"; HEAD="$(cd "${2:?head}" && pwd)"
OUT="${3:?outdir}"; DBP="${4:?dbpath-prefix}"
mkdir -p "$OUT" && OUT="$(cd "$OUT" && pwd)"
HERE="$(cd "$(dirname "$0")" && pwd)"
export P2_MONGO_PORT="${P2_MONGO_PORT:-27813}" P2_PG_DB="${P2_PG_DB:-p202_w153}"
export P2_ARM_MONGO_PORT="${P2_ARM_MONGO_PORT:-4941}" P2_ARM_PG_PORT="${P2_ARM_PG_PORT:-4942}"
MEASURE="${MEASURE:-0}"
gitin() { local d="$1"; shift; (cd "$d" && git "$@"); }  # MSYS_NO_PATHCONV=1 would hand git.exe a /c/... path for -C
say() { printf '%s\n' "$*" >&2; }
winpath() { cygpath -w "$1"; }

PIN_SHA="$(tr -d '\r\n' < "$HERE/pin.txt")"
case "$(gitin "$PIN" rev-parse HEAD)" in "$PIN_SHA"*) ;; *) say "pin is not $PIN_SHA (pin.txt)"; exit 2 ;; esac
for w in "$PIN" "$HEAD"; do [ -z "$(gitin "$w" status --porcelain -- apps/api package.json pnpm-lock.yaml)" ] || { say "$w is dirty"; exit 2; }; done
{ echo "pin $(gitin "$PIN" rev-parse HEAD)"; echo "head $(gitin "$HEAD" rev-parse HEAD)"; echo "measure $MEASURE"; } > "$OUT/trees.txt"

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
arms_up() { CUR="$1"; start_arm mongo "$P2_ARM_MONGO_PORT" "$2/apps/api"; start_arm postgres "$P2_ARM_PG_PORT" "$HEAD/apps/api"; await_arms; }
arms_down() {
  local keep="$OUT/.keep"; : > "$keep"
  while read -r pid label; do
    case "$label" in arm-*) powershell.exe -NoProfile -Command "Stop-Process -Id $pid -ErrorAction SilentlyContinue" > /dev/null 2>&1 < /dev/null; say "stopped $label (PID $pid)" ;; *) printf '%s %s\n' "$pid" "$label" >> "$keep" ;; esac
  done < "$OUT/pids"
  mv "$keep" "$OUT/pids"
  for port in "$P2_ARM_MONGO_PORT" "$P2_ARM_PG_PORT"; do for _ in $(seq 1 30); do (exec 3<>/dev/tcp/127.0.0.1/$port) 2>/dev/null || break; sleep 1; done; done
}

# ---- the planted fixture, on both arms, read back ----
OV_IDS="6b15300000000000000000a1 6b15300000000000000000a2 6b15300000000000000000a3 6b15300000000000000000a4 6b15300000000000000000a5 6b15300000000000000000a6"
plant_fixture() { # run-dir ; 0 when every row landed on both arms
  local dir="$1" rc=0
  mongosh --quiet "$P2_MONGO_URL" --eval '
    const c = db.Company.findOne({ name: "Hamar Homes" }); const g = db.User.findOne({ email: "global@gmail.com" });
    const plan = db.SubscriptionPlan.findOne({ _id: c.currentPlanId }); const m = db.CompanyMembership.findOne({ _id: c.currentMembershipId });
    if (db.CompanyOverride.countDocuments({}) !== 0) { print(JSON.stringify({ verdict: "NOT-LANDED", why: "CompanyOverride is not empty" })); quit(1); }
    const v = db.SubscriptionPlanVersion.updateOne({ _id: m.planVersionId }, { $set: { maxBuildings: 3, pricePerExtraBuilding: 25 } });
    const d = (s) => new Date(s);
    const row = (id, kind, extra) => Object.assign({ _id: ObjectId(id), companyId: c._id, kind, amount: null, percent: null, buildings: null, startsOn: d("2026-11-01T00:00:00.000Z"), endsOn: null,
      createdById: g._id, createdAt: d("2026-11-01T08:00:00.000Z"), revokedAt: null, revokedById: null, revokedReason: null }, extra);
    db.CompanyOverride.insertMany([
      row("6b15300000000000000000a1", "discount_amount", { createdAt: d("2026-11-01T08:01:00.000Z"), amount: 12.5, reason: "P3 launch discount" }),
      row("6b15300000000000000000a2", "discount_percent", { createdAt: d("2026-11-01T08:02:00.000Z"), percent: 10, reason: "P3 ten per cent" }),
      row("6b15300000000000000000a3", "extra_buildings", { createdAt: d("2026-11-01T08:03:00.000Z"), buildings: 1, reason: "P3 one more building" }),
      row("6b15300000000000000000a4", "discount_amount", { createdAt: d("2026-11-01T08:04:00.000Z"), amount: 40, reason: "P3 taken back", revokedAt: d("2026-11-20T00:00:00.000Z"), revokedById: g._id, revokedReason: "P3 granted in error" }),
      row("6b15300000000000000000a5", "discount_percent", { createdAt: d("2026-11-01T08:05:00.000Z"), percent: 50, reason: "P3 next year\u0027s half", startsOn: d("2027-01-01T00:00:00.000Z") }),
      row("6b15300000000000000000a6", "extra_buildings", { createdAt: d("2026-11-01T08:06:00.000Z"), buildings: 3, reason: "P3 season over", createdById: null, endsOn: d("2026-11-30T00:00:00.000Z") }),
    ]);
    const back = db.CompanyOverride.find({}).sort({ _id: 1 }).toArray().map((o) => [o.kind, o.amount, o.percent, o.buildings, o.reason, o.revokedAt ? "revoked" : "live"].join("|"));
    const pv = db.SubscriptionPlanVersion.findOne({ _id: m.planVersionId });
    const ok = back.length === 6 && pv.maxBuildings === 3 && pv.pricePerExtraBuilding === 25 && v.matchedCount === 1;
    print(JSON.stringify({ arm: "mongo", plan: plan.name, version: { maxBuildings: pv.maxBuildings, pricePerExtraBuilding: pv.pricePerExtraBuilding }, rows: back, verdict: ok ? "LANDED" : "NOT-LANDED" }));
    quit(ok ? 0 : 1);' > "$dir/planted-mongo.json" 2>&1 || rc=1
  local cid gid vid sql
  cid="$(pg "SELECT id FROM company WHERE name = 'Hamar Homes'")"
  gid="$(pg "SELECT id FROM \"user\" WHERE email = 'global@gmail.com'")"
  vid="$(pg "SELECT m.plan_version_id FROM company c JOIN company_membership m ON m.id = c.current_membership_id WHERE c.id = '$cid'")"
  if [ -z "$cid" ] || [ -z "$gid" ] || [ -z "$vid" ]; then say "the PostgreSQL arm has no Hamar Homes, global@gmail.com or pinned version"; return 1; fi
  sql="UPDATE subscription_plan_version SET max_buildings = 3, price_per_extra_building = 25 WHERE id = '$vid';
INSERT INTO company_override (id, legacy_id, company_id, kind, amount, percent, buildings, starts_on, ends_on, reason, created_by_id, created_at, revoked_at, revoked_by_id, revoked_reason) VALUES
 ('p3ov-a1', '6b15300000000000000000a1', '$cid', 'discount_amount', 12.5, NULL, NULL, '2026-11-01 00:00:00', NULL, 'P3 launch discount', '$gid', '2026-11-01 08:01:00', NULL, NULL, NULL),
 ('p3ov-a2', '6b15300000000000000000a2', '$cid', 'discount_percent', NULL, 10, NULL, '2026-11-01 00:00:00', NULL, 'P3 ten per cent', '$gid', '2026-11-01 08:02:00', NULL, NULL, NULL),
 ('p3ov-a3', '6b15300000000000000000a3', '$cid', 'extra_buildings', NULL, NULL, 1, '2026-11-01 00:00:00', NULL, 'P3 one more building', '$gid', '2026-11-01 08:03:00', NULL, NULL, NULL),
 ('p3ov-a4', '6b15300000000000000000a4', '$cid', 'discount_amount', 40, NULL, NULL, '2026-11-01 00:00:00', NULL, 'P3 taken back', '$gid', '2026-11-01 08:04:00', '2026-11-20 00:00:00', '$gid', 'P3 granted in error'),
 ('p3ov-a5', '6b15300000000000000000a5', '$cid', 'discount_percent', NULL, 50, NULL, '2027-01-01 00:00:00', NULL, 'P3 next year''s half', '$gid', '2026-11-01 08:05:00', NULL, NULL, NULL),
 ('p3ov-a6', '6b15300000000000000000a6', '$cid', 'extra_buildings', NULL, NULL, 3, '2026-11-01 00:00:00', '2026-11-30 00:00:00', 'P3 season over', NULL, '2026-11-01 08:06:00', NULL, NULL, NULL);"
  docker exec sukaan-pg psql -U sukaan -d "$P2_PG_DB" -v ON_ERROR_STOP=1 -q -c "$sql" > "$dir/planted-postgres.log" 2>&1 || rc=1
  local rows ver
  rows="$(pg "SELECT coalesce(json_agg(r ORDER BY legacy_id), '[]') FROM (SELECT legacy_id, kind::text || '|' || coalesce(amount::text,'null') || '|' || coalesce(percent::text,'null') || '|' || coalesce(buildings::text,'null') || '|' || reason || '|' || CASE WHEN revoked_at IS NULL THEN 'live' ELSE 'revoked' END AS r FROM company_override) x")"
  ver="$(pg "SELECT max_buildings || '|' || price_per_extra_building FROM subscription_plan_version WHERE id = '$vid'")"
  printf '{"arm":"postgres","version":"%s","rows":%s}\n' "$ver" "$rows" > "$dir/planted-postgres.json"
  [ "$ver" = "3|25" ] && [ "$(node -e "process.stdout.write(String(JSON.parse(process.argv[1]).length))" "$rows")" = 6 ] || rc=1
  say "fixture planted on both arms ($dir): exit $rc"
  return "$rc"
}

# ---- the money checksum, computed inside each database ----
money_checksum() { # run-dir file ; writes <file>; returns 0 when the two arms agree on every table
  local dir="$1" file="$2" pgo pgp mg mgo mgp
  pgo="$(pg "SELECT encode(sha256(convert_to(coalesce(string_agg(l, E'\\n' ORDER BY convert_to(l,'UTF8')),''),'UTF8')),'hex')||' '||count(*) FROM (SELECT c.name||'|'||o.reason||'|'||o.kind::text||'|'||coalesce(round(o.amount::numeric*100)::text,'null')||'|'||coalesce(round(o.percent::numeric*100)::text,'null')||'|'||coalesce(o.buildings::text,'null')||'|'||to_char(o.starts_on,'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')||'|'||coalesce(to_char(o.ends_on,'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'),'null')||'|'||coalesce(u.email,'null')||'|'||(o.revoked_at IS NOT NULL)::text||'|'||coalesce(o.revoked_reason,'null') AS l FROM company_override o JOIN company c ON c.id = o.company_id LEFT JOIN \"user\" u ON u.id = o.created_by_id) x")"
  pgp="$(pg "SELECT count(*)||'|'||coalesce(round(sum(amount)::numeric*100)::text,'null') FROM platform_payment")"
  mg="$(mongosh --quiet "$P2_MONGO_URL" --eval '
    const cmp = (a, b) => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
    const by = (m) => { const o = {}; db.getCollection(m).find().forEach((d) => { o[d._id.toHexString()] = d; }); return o; };
    const C = by("Company"), U = by("User");
    const cents = (v) => (v == null ? "null" : String(Math.round(v * 100)));
    const iso = (d) => (d == null ? "null" : d.toISOString());
    const rows = db.getCollection("CompanyOverride").find().toArray().map((o) => [C[o.companyId.toHexString()].name, o.reason, o.kind, cents(o.amount), cents(o.percent), o.buildings == null ? "null" : String(o.buildings),
      iso(o.startsOn), iso(o.endsOn), o.createdById && U[o.createdById.toHexString()] ? U[o.createdById.toHexString()].email : "null", String(o.revokedAt != null), o.revokedReason == null ? "null" : o.revokedReason].join("|"));
    rows.sort(cmp);
    const pays = db.getCollection("PlatformPayment").find().toArray();
    const sum = pays.length ? String(Math.round(pays.reduce((n, p) => n + p.amount, 0) * 100)) : "null";
    print(require("crypto").createHash("sha256").update(rows.join("\n"), "utf8").digest("hex") + " " + rows.length + "/" + pays.length + "|" + sum);' | tr -d '\r')"
  mgo="${mg%%/*}"; mgp="${mg#*/}"
  local same=false; [ -n "$pgo" ] && [ "$pgo" = "$mgo" ] && [ -n "$pgp" ] && [ "$pgp" = "$mgp" ] && same=true
  local differs=""; [ "$pgo" = "$mgo" ] || differs="CompanyOverride"; [ "$pgp" = "$mgp" ] || differs="${differs:+$differs,}PlatformPayment"
  printf '{"tables":"CompanyOverride (every row, every company) and PlatformPayment (count and round(sum * 100))","companyOverrideLine":"<company>|<reason>|<kind>|round(amount*100)|round(percent*100)|<buildings>|<startsOn>|<endsOn>|<granter email>|<revoked>|<revokedReason>","postgres":{"CompanyOverride":"%s","PlatformPayment":"%s"},"mongo":{"CompanyOverride":"%s","PlatformPayment":"%s"},"tablesThatDiffer":"%s","equal":%s}\n' "$pgo" "$pgp" "$mgo" "$mgp" "$differs" "$same" > "$dir/$file"
  say "money checksum $dir/$file: CompanyOverride pg $pgo / mongo $mgo; PlatformPayment pg $pgp / mongo $mgp -> equal $same"
  [ "$same" = true ]
}
# Run 1 only: the checksum seen RED by one planted cent on the PostgreSQL arm, then equal again with it taken off.
checksum_seen_red() { # run-dir ; 0 when the plant landed, the checksum went red naming the table, and came back equal
  local dir="$1" before landed after rc=0
  before="$(pg "SELECT amount::text FROM company_override WHERE reason = 'P3 taken back'")"
  pg "UPDATE company_override SET amount = amount + 0.01 WHERE reason = 'P3 taken back'" > /dev/null
  landed="$(pg "SELECT amount::text FROM company_override WHERE reason = 'P3 taken back'")"
  [ "$before" = "40" ] && [ "$landed" = "40.01" ] || { say "the planted cent did not land ($before -> $landed)"; rc=1; }
  if money_checksum "$dir" money-checksum-planted.json; then say "THE PLANTED CENT LEFT THE CHECKSUM EQUAL"; rc=1; fi
  grep -q '"tablesThatDiffer":"CompanyOverride"' "$dir/money-checksum-planted.json" || rc=1
  pg "UPDATE company_override SET amount = 40 WHERE reason = 'P3 taken back'" > /dev/null
  after="$(pg "SELECT amount::text FROM company_override WHERE reason = 'P3 taken back'")"
  [ "$after" = "40" ] || rc=1
  money_checksum "$dir" money-checksum-reverted.json || rc=1
  printf '{"plantedOn":"postgres","row":"CompanyOverride reason=P3 taken back (revoked; no response of these scenarios returns it)","amountBefore":"%s","amountPlanted":"%s","amountAfterRevert":"%s","plantedChecksumFile":"money-checksum-planted.json","revertedChecksumFile":"money-checksum-reverted.json","seenRed":%s}\n' "$before" "$landed" "$after" "$([ "$rc" -eq 0 ] && echo true || echo false)" > "$dir/checksum-seen-red.json"
  say "checksum seen red ($dir): exit $rc"
  return "$rc"
}
charge_probe() { # run-dir ; 0 when both arms' probes PASS
  local dir="$1" rc=0
  (cd "$HEAD/apps/api" && SUKAAN_DB=postgres DATABASE_URL= npx ts-node -r tsconfig-paths/register --transpile-only scripts/p2/write-comparator/evidence-153/charge-probe.ts "$(winpath "$dir/charge-probe-postgres.json")") > "$dir/charge-probe-postgres.log" 2>&1 || rc=1
  (cd "$HEAD/apps/api" && SUKAAN_DB=mongo DATABASE_URL="$P2_MONGO_URL" npx ts-node -r tsconfig-paths/register --transpile-only scripts/p2/write-comparator/evidence-153/charge-probe.ts "$(winpath "$dir/charge-probe-mongo.json")") > "$dir/charge-probe-mongo.log" 2>&1 || rc=1
  say "charge probe $dir: exit $rc"
  return "$rc"
}
verdict() { node -e "const r=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.stdout.write(r.verdict+' exit='+r.exitCode)" "$(winpath "$1")"; }
: > "$OUT/pids"
ALL=0
VERDICTS="$OUT/verdicts.json"; printf '[' > "$VERDICTS"; SEP=""
b() { [ "$1" -eq 0 ] && echo true || echo false; }

one_route() { # slug route
  local slug="$1" route="$2" R1 R2 rc
  if [ -n "${ONLY:-}" ]; then case " $ONLY " in *" $slug "*) ;; *) return 0 ;; esac; fi
  local LANE="$PIN/apps/api/scripts/p2/write-comparator/run-lane.sh" D="$DBP-$slug" D2="$DBP-$slug-run2"
  R1="$OUT/$slug/run1"; R2="$OUT/$slug/run2"; mkdir -p "$R1" "$R2"
  export P2_ROUTE="$route"
  lane() { bash "$LANE" "$@"; rc=$?; [ "$rc" -eq 0 ] || { say "run-lane.sh $2 ($route) exit $rc"; arms_down; bash "$LANE" "$1" "$2" stop dropdbs; exit "$rc"; }; }
  lane "$R1" "$D" mongod replset source pgdb ddl load
  plant_fixture "$R1"; local P1=$?
  [ "$P1" -eq 0 ] || { say "the planted fixture did not land; stopping"; bash "$LANE" "$R1" "$D" stop dropdbs; exit 2; }
  arms_up "$R1" "$PIN"
  if [ "$MEASURE" = 1 ]; then bash "$LANE" "$R1" "$D" compare; say "run-lane compare (measure) exit $?"; else lane "$R1" "$D" compare; fi
  say "$route run 1: $(verdict "$R1/report-run1.json")"
  money_checksum "$R1" money-checksum.json; local M1=$?
  local RED=1 PROBE=1
  if [ "$slug" = grant ]; then
    checksum_seen_red "$R1"; RED=$?
    charge_probe "$R1"; PROBE=$?
    money_checksum "$R1" money-checksum-after-probe.json || M1=1
  fi
  arms_down
  if [ "${RUNS:-2}" = 1 ] || [ "$MEASURE" = 1 ]; then
    bash "$LANE" "$R1" "$D" stop dropdbs
    printf '%s{"route":"%s","run1":"%s","fixturePlanted":%s,"moneyChecksumEqual":{"run1":%s}%s}' "$SEP" "$route" "$(verdict "$R1/report-run1.json")" "$(b "$P1")" "$(b "$M1")" \
      "$([ "$slug" = grant ] && printf ',"checksumSeenRed":%s,"chargeProbeExit":%s' "$(b "$RED")" "$PROBE")" >> "$VERDICTS"; SEP=","
    [ "$(verdict "$R1/report-run1.json")" = "PASS exit=0" ] && [ "$M1" -eq 0 ] || ALL=1
    if [ "$slug" = grant ]; then [ "$RED" -eq 0 ] && [ "$PROBE" -eq 0 ] || ALL=1; fi
    return 0
  fi
  bash "$LANE" "$R1" "$D" stop dropdbs
  lane "$R2" "$D2" mongod replset source pgdb ddl load
  plant_fixture "$R2"; local P2=$?
  [ "$P2" -eq 0 ] || { say "the planted fixture did not land in run 2; stopping"; bash "$LANE" "$R2" "$D2" stop dropdbs; exit 2; }
  arms_up "$R2" "$PIN"
  lane "$R2" "$D2" compare
  mv "$R2/report-run1.json" "$R2/report-run2.json"; mv "$R2/report-run1.log" "$R2/report-run2.log"
  say "$route run 2: $(verdict "$R2/report-run2.json")"
  money_checksum "$R2" money-checksum.json; local M2=$?
  arms_down
  cmp "$R1/report-run1.json" "$R2/report-run2.json" > "$OUT/$slug/cmp-run1-run2.txt" 2>&1; local CMP=$?
  printf 'cmp run1/report-run1.json run2/report-run2.json -> exit %s\n' "$CMP" >> "$OUT/$slug/cmp-run1-run2.txt"
  bash "$LANE" "$R2" "$D2" stop dropdbs
  local V1 V2; V1="$(verdict "$R1/report-run1.json")"; V2="$(verdict "$R2/report-run2.json")"
  printf '%s{"route":"%s","run1":"%s","run2":"%s","cmpExit":%s,"fixturePlanted":{"run1":%s,"run2":%s},"moneyChecksumEqual":{"run1":%s,"run2":%s}%s}' "$SEP" "$route" "$V1" "$V2" "$CMP" "$(b "$P1")" "$(b "$P2")" "$(b "$M1")" "$(b "$M2")" \
    "$([ "$slug" = grant ] && printf ',"checksumSeenRed":%s,"chargeProbeExit":%s' "$(b "$RED")" "$PROBE")" >> "$VERDICTS"; SEP=","
  [ "$V1" = "PASS exit=0" ] && [ "$V2" = "PASS exit=0" ] && [ "$CMP" -eq 0 ] && [ "$M1" -eq 0 ] && [ "$M2" -eq 0 ] || ALL=1
  if [ "$slug" = grant ]; then [ "$RED" -eq 0 ] && [ "$PROBE" -eq 0 ] || ALL=1; fi
}

one_route grant "POST /api/v1/global/selling/:companyId/overrides"
one_route revoke "POST /api/v1/global/selling/overrides/:overrideId/revoke"
printf ']\n' >> "$VERDICTS"
cat "$VERDICTS"
exit "$ALL"
