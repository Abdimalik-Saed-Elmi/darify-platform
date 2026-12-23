#!/usr/bin/env bash
# P2-04 (issue #102): prove the mongo-bound-suites gate (reach.mjs) both ways, from the repository
# root AND from a subdirectory, and prove a re-run of --write is byte-identical.
#
#   bash apps/api/scripts/p2/mongo-bound-suites/prove-gate.sh [out.json]
#
# Arms (each plant is applied, checked to have LANDED, judged, then reverted; a planted new file is
# removed and checked gone; an edited file is checked back to its committed blob with git hash-object):
#   clean           the committed tree                                   -> exit 0 from root and from apps/api/src/routes
#   plant-import    a NEW test importing OwnershipController             -> exit 1, named in undecided and addedSincePinned
#   plant-http      a NEW scripts/ test that only names a module path    -> exit 1, named in undecided
#   plant-walk      a NEW test that walks the real admin router          -> exit 1, named in undecided
#   regenerate      --write while plant-import is in place               -> exit 1 (refuses: a reaching file is undecided)
#   plant-joined-path / plant-template-import / plant-joined-source-read / plant-shell-sibling / plant-web-lib
#                   the five kinds the Fable review planted (a path joined from fragments; import(`@/controller/admin/building/${ctl}`);
#                   a source read through path.join fragments; "$HERE/serve-both.sh" + curl .../admin/$SEG; a test in apps/web/lib)
#                                                                        -> exit 1 each, named in undecided
#   plant-vanish-with-entry  b17 deleted AND its decision removed, then --write -> exit 1, named in dropped (judged against origin/main and HEAD)
#   plant-vanish-no-movedTo  b17 deleted, its entry kept without movedTo  -> exit 1, named in vanished
#   plant-pinned-filler      retake-m1c.sh keep-pinned with pinnedHow "x" -> exit 1, badDecisions: no structured pinned
#   plant-stays-own-lane     retake-m1c.sh "stays" with filler           -> exit 1, badDecisions: its own lane m1c mounts the module
#   plant-retire    decisions.json: a unit-level controller test retired -> exit 1, named in badDecisions
#   plant-stale     decisions.json: a decision for a file that reaches nothing -> exit 1, named in staleDecisions
#   plant-backfill  property-backfill.ts imports BuildingController      -> exit 1, problems name the backfill
#   backfill-typecheck-clean  tsc -p tsconfig.backfills.json on the clean tree   -> exit 0
#   plant-backfill-type       a type error appended to property-backfill.ts       -> tsc exit 2, its output names the file
#   plant-mixed-lane          lanes/m2-hrm-branches-module.ts also mounts /hrm (the #121 review's plant)
#                             -> exit 1, problems name "mixed lane m2-hrm-branches-module"; --write -> exit 1 REFUSED
#   rewrite         --write twice on the clean tree                      -> both byte-identical to the committed reach.json
# The verdict of each arm is the gate's EXIT CODE plus the JSON field that names the file.
# Exit 0 = every arm answered as stated; 1 = one did not; 2 = an arm could not be set up.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../../.." && pwd)"
REPO="$(cd "$API/../.." && pwd)"
OUT="${1:-}"
GATE="$HERE/reach.mjs"
DEC="$HERE/decisions.json"
REACH="$HERE/reach.json"
BACKFILL="$API/src/business/core/property/property-backfill.ts"
MLANE="$API/scripts/postgres-boot/lanes/m2-hrm-branches-module.ts"
# #105: UnitTypeCompanyController.ts is deleted (every unit-type route is NestJS's); the import and source-read
# plants were aimed at the unit controller. #108: UnitCompanyController.ts is deleted too (every unit route is
# NestJS's); they are aimed at OwnershipController.ts, a module controller still on Express (Phase 3).
P_IMPORT="$API/src/controller/admin/unit/OwnershipController.p204plant.test.ts"
P_HTTP="$API/scripts/p2/p204plant-http.test.ts"
P_WALK="$API/src/routes/admin/p204plant-walk.test.ts"
P_JOIN="$API/scripts/p2/p204plant-joined.test.ts"
P_TPL="$API/src/business/core/p204plant-template.test.ts"
P_READ="$API/src/architecture/p204plant-read.test.ts"
P_SH="$API/scripts/m2/p204plant-sibling.sh"
P_WEB="$REPO/apps/web/lib/p204plant.test.ts"
TMP="$(mktemp -d)"
trap 'rm -f "$P_IMPORT" "$P_HTTP" "$P_WALK" "$P_JOIN" "$P_TPL" "$P_READ" "$P_SH" "$P_WEB"; rm -rf "$TMP"' EXIT
results=()
bad=0

