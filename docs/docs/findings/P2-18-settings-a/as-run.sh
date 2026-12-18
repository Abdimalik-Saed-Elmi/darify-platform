#!/usr/bin/env bash
# P2-18 (issue #221) - THE WRITE COMPARATOR AS IT WAS RUN FOR THE PORT OF COMPANY SETTINGS A'S FIFTEEN WRITES.
# Not a tool: the exact sequence, kept so the committed reports beside it can be recomputed. The shape of
# ../P2-17-staff/as-run.sh (a fresh mongod and database per run), with no extra index, no checksum and one seeded row (templates-delete only):
#
#   fake providers  both arms preload scripts/p2/fake-providers/fake-providers.cjs (P2_FAKE_PROVIDERS=1): Hormuud, Resend
#                   and the whole WhatsApp session service are fakes, and every credential is made up. serve-arm.ts's own
#                   refusal of outbound calls stays on over them.
#   no seed         the fixture holds one CompanySettings row, three e-mail templates and one CompanySmsSettings row.
#                   templates-delete alone adds one draft template to the lane's source copy (seed-deletable-template.mjs).
#   no checksum     no write of this slice writes money (core-writes classes SA1-SA15, observed at the pin).
#
#   bash as-run.sh <pin-worktree> <head-worktree> <outdir> <dbpath-prefix>
#   PIN_SHA=<pin> must name <pin-worktree>'s commit; DRY=1 skips the pin and clean-tree checks (the calibration runs:
#   Express against Express, <head-worktree> = <pin-worktree>).
#
# The comparator is frozen (owner ruling 6 Dec): run-lane.sh, run.ts, judge.ts, serve-arm.ts are used as they are.
# The PIN tree's own run-lane.sh runs every step but `serve`; arm A (MongoDB) is the Express routes at the pin, arm B
# (PostgreSQL) the NestJS routes at HEAD.
#
# The writes that encrypt a credential and every write of a CompanyWhatsAppSettings row are proven by
# src/gateway/company-settings-a-handover.test.ts and on a real PostgreSQL by
# src/areas/platform/company-settings/infrastructure/prisma-company-settings.postgres.test.ts (bindings.ts says why).
# THE VERDICT IS THE EXIT CODE: 0 = for every route run 1 PASS (and, without RUNS=1, run 2 PASS and cmp 0).
# ONLY="slug ..." runs just those routes (resume); RUNS=1 stops after run 1 (the owner's emergency rule of 16 Dec: one
# comparator run of record for a non-money slice).
set -u
export MSYS_NO_PATHCONV=1
PIN="$(cd "${1:?pin}" && pwd)"; HEAD="$(cd "${2:?head}" && pwd)"
OUT="${3:?outdir}"; DBP="${4:?dbpath-prefix}"
mkdir -p "$OUT" && OUT="$(cd "$OUT" && pwd)"
export P2_MONGO_PORT="${P2_MONGO_PORT:-27826}" P2_PG_DB="${P2_PG_DB:-p202_seta}"
export P2_ARM_MONGO_PORT="${P2_ARM_MONGO_PORT:-4981}" P2_ARM_PG_PORT="${P2_ARM_PG_PORT:-4982}"
gitin() { local d="$1"; shift; (cd "$d" && git "$@"); }  # MSYS_NO_PATHCONV=1 would hand git.exe a /c/... path for -C
say() { printf '%s\n' "$*" >&2; }
winpath() { cygpath -w "$1"; }

