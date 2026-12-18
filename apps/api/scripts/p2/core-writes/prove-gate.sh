#!/usr/bin/env bash
# P2-01 (issue #99): prove the write-inventory gate both ways, from the repository root AND from a
# subdirectory, and prove a re-run of --write is byte-identical.
#
#   bash apps/api/scripts/p2/core-writes/prove-gate.sh [out.json]
#
# Arms (each plant is applied, checked to have LANDED by its own grep, judged, then reverted and the
# file checked back to its committed blob with git hash-object):
#   clean          the committed tree                            -> exit 0 from root and from apps/api/src/routes
#   plant-add      a POST added to the association router (module) -> exit 1, named in addedSincePinned
#   plant-remove   the association POST / removed               -> exit 1, named in removedSincePinned
#   plant-beside   a POST mounted under /buildings on a router
#                  that is NOT a module router (admin index)     -> exit 1, named in neighboursAdded
#   regenerate     --write while plant-add is in place           -> exit 1 (refuses: the route is unlisted)
#   plant-class    classes.json: O1 relabelled NO, rule left
#                  money-model (the PR #112 review's plant)      -> exit 1, problems name the rule/class clash; --write refuses
#   plant-no-money observations.json: a money column (Unit.monthlyRent) added to what a NO route wrote
#                  (#108: DELETE .../units/:unitId, then #147: PUT /buildings/:buildingId, then #109: POST
#                  /manager/buildings are NestJS's; no NO route is left on Express, so the plant also relabels
#                  H1 NO with rule none - a pair the class/rule check accepts - and aims at its handover route)
#                  -> exit 1, problems say the NO row WRITES MONEY; --write refuses
#   rewrite        --write twice on the clean tree               -> both byte-identical to the committed file
#                  (inventory.json's original bytes are put back afterwards, so a CRLF checkout is left unmodified)
# The verdict of each arm is the gate's EXIT CODE plus the field of its JSON that names the route.
# Exit 0 = every arm answered as stated above; 1 = one did not; 2 = an arm could not be set up.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../../.." && pwd)"
REPO="$(cd "$API/../.." && pwd)"
OUT="${1:-}"
GATE="$HERE/gate.mjs"
# #104: every facility route is served by NestJS and FacilityCompany.Routes.ts is deleted, so the router plants
# were aimed at the unit-type router. #105: every unit-type route is NestJS's too and UnitTypeCompany.Routes.ts is
# deleted, so they were aimed at the unit router. #108: every unit route is NestJS's and UnitCompany.Routes.ts is
# deleted, so they are aimed at the Ownership-under-Unit router (OwnershipUnderUnit.Routes.ts), a module router still
# on Express with a write (POST /units/:unitId/ownerships, class MONEY, Phase 3). #207 (P3 M05): that POST is NestJS's
# too (src/areas/core/ownership-writes), so they are aimed at the association router (Association.Routes.ts), a module
# router still on Express with writes (POST /associations among them).
FAC="$API/src/routes/admin/association/Association.Routes.ts"
IDX="$API/src/routes/admin/index.ts"
CLS="$HERE/classes.json"
OBS="$HERE/observations.json"
INV="$HERE/inventory.json"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
results=()
bad=0