committed() { [ "$(git -C "$REPO" hash-object "$1")" = "$(git -C "$REPO" rev-parse "HEAD:${1#$REPO/}")" ]; }
for f in "$DEC" "$REACH" "$BACKFILL" "$GATE" "$MLANE"; do committed "$f" || { echo "$f differs from HEAD; prove on a committed tree" >&2; exit 2; }; done
cp "$REACH" "$TMP/reach.pre"
for f in "$P_IMPORT" "$P_HTTP" "$P_WALK" "$P_JOIN" "$P_TPL" "$P_READ" "$P_SH" "$P_WEB"; do [ ! -e "$f" ] || { echo "$f exists before the plant" >&2; exit 2; }; done

run_gate() { # $1 = cwd, rest = args ; prints the exit code, saves the JSON to $TMP/last.json
  local cwd="$1"; shift
  (cd "$cwd" && node "$GATE" "$@") > "$TMP/last.json" 2> "$TMP/last.err"
  echo $?
}
field() { node -e "const j=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.stdout.write(JSON.stringify(j[process.argv[2]]??null))" "$TMP/last.json" "$1"; }
arm() { # name cwd want_exit field want_substring got_exit
  local got_field; got_field="$(field "$4")"
  local ok=1
  [ "$6" = "$3" ] || ok=0
  [ -z "$5" ] || case "$got_field" in *"$5"*) ;; *) ok=0 ;; esac
  [ "$ok" = 1 ] || bad=1
  results+=("{\"arm\":\"$1\",\"cwd\":\"$2\",\"wantExit\":$3,\"gotExit\":$6,\"field\":\"$4\",\"value\":$got_field,\"asStated\":$([ "$ok" = 1 ] && echo true || echo false)}")
  echo "$1 ($2): exit $6 (want $3) $4=$got_field" >&2
}
landed() { [ -e "$1" ] || { echo "plant $1 did not land" >&2; exit 2; }; }

# ---- clean, both cwds ----
for cwd in "$REPO" "$API/src/routes"; do
  rc=$(run_gate "$cwd"); arm clean "${cwd#$REPO}" 0 verdict PASS "$rc"
done

# ---- plant-import: a new test importing a module controller ----
cat > "$P_IMPORT" <<'TS'
import { describe, expect, it } from "vitest";
import * as C from "./OwnershipController";
describe("P2-04 plant", () => { it("reaches the handler", () => { expect(C).toBeTruthy(); }); });
TS
landed "$P_IMPORT"
rc=$(run_gate "$REPO"); arm plant-import "" 1 undecided "OwnershipController.p204plant.test.ts" "$rc"
arm plant-import-added "" 1 addedSincePinned "OwnershipController.p204plant.test.ts" "$rc"
rc=$(run_gate "$API/src/routes"); arm plant-import /apps/api/src/routes 1 undecided "OwnershipController.p204plant.test.ts" "$rc"

# ---- regenerate refuses while a reaching file is undecided ----
rc=$(run_gate "$REPO" --write); arm regenerate "" 1 verdict REFUSED "$rc"
committed "$REACH" || { echo "--write changed reach.json while refusing" >&2; bad=1; }
rm -f "$P_IMPORT"; [ ! -e "$P_IMPORT" ] || exit 2

# ---- plant-http: a new scripts/ test that only names a module route path ----
cat > "$P_HTTP" <<'TS'
import { describe, expect, it } from "vitest";
describe("P2-04 plant", () => { it("calls a module route over HTTP", async () => { const url = `${process.env.BASE}/api/v1/admin/facilities`; expect(url).toContain("facilities"); }); });
TS
landed "$P_HTTP"
rc=$(run_gate "$REPO"); arm plant-http "" 1 undecided "scripts/p2/p204plant-http.test.ts" "$rc"
rm -f "$P_HTTP"; [ ! -e "$P_HTTP" ] || exit 2

# ---- plant-walk: a new test that walks the real admin router ----
cat > "$P_WALK" <<'TS'
import { describe, expect, it } from "vitest";
import { listRoutes } from "@/test-support/express-routes";
import adminRoutes from "@/routes/admin";
describe("P2-04 plant", () => { it("walks every admin route", () => { expect(listRoutes(adminRoutes as never).length).toBeGreaterThan(0); }); });
TS
landed "$P_WALK"
rc=$(run_gate "$REPO"); arm plant-walk "" 1 undecided "src/routes/admin/p204plant-walk.test.ts" "$rc"
rm -f "$P_WALK"; [ ! -e "$P_WALK" ] || exit 2

# ---- the five kinds the Fable review planted and the first measurement missed ----
# (a) an HTTP test whose path is JOINED from fragments
cat > "$P_JOIN" <<'TS'
import { describe, expect, it } from "vitest";
describe("P2-04 plant", () => { it("calls a joined module path", async () => { const url = ["", "api", "v1", "admin", "facilities"].join("/"); const r = await fetch(`http://127.0.0.1:1${url}`).catch(() => null); expect(r).toBeNull(); }); });
TS
landed "$P_JOIN"
rc=$(run_gate "$REPO"); arm plant-joined-path "" 1 undecided "scripts/p2/p204plant-joined.test.ts" "$rc"
rm -f "$P_JOIN"; [ ! -e "$P_JOIN" ] || exit 2
# (b) a template-literal import of a controller directory
cat > "$P_TPL" <<'TS'
import { describe, expect, it } from "vitest";
describe("P2-04 plant", () => { it("loads a controller by name", async () => { const ctl = "BuildingController"; const m = await import(`@/controller/admin/building/${ctl}`); expect(m).toBeTruthy(); }); });
TS
landed "$P_TPL"
rc=$(run_gate "$REPO"); arm plant-template-import "" 1 undecided "src/business/core/p204plant-template.test.ts" "$rc"
rm -f "$P_TPL"; [ ! -e "$P_TPL" ] || exit 2
# (c) a source read through path.join fragments
cat > "$P_READ" <<'TS'
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
describe("P2-04 plant", () => { it("scans a handler's source", () => { const t = fs.readFileSync(path.join(__dirname, "..", "..", "controller", "admin", "unit", "OwnershipController.ts"), "utf8"); expect(t.length).toBeGreaterThan(0); }); });
TS
landed "$P_READ"
rc=$(run_gate "$REPO"); arm plant-joined-source-read "" 1 undecided "src/architecture/p204plant-read.test.ts" "$rc"
rm -f "$P_READ"; [ ! -e "$P_READ" ] || exit 2
# (d) a shell harness calling its sibling by "$HERE/..." and curling a module segment held in a variable
cat > "$P_SH" <<'SH'
#!/usr/bin/env bash
HERE="$(cd "$(dirname "$0")" && pwd)"
"$HERE/serve-both.sh" "$1"
SEG=facilities
curl -s "http://127.0.0.1:4612/api/v1/admin/$SEG"
SH
landed "$P_SH"
rc=$(run_gate "$REPO"); arm plant-shell-sibling "" 1 undecided "scripts/m2/p204plant-sibling.sh" "$rc"
rm -f "$P_SH"; [ ! -e "$P_SH" ] || exit 2
# (e) a web test outside apps/web/harness that calls a module route
cat > "$P_WEB" <<'TS'
import { describe, expect, it } from "vitest";
describe("P2-04 plant", () => { it("calls the API", async () => { const API = "http://127.0.0.1:1"; const r = await fetch(`${API}/api/v1/admin/facilities`).catch(() => null); expect(r).toBeNull(); }); });
TS
landed "$P_WEB"
rc=$(run_gate "$REPO"); arm plant-web-lib "" 1 undecided "../../apps/web/lib/p204plant.test.ts" "$rc"
rm -f "$P_WEB"; [ ! -e "$P_WEB" ] || exit 2

# ---- the decision rules the review found unenforced ----
cp "$DEC" "$TMP/dec.bak"
B17="$API/src/controller/manager/manager-pm-scope.b17.test.ts"
committed "$B17" || exit 2
cp "$B17" "$TMP/b17.bak"
# (f) a decided test deleted together with its entry, then --write: dropped against the base
rm -f "$B17"
node -e "const fs=require('fs');const p=process.argv[1];const j=JSON.parse(fs.readFileSync(p,'utf8'));delete j.files['src/controller/manager/manager-pm-scope.b17.test.ts'];fs.writeFileSync(p,JSON.stringify(j,null,2)+'\n')" "$DEC"
[ ! -e "$B17" ] && ! grep -q 'manager-pm-scope.b17' "$DEC" || { echo "plant-vanish did not land" >&2; exit 2; }
rc=$(run_gate "$REPO" --write); arm plant-vanish-with-entry "" 1 dropped "manager-pm-scope.b17.test.ts: decided at" "$rc"
cp "$TMP/reach.pre" "$REACH" 2>/dev/null || true
# (g) the test deleted, its entry kept without movedTo: vanished
cp "$TMP/dec.bak" "$DEC"
rc=$(run_gate "$REPO"); arm plant-vanish-no-movedTo "" 1 vanished "manager-pm-scope.b17.test.ts: deleted" "$rc"
cp "$TMP/b17.bak" "$B17"; committed "$B17" || { echo "b17 not restored" >&2; exit 2; }
# (h) keep-pinned with an unstructured filler
node -e "const fs=require('fs');const p=process.argv[1];const j=JSON.parse(fs.readFileSync(p,'utf8'));j.files['scripts/m2/retake-m1c.sh']={decision:'keep-pinned',reason:'PLANT: a filler keep-pinned decision text',pinnedHow:'x'};fs.writeFileSync(p,JSON.stringify(j,null,2)+'\n')" "$DEC"
grep -q '"pinnedHow": "x"' "$DEC" || { echo "plant-pinned-filler did not land" >&2; exit 2; }
rc=$(run_gate "$REPO"); arm plant-pinned-filler "" 1 badDecisions "retake-m1c.sh: keep-pinned without a structured" "$rc"
# (i) the module's own lane re-decided "stays" with filler
node -e "const fs=require('fs');const p=process.argv[1];const j=JSON.parse(fs.readFileSync(p,'utf8'));j.files['scripts/m2/retake-m1c.sh']={decision:'stays',reason:'PLANT: filler filler filler filler',whyNotACall:'PLANT: filler filler filler filler'};fs.writeFileSync(p,JSON.stringify(j,null,2)+'\n')" "$DEC"
grep -q 'PLANT: filler' "$DEC" || { echo "plant-stays-own-lane did not land" >&2; exit 2; }
rc=$(run_gate "$REPO"); arm plant-stays-own-lane "" 1 badDecisions "but its own lane(s) m1c mount module routers" "$rc"
cp "$TMP/dec.bak" "$DEC"
committed "$DEC" || { echo "decisions.json not restored" >&2; exit 2; }

# ---- plant-retire: a unit-level controller test retired ----
cp "$DEC" "$TMP/dec.bak"
node -e "const fs=require('fs');const p=process.argv[1];const j=JSON.parse(fs.readFileSync(p,'utf8'));j.files['src/controller/admin/building/BuildingController.photo.test.ts']={decision:'retire',reason:'PLANT: the write comparator covers it, says the plant',coveredBy:'plant'};fs.writeFileSync(p,JSON.stringify(j,null,2)+'\n')" "$DEC"
grep -q '"retire"' "$DEC" || { echo "plant-retire did not land" >&2; exit 2; }
rc=$(run_gate "$REPO"); arm plant-retire "" 1 badDecisions "BuildingController.photo.test.ts: retired" "$rc"
cp "$TMP/dec.bak" "$DEC"

# ---- plant-stale: a decision for a file that reaches nothing ----
node -e "const fs=require('fs');const p=process.argv[1];const j=JSON.parse(fs.readFileSync(p,'utf8'));j.files['src/business/core/basis-points.test.ts']={decision:'move',reason:'PLANT: a decision for a file that reaches nothing'};fs.writeFileSync(p,JSON.stringify(j,null,2)+'\n')" "$DEC"
grep -q 'basis-points.test.ts' "$DEC" || { echo "plant-stale did not land" >&2; exit 2; }
rc=$(run_gate "$REPO"); arm plant-stale "" 1 staleDecisions "src/business/core/basis-points.test.ts" "$rc"
cp "$TMP/dec.bak" "$DEC"
committed "$DEC" || { echo "decisions.json not restored" >&2; exit 2; }

# ---- plant-backfill: a backfill made to reach a handler ----
cp "$BACKFILL" "$TMP/backfill.bak"
printf '%s\n' 'import "@/controller/admin/building/BuildingController"; // P2-04 PLANT' >> "$BACKFILL"
grep -q 'P2-04 PLANT' "$BACKFILL" || { echo "plant-backfill did not land" >&2; exit 2; }
rc=$(run_gate "$REPO"); arm plant-backfill "" 1 problems "property-backfill.ts reaches the handler surface" "$rc"
cp "$TMP/backfill.bak" "$BACKFILL"
committed "$BACKFILL" || { echo "property-backfill.ts not restored" >&2; exit 2; }

# ---- plant-backfill-type: the runners' typecheck (tsconfig.backfills.json) reddens on a type error ----
TSC="$API/node_modules/.bin/tsc"
(cd "$API" && "$TSC" -p scripts/p2/mongo-bound-suites/tsconfig.backfills.json) > "$TMP/tsc.out" 2>&1; rc=$?
echo "{\"verdict\":$([ "$rc" = 0 ] && echo '"PASS"' || echo '"FAIL"')}" > "$TMP/last.json"
arm backfill-typecheck-clean "" 0 verdict PASS "$rc"
printf '%s
' 'export const p204Plant: number = "not a number"; // P2-04 PLANT' >> "$BACKFILL"
grep -q 'P2-04 PLANT' "$BACKFILL" || { echo "plant-backfill-type did not land" >&2; exit 2; }
(cd "$API" && "$TSC" -p scripts/p2/mongo-bound-suites/tsconfig.backfills.json) > "$TMP/tsc.out" 2>&1; rc=$?
grep -q "property-backfill.ts" "$TMP/tsc.out" && named='"property-backfill.ts"' || named=null
echo "{\"verdict\":$([ "$rc" = 0 ] && echo '"PASS"' || echo '"FAIL"'),\"names\":$named}" > "$TMP/last.json"
arm plant-backfill-type "" 2 names "property-backfill.ts" "$rc"
cp "$TMP/backfill.bak" "$BACKFILL"
committed "$BACKFILL" || { echo "property-backfill.ts not restored" >&2; exit 2; }

# ---- plant-mixed-lane: a module lane that also mounts another group's router (#121 review) ----
cp "$MLANE" "$TMP/mlane.bak"
printf '%s\n' 'import p204PlantHrm from "@/routes/admin/hrm/Hrm.Routes"; // P2-04 PLANT' 'export function p204PlantMixed(app: Express): void { app.use("/api/v1/admin/hrm", p204PlantHrm); } // P2-04 PLANT' >> "$MLANE"
[ "$(grep -c 'P2-04 PLANT' "$MLANE")" = 2 ] || { echo "plant-mixed-lane did not land" >&2; exit 2; }
rc=$(run_gate "$REPO"); arm plant-mixed-lane "" 1 problems "mixed lane m2-hrm-branches-module" "$rc"
rc=$(run_gate "$REPO" --write); arm plant-mixed-lane-write "" 1 verdict REFUSED "$rc"
cp "$TMP/mlane.bak" "$MLANE"
committed "$MLANE" || { echo "m2-hrm-branches-module.ts not restored" >&2; exit 2; }
cmp -s "$REACH" "$TMP/reach.pre" || { echo "reach.json moved during plant-mixed-lane" >&2; exit 2; }

# ---- rewrite: --write twice on the clean tree is byte-identical ----
cp "$REACH" "$TMP/reach.bak"
for i in 1 2; do
  rc=$(run_gate "$REPO" --write)
  if [ "$rc" = 0 ] && cmp -s <(tr -d '\r' < "$REACH") <(tr -d '\r' < "$TMP/reach.bak"); then ok=0; else ok=1; fi
  arm "rewrite-$i" "" 0 verdict PASS "$( [ "$ok" = 0 ] && echo 0 || echo 1 )"
done
cp "$TMP/reach.bak" "$REACH"

# ---- clean again ----
rc=$(run_gate "$REPO"); arm clean-after "" 0 verdict PASS "$rc"

json="{\"proof\":\"p2-04-mongo-bound-suites-gate\",\"asStated\":$([ "$bad" = 0 ] && echo true || echo false),\"arms\":[$(IFS=,; echo "${results[*]}")]}"
if [ -n "$OUT" ]; then printf '%s\n' "$json" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(JSON.stringify(JSON.parse(s),null,2)+'\n'))" > "$OUT"; fi
printf '%s\n' "$json"
exit "$bad"