case "$(gitin "$PIN" rev-parse HEAD)" in ${PIN_SHA:-__unset__}*) ;; *) [ "${DRY:-0}" = 1 ] || { say "pin is not ${PIN_SHA:-the stated pin}"; exit 2; } ;; esac
[ "${DRY:-0}" = 1 ] || for w in "$PIN" "$HEAD"; do [ -z "$(gitin "$w" status --porcelain -- apps/api package.json pnpm-lock.yaml)" ] || { say "$w is dirty"; exit 2; }; done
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
  P2_FAKE_PROVIDERS=1 NODE_OPTIONS="--require ./scripts/p2/fake-providers/fake-providers.cjs" \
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
  if [ -n "${ONLY:-}" ]; then case " $ONLY " in *" $slug "*) ;; *) return 0 ;; esac; fi
  local LANE="$lane_tree/apps/api/scripts/p2/write-comparator/run-lane.sh" D="$DBP-$slug" D2="$DBP-$slug-run2"
  R1="$OUT/$slug/run1"; R2="$OUT/$slug/run2"; mkdir -p "$R1" "$R2"
  export P2_ROUTE="$route"
  lane() { bash "$LANE" "$@"; rc=$?; [ "$rc" -eq 0 ] || { say "run-lane.sh $2 ($route) exit $rc"; arms_down; bash "$LANE" "$1" "$2" stop dropdbs; exit "$rc"; }; }
  seed() { # run-dir dbpath
    [ "$slug" = templates-delete ] || return 0
    (cd "$PIN/apps/api" && M2_LANE_MONGO_URI="$LANE_MONGO/?replicaSet=p202" node ../../docs/docs/findings/P2-18-settings-a/seed-deletable-template.mjs) > "$1/04b-seed.log" 2>&1 || { say "the seed did not land"; bash "$LANE" "$1" "$2" stop dropdbs; exit 2; }
    say "$(tail -1 "$1/04b-seed.log")"
  }
  lane "$R1" "$D" mongod replset source
  seed "$R1" "$D"
  lane "$R1" "$D" pgdb ddl load
  arms_up "$R1" "$arm_a"
  # A FAIL (exit 1) is a verdict: record it and go on to the next route. Anything else (2 = cannot answer) stops.
  bash "$LANE" "$R1" "$D" compare; rc=$?
  case "$rc" in 0|1) ;; *) say "run-lane.sh compare ($route) exit $rc"; arms_down; bash "$LANE" "$R1" "$D" stop dropdbs; exit "$rc" ;; esac
  say "$route run 1: $(verdict "$R1/report-run1.json")"
  arms_down
  if [ "${RUNS:-2}" = 1 ]; then
    bash "$LANE" "$R1" "$D" stop dropdbs
    printf '%s{"route":"%s","run1":"%s"}' "$SEP" "$route" "$(verdict "$R1/report-run1.json")" >> "$VERDICTS"; SEP=","
    [ "$(verdict "$R1/report-run1.json")" = "PASS exit=0" ] || ALL=1
    return 0
  fi
  # Run 2 starts from NOTHING, as run 1 did: a new mongod on a new dbpath and the PostgreSQL database re-created.
  bash "$LANE" "$R1" "$D" stop dropdbs
  lane "$R2" "$D2" mongod replset source
  seed "$R2" "$D2"
  lane "$R2" "$D2" pgdb ddl load
  arms_up "$R2" "$arm_a"
  lane "$R2" "$D2" compare
  mv "$R2/report-run1.json" "$R2/report-run2.json"; mv "$R2/report-run1.log" "$R2/report-run2.log"
  say "$route run 2: $(verdict "$R2/report-run2.json")"
  arms_down
  cmp "$R1/report-run1.json" "$R2/report-run2.json" > "$OUT/$slug/cmp-run1-run2.txt" 2>&1; local CMP=$?
  printf 'cmp run1/report-run1.json run2/report-run2.json -> exit %s\n' "$CMP" >> "$OUT/$slug/cmp-run1-run2.txt"
  bash "$LANE" "$R2" "$D2" stop dropdbs
  local V1 V2; V1="$(verdict "$R1/report-run1.json")"; V2="$(verdict "$R2/report-run2.json")"
  printf '%s{"route":"%s","run1":"%s","run2":"%s","cmpExit":%s}' "$SEP" "$route" "$V1" "$V2" "$CMP" >> "$VERDICTS"; SEP=","
  [ "$V1" = "PASS exit=0" ] && [ "$V2" = "PASS exit=0" ] && [ "$CMP" -eq 0 ] || ALL=1
}

S=/api/v1/admin/settings
one_route "email-put" "PUT $S/email" "$PIN" "$PIN"
one_route "email-test" "POST $S/email/test" "$PIN" "$PIN"
one_route "templates-post" "POST $S/email-templates" "$PIN" "$PIN"
one_route "templates-preview" "POST $S/email-templates/preview" "$PIN" "$PIN"
one_route "templates-put" "PUT $S/email-templates/:id" "$PIN" "$PIN"
one_route "templates-activate" "POST $S/email-templates/:id/activate" "$PIN" "$PIN"
one_route "templates-restore" "POST $S/email-templates/:id/restore-default" "$PIN" "$PIN"
one_route "templates-delete" "DELETE $S/email-templates/:id" "$PIN" "$PIN"
one_route "sms-put" "PUT $S/sms" "$PIN" "$PIN"
one_route "sms-test" "POST $S/sms/test" "$PIN" "$PIN"
one_route "sms-send-test" "POST $S/sms/send-test" "$PIN" "$PIN"
one_route "whatsapp-put" "PUT $S/whatsapp" "$PIN" "$PIN"
one_route "whatsapp-connect" "POST $S/whatsapp/web/connect" "$PIN" "$PIN"
one_route "whatsapp-disconnect" "POST $S/whatsapp/web/disconnect" "$PIN" "$PIN"
one_route "whatsapp-send-test" "POST $S/whatsapp/send-test" "$PIN" "$PIN"
printf ']\n' >> "$VERDICTS"
cat "$VERDICTS"
exit "$ALL"