committed() { [ "$(git -C "$REPO" hash-object "$1")" = "$(git -C "$REPO" rev-parse "HEAD:${1#$REPO/}")" ]; }
for f in "$FAC" "$IDX" "$INV" "$CLS" "$OBS"; do committed "$f" || { echo "$f differs from HEAD; prove on a committed tree" >&2; exit 2; }; done

run_gate() { # $1 = cwd, rest = args ; prints exit code, saves JSON to $TMP/last.json
  (cd "$1" && shift && node "$GATE" "$@") > "$TMP/last.json" 2> "$TMP/last.err"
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

# ---- clean, both cwds ----
for cwd in "$REPO" "$API/src/routes"; do
  rc=$(run_gate "$cwd"); arm clean "${cwd#$REPO}" 0 verdict PASS "$rc"
done

# ---- plant-add ----
cp "$FAC" "$TMP/fac.bak"
sed -i 's|^router.post("/", createAssociationHandler);|router.post("/", createAssociationHandler);\nrouter.post("/planted-unlisted-write", createAssociationHandler);|' "$FAC"
grep -q 'planted-unlisted-write' "$FAC" || { cp "$TMP/fac.bak" "$FAC"; echo "plant-add did not land" >&2; exit 2; }
for cwd in "$REPO" "$API/src/routes"; do
  rc=$(run_gate "$cwd"); arm plant-add "${cwd#$REPO}" 1 addedSincePinned "associations/planted-unlisted-write" "$rc"
done
rc=$(run_gate "$REPO" --write); arm regenerate-with-plant "" 1 verdict FAIL "$rc"
committed "$INV" || { bad=1; echo "--write with a plant CHANGED inventory.json" >&2; }
cp "$TMP/fac.bak" "$FAC"; committed "$FAC" || { echo "plant-add did not revert" >&2; exit 2; }

# ---- plant-remove ----
sed -i 's|^router.post("/", createAssociationHandler);|// planted removal|' "$FAC"
grep -q 'planted removal' "$FAC" || { cp "$TMP/fac.bak" "$FAC"; echo "plant-remove did not land" >&2; exit 2; }
for cwd in "$REPO" "$API/src/routes"; do
  rc=$(run_gate "$cwd"); arm plant-remove "${cwd#$REPO}" 1 removedSincePinned "POST /api/v1/admin/associations\"" "$rc"
done
cp "$TMP/fac.bak" "$FAC"; committed "$FAC" || { echo "plant-remove did not revert" >&2; exit 2; }

# ---- plant-beside: a write under /buildings, on a router that is not the module's ----
cp "$IDX" "$TMP/idx.bak"
sed -i 's|^adminRoutes.use("/buildings", buildingCoreRoutes);|adminRoutes.post("/buildings/:buildingId/planted-beside", (_req, res) => { res.status(204).end(); });\nadminRoutes.use("/buildings", buildingCoreRoutes);|' "$IDX"
grep -q 'planted-beside' "$IDX" || { cp "$TMP/idx.bak" "$IDX"; echo "plant-beside did not land" >&2; exit 2; }
for cwd in "$REPO" "$API/src/routes"; do
  rc=$(run_gate "$cwd"); arm plant-beside "${cwd#$REPO}" 1 neighboursAdded "planted-beside" "$rc"
done
cp "$TMP/idx.bak" "$IDX"; committed "$IDX" || { echo "plant-beside did not revert" >&2; exit 2; }

# ---- plant-class: O1 relabelled NO, its evidence rule left at money-model ----
cp "$CLS" "$TMP/cls.bak"
node -e "const f=process.argv[1],fs=require('fs'),j=JSON.parse(fs.readFileSync(f,'utf8'));j.ids.O1.class='NO';fs.writeFileSync(f,JSON.stringify(j,null,2)+String.fromCharCode(10))" "$CLS"
node -e "process.exit(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).ids.O1.class==='NO'?0:1)" "$CLS" || { cp "$TMP/cls.bak" "$CLS"; echo "plant-class did not land" >&2; exit 2; }
for cwd in "$REPO" "$API/src/routes"; do
  rc=$(run_gate "$cwd"); arm plant-class "${cwd#$REPO}" 1 problems "CLASS NO (O1) cannot carry evidence rule money-model" "$rc"
done
rc=$(run_gate "$REPO" --write); arm plant-class-write "" 1 problems "CLASS NO (O1) cannot carry evidence rule money-model" "$rc"
committed "$INV" || { bad=1; echo "--write with plant-class CHANGED inventory.json" >&2; }
cp "$TMP/cls.bak" "$CLS"; committed "$CLS" || { echo "plant-class did not revert" >&2; exit 2; }

# ---- plant-no-money: a NO route observed writing a MONEY-verdict column ----
# #109: the last NO route on Express (POST /manager/buildings) is NestJS's, so H1 is relabelled NO with rule none
# (a pair the class/rule check accepts, so only the WRITES MONEY check can fire) and its observation is planted.
cp "$OBS" "$TMP/obs.bak"
cp "$CLS" "$TMP/cls.bak"
node -e "const f=process.argv[1],fs=require('fs'),j=JSON.parse(fs.readFileSync(f,'utf8'));j.ids.H1.class='NO';j.ids.H1.evidenceRule='none';fs.writeFileSync(f,JSON.stringify(j,null,2)+String.fromCharCode(10))" "$CLS"
node -e "process.exit(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).ids.H1.class==='NO'?0:1)" "$CLS" || { cp "$TMP/cls.bak" "$CLS"; echo "plant-no-money (class) did not land" >&2; exit 2; }
node -e "const f=process.argv[1],fs=require('fs'),j=JSON.parse(fs.readFileSync(f,'utf8'));const o=j.observations['POST /api/v1/admin/units/:unitId/handover'];o.changed.push({model:'Unit',collection:'Unit',inserted:0,deleted:0,modified:1,fieldsWritten:['monthlyRent']});fs.writeFileSync(f,JSON.stringify(j,null,2)+String.fromCharCode(10))" "$OBS"
grep -q '"monthlyRent"' "$OBS" && ! committed "$OBS" || { cp "$TMP/obs.bak" "$OBS"; cp "$TMP/cls.bak" "$CLS"; echo "plant-no-money did not land" >&2; exit 2; }
for cwd in "$REPO" "$API/src/routes"; do
  rc=$(run_gate "$cwd"); arm plant-no-money "${cwd#$REPO}" 1 problems "WRITES MONEY: columns [Unit.monthlyRent]" "$rc"
done
rc=$(run_gate "$REPO" --write); arm plant-no-money-write "" 1 problems "WRITES MONEY: columns [Unit.monthlyRent]" "$rc"
committed "$INV" || { bad=1; echo "--write with plant-no-money CHANGED inventory.json" >&2; }
cp "$TMP/obs.bak" "$OBS"; committed "$OBS" || { echo "plant-no-money did not revert" >&2; exit 2; }
cp "$TMP/cls.bak" "$CLS"; committed "$CLS" || { echo "plant-no-money (class) did not revert" >&2; exit 2; }

# ---- rewrite twice: byte-identical ----
cp "$INV" "$TMP/inv.bak"
for n in 1 2; do
  rc=$(run_gate "$REPO" --write); arm "rewrite-$n" "" 0 verdict WRITTEN "$rc"
  if committed "$INV"; then same=true; else same=false; bad=1; fi
  results+=("{\"arm\":\"rewrite-$n-byte-identical\",\"inventorySha256\":\"$(sha256sum "$INV" | cut -d' ' -f1)\",\"equalsCommittedBlob\":$same}")
done

cp "$TMP/inv.bak" "$INV"   # the checkout's own bytes back (CRLF under core.autocrlf), so git status stays clean
cmp -s "$TMP/inv.bak" "$INV" || { echo "inventory.json bytes not restored" >&2; exit 2; }

# ---- clean again ----
rc=$(run_gate "$API/src/routes"); arm clean-after "/apps/api/src/routes" 0 verdict PASS "$rc"

json="{\"proof\":\"p2-01-core-write-inventory-gate\",\"ref\":\"$(git -C "$REPO" rev-parse HEAD)\",\"allAsStated\":$([ "$bad" = 0 ] && echo true || echo false),\"arms\":[$(IFS=,; echo "${results[*]}")]}"
if [ -n "$OUT" ]; then printf '%s\n' "$json" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(JSON.stringify(JSON.parse(s),null,2)+'\n'))" > "$OUT"; else printf '%s\n' "$json"; fi
exit $bad
