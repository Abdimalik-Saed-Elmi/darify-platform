#!/usr/bin/env bash
# P2-01 (issue #99): prove the write-inventory gate both ways, from the repository root AND from a
# subdirectory, and prove a re-run of --write is byte-identical.
#
#   bash apps/api/scripts/p2/core-writes/prove-gate.sh [out.json]
#
# Arms (each plant is applied, checked to have LANDED by its own grep, judged, then reverted and the
# file checked back to its committed blob with git hash-object):
#   clean          the committed tree                            -> exit 0 from root and from apps/api/src/routes
#   plant-add      a POST added to the facility router (module)  -> exit 1, named in addedSincePinned
#   plant-remove   the facility DELETE registration removed      -> exit 1, named in removedSincePinned
#   plant-beside   a POST mounted under /buildings on a router
#                  that is NOT a module router (admin index)     -> exit 1, named in neighboursAdded
#   regenerate     --write while plant-add is in place           -> exit 1 (refuses: the route is unlisted)
#   rewrite        --write twice on the clean tree               -> both byte-identical to the committed file
# The verdict of each arm is the gate's EXIT CODE plus the field of its JSON that names the route.
# Exit 0 = every arm answered as stated above; 1 = one did not; 2 = an arm could not be set up.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../../.." && pwd)"
REPO="$(cd "$API/../.." && pwd)"
OUT="${1:-}"
GATE="$HERE/gate.mjs"
FAC="$API/src/routes/admin/facility/FacilityCompany.Routes.ts"
IDX="$API/src/routes/admin/index.ts"
INV="$HERE/inventory.json"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
results=()
bad=0

committed() { [ "$(git -C "$REPO" hash-object "$1")" = "$(git -C "$REPO" rev-parse "HEAD:${1#$REPO/}")" ]; }
for f in "$FAC" "$IDX" "$INV"; do committed "$f" || { echo "$f differs from HEAD; prove on a committed tree" >&2; exit 2; }; done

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
sed -i 's|^router.post("/", createCompanyFacility);|router.post("/", createCompanyFacility);\nrouter.post("/planted-unlisted-write", createCompanyFacility);|' "$FAC"
grep -q 'planted-unlisted-write' "$FAC" || { cp "$TMP/fac.bak" "$FAC"; echo "plant-add did not land" >&2; exit 2; }
for cwd in "$REPO" "$API/src/routes"; do
  rc=$(run_gate "$cwd"); arm plant-add "${cwd#$REPO}" 1 addedSincePinned "facilities/planted-unlisted-write" "$rc"
done
rc=$(run_gate "$REPO" --write); arm regenerate-with-plant "" 1 verdict FAIL "$rc"
committed "$INV" || { bad=1; echo "--write with a plant CHANGED inventory.json" >&2; }
cp "$TMP/fac.bak" "$FAC"; committed "$FAC" || { echo "plant-add did not revert" >&2; exit 2; }

# ---- plant-remove ----
sed -i 's|^router.delete("/:facilityId", deleteCompanyFacility);|// planted removal|' "$FAC"
grep -q 'planted removal' "$FAC" || { cp "$TMP/fac.bak" "$FAC"; echo "plant-remove did not land" >&2; exit 2; }
for cwd in "$REPO" "$API/src/routes"; do
  rc=$(run_gate "$cwd"); arm plant-remove "${cwd#$REPO}" 1 removedSincePinned "DELETE /api/v1/admin/facilities/:facilityId" "$rc"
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

# ---- rewrite twice: byte-identical ----
for n in 1 2; do
  rc=$(run_gate "$REPO" --write); arm "rewrite-$n" "" 0 verdict WRITTEN "$rc"
  if committed "$INV"; then same=true; else same=false; bad=1; fi
  results+=("{\"arm\":\"rewrite-$n-byte-identical\",\"inventorySha256\":\"$(sha256sum "$INV" | cut -d' ' -f1)\",\"equalsCommittedBlob\":$same}")
done

# ---- clean again ----
rc=$(run_gate "$API/src/routes"); arm clean-after "/apps/api/src/routes" 0 verdict PASS "$rc"

json="{\"proof\":\"p2-01-core-write-inventory-gate\",\"ref\":\"$(git -C "$REPO" rev-parse HEAD)\",\"allAsStated\":$([ "$bad" = 0 ] && echo true || echo false),\"arms\":[$(IFS=,; echo "${results[*]}")]}"
if [ -n "$OUT" ]; then printf '%s\n' "$json" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(JSON.stringify(JSON.parse(s),null,2)+'\n'))" > "$OUT"; else printf '%s\n' "$json"; fi
exit $bad
