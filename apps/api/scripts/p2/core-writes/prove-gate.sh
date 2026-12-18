#!/usr/bin/env bash
# P2-01 (issue #99): prove the write-inventory gate both ways, from the repository root AND from a
# subdirectory, and prove a re-run of --write is byte-identical.
#
#   bash apps/api/scripts/p2/core-writes/prove-gate.sh [out.json]
#
# Arms (each plant is applied, checked to have LANDED by its own grep, judged, then reverted and the
# file checked back to its committed - or seeded - bytes):
#  On the committed tree:
#   clean          the committed tree                            -> exit 0 from root and from apps/api/src/routes
#   plant-add      a POST added to the Ownership-under-Unit router (module)
#                                                                -> exit 1, named in addedSincePinned
#   regenerate     --write while plant-add is in place           -> exit 1 (refuses: the route is unlisted)
#   plant-carved   a carved-out write (POST /associations) removed -> exit 1, problems name the stale carve-out
#   plant-beside   a POST mounted under /buildings on a router
#                  that is NOT a module router (admin index)     -> exit 1, named in neighboursAdded
#   rewrite        --write twice on the clean tree               -> both byte-identical to the committed file
#                  (inventory.json's original bytes are put back afterwards, so a CRLF checkout is left unmodified)
#  On a SEEDED tree (#207, P3 M05: NestJS serves the module's last listed write, so the committed inventory has no
#  row left for these to bite on). The seed registers POST /units/:unitId/ownerships again on both mounts, lists it as
#  O1 in classes.json and in route-inventory.json, and leaves observations.json's own observation of it as committed:
#   seed           --write, then a plain run                     -> WRITTEN, then PASS from both cwds (a true baseline)
#   plant-remove   the seeded POST removed                       -> exit 1, named in removedSincePinned
#   plant-class    classes.json: O1 relabelled NO, rule left
#                  money-model (the PR #112 review's plant)      -> exit 1, problems name the rule/class clash; --write refuses
#   plant-no-money observations.json: the seeded POST is observed writing ONE money column (Unit.monthlyRent) and
#                  nothing else, while O1 is relabelled NO with rule none - a pair the class/rule check accepts
#                                                                -> exit 1, problems say the NO row WRITES MONEY; --write refuses
#  Then the seed is taken out and the committed tree answers PASS again.
# The verdict of each arm is the gate's EXIT CODE plus the field of its JSON that names the route.
# Exit 0 = every arm answered as stated above; 1 = one did not; 2 = an arm could not be set up.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
API="$(cd "$HERE/../../.." && pwd)"
REPO="$(cd "$API/../.." && pwd)"
OUT="${1:-}"
GATE="$HERE/gate.mjs"
# #104, #105, #108: the router plants followed the module's writes from router to router as NestJS took each one.
# #207 (P3 M05): the last one is NestJS's too. The Ownership-under-Unit router stays a module router with its GET, so
# plant-add still aims at it, and the arms that need a LISTED write run on the seed described above.
FAC="$API/src/routes/admin/unit/OwnershipUnderUnit.Routes.ts"
ASC="$API/src/routes/admin/association/Association.Routes.ts"
IDX="$API/src/routes/admin/index.ts"
CLS="$HERE/classes.json"
OBS="$HERE/observations.json"
INV="$HERE/inventory.json"
M2I="$API/scripts/m2/route-inventory.json"
FILES=("$FAC" "$ASC" "$IDX" "$CLS" "$OBS" "$INV" "$M2I")
TMP="$(mktemp -d)"
results=()
bad=0

committed() { [ "$(git -C "$REPO" hash-object "$1")" = "$(git -C "$REPO" rev-parse "HEAD:${1#$REPO/}")" ]; }
for f in "${FILES[@]}"; do committed "$f" || { echo "$f differs from HEAD; prove on a committed tree" >&2; rm -rf "$TMP"; exit 2; }; done

# The checkout's own bytes, put back on every way out (CRLF under core.autocrlf stays CRLF).
mkdir "$TMP/own" "$TMP/seed"
keep() { local i; for i in "${!FILES[@]}"; do cp "${FILES[$i]}" "$TMP/$1/$i" || exit 2; done; }
put_back() { local i; for i in "${!FILES[@]}"; do cmp -s "$TMP/$1/$i" "${FILES[$i]}" || cp "$TMP/$1/$i" "${FILES[$i]}"; done; }
same_as() { local i; for i in "${!FILES[@]}"; do cmp -s "$TMP/$1/$i" "${FILES[$i]}" || { echo "${FILES[$i]} is not its $1 bytes" >&2; return 1; }; done; }
keep own
trap 'put_back own; rm -rf "$TMP"' EXIT
edit() { # $1 = JSON file, $2 = statement(s) on j
  node -e "const f=process.argv[1],fs=require('fs'),j=JSON.parse(fs.readFileSync(f,'utf8'));$2;fs.writeFileSync(f,JSON.stringify(j,null,2)+String.fromCharCode(10))" "$1"
}
holds() { node -e "const j=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.exit(($2)?0:1)" "$1"; }
landed() { "${@:2}" || { echo "$1 did not land" >&2; exit 2; }; }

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
sed -i 's|^router.get("/", listOwnershipsForUnit);|&\nrouter.post("/planted-unlisted-write", listOwnershipsForUnit);|' "$FAC"
landed plant-add grep -q '^router.post("/planted-unlisted-write"' "$FAC"
for cwd in "$REPO" "$API/src/routes"; do
  rc=$(run_gate "$cwd"); arm plant-add "${cwd#$REPO}" 1 addedSincePinned "ownerships/planted-unlisted-write" "$rc"
done
rc=$(run_gate "$REPO" --write); arm regenerate-with-plant "" 1 verdict FAIL "$rc"
committed "$INV" || { bad=1; echo "--write with a plant CHANGED inventory.json" >&2; }
put_back own; same_as own || exit 2

# ---- plant-carved: a carved-out write goes; its carve-out must not outlive it in silence ----
sed -i 's|^router.post("/", createAssociationHandler);|// planted removal|' "$ASC"
landed plant-carved grep -q '^// planted removal' "$ASC"
rc=$(run_gate "$REPO"); arm plant-carved "" 1 problems "carve-out(s) that match no registration: POST /api/v1/admin/associations" "$rc"
put_back own; same_as own || exit 2

# ---- plant-beside: a write under /buildings, on a router that is not the module's ----
sed -i 's|^adminRoutes.use("/buildings", buildingCoreRoutes);|adminRoutes.post("/buildings/:buildingId/planted-beside", (_req, res) => { res.status(204).end(); });\nadminRoutes.use("/buildings", buildingCoreRoutes);|' "$IDX"
grep -q 'planted-beside' "$IDX" || { echo "plant-beside did not land" >&2; exit 2; }
for cwd in "$REPO" "$API/src/routes"; do
  rc=$(run_gate "$cwd"); arm plant-beside "${cwd#$REPO}" 1 neighboursAdded "planted-beside" "$rc"
done
put_back own; same_as own || exit 2

# ---- rewrite twice: byte-identical ----
for n in 1 2; do
  rc=$(run_gate "$REPO" --write); arm "rewrite-$n" "" 0 verdict WRITTEN "$rc"
  if committed "$INV"; then same=true; else same=false; bad=1; fi
  results+=("{\"arm\":\"rewrite-$n-byte-identical\",\"inventorySha256\":\"$(sha256sum "$INV" | cut -d' ' -f1)\",\"equalsCommittedBlob\":$same}")
done


put_back own; same_as own || exit 2

# ---- seed: one LISTED write, on both mounts ----
SEEDED='["POST /api/v1/admin/units/:unitId/ownerships","POST /api/v1/manager/units/:unitId/ownerships"]'
sed -i 's|^router.get("/", listOwnershipsForUnit);|&\nrouter.post("/", listOwnershipsForUnit); // seeded|' "$FAC"
landed "seed (router)" grep -q '^router.post("/", listOwnershipsForUnit); // seeded' "$FAC"
edit "$CLS" "for(const k of $SEEDED)j.routes[k]='O1'"
landed "seed (class)" holds "$CLS" "$SEEDED.every(k=>j.routes[k]==='O1')"
edit "$M2I" "j.writesExcluded.push(...$SEEDED)"
landed "seed (route inventory)" holds "$M2I" "$SEEDED.every(k=>j.writesExcluded.includes(k))"
rc=$(run_gate "$REPO" --write); arm seed-write "" 0 verdict WRITTEN "$rc"
landed "seed (inventory)" holds "$INV" "JSON.stringify(j.routes.map(r=>r.key).sort())===JSON.stringify($SEEDED)"
for cwd in "$REPO" "$API/src/routes"; do
  rc=$(run_gate "$cwd"); arm seed-clean "${cwd#$REPO}" 0 verdict PASS "$rc"
done
keep seed

# ---- plant-remove ----
sed -i 's|^router.post("/", listOwnershipsForUnit); // seeded|// planted removal|' "$FAC"
landed plant-remove grep -q '^// planted removal' "$FAC"
for cwd in "$REPO" "$API/src/routes"; do
  rc=$(run_gate "$cwd"); arm plant-remove "${cwd#$REPO}" 1 removedSincePinned "POST /api/v1/admin/units/:unitId/ownerships" "$rc"
done
put_back seed; same_as seed || exit 2

# ---- plant-class: O1 relabelled NO, its evidence rule left at money-model ----
edit "$CLS" "j.ids.O1.class='NO'"
landed plant-class holds "$CLS" "j.ids.O1.class==='NO'&&j.ids.O1.evidenceRule==='money-model'"
for cwd in "$REPO" "$API/src/routes"; do
  rc=$(run_gate "$cwd"); arm plant-class "${cwd#$REPO}" 1 problems "CLASS NO (O1) cannot carry evidence rule money-model" "$rc"
done
rc=$(run_gate "$REPO" --write); arm plant-class-write "" 1 problems "CLASS NO (O1) cannot carry evidence rule money-model" "$rc"
cmp -s "$TMP/seed/5" "$INV" || { bad=1; echo "--write with plant-class CHANGED inventory.json" >&2; }
put_back seed; same_as seed || exit 2

# ---- plant-no-money: a NO route observed writing a MONEY-verdict column, and nothing else ----
edit "$CLS" "j.ids.O1.class='NO';j.ids.O1.evidenceRule='none'"
landed "plant-no-money (class)" holds "$CLS" "j.ids.O1.class==='NO'&&j.ids.O1.evidenceRule==='none'"
edit "$OBS" "for(const k of $SEEDED)j.observations[k].changed=[{model:'Unit',collection:'Unit',inserted:0,deleted:0,modified:1,fieldsWritten:['monthlyRent']}]"
landed plant-no-money holds "$OBS" "$SEEDED.every(k=>j.observations[k].changed.length===1&&j.observations[k].changed[0].fieldsWritten[0]==='monthlyRent')"
for cwd in "$REPO" "$API/src/routes"; do
  rc=$(run_gate "$cwd"); arm plant-no-money "${cwd#$REPO}" 1 problems "WRITES MONEY: columns [Unit.monthlyRent]" "$rc"
done
rc=$(run_gate "$REPO" --write); arm plant-no-money-write "" 1 problems "WRITES MONEY: columns [Unit.monthlyRent]" "$rc"
cmp -s "$TMP/seed/5" "$INV" || { bad=1; echo "--write with plant-no-money CHANGED inventory.json" >&2; }

# ---- the seed out, every file back to its own bytes ----
put_back own; same_as own || exit 2
for f in "${FILES[@]}"; do committed "$f" || { echo "$f did not revert" >&2; exit 2; }; done

# ---- clean again ----
rc=$(run_gate "$API/src/routes"); arm clean-after "/apps/api/src/routes" 0 verdict PASS "$rc"

json="{\"proof\":\"p2-01-core-write-inventory-gate\",\"ref\":\"$(git -C "$REPO" rev-parse HEAD)\",\"allAsStated\":$([ "$bad" = 0 ] && echo true || echo false),\"arms\":[$(IFS=,; echo "${results[*]}")]}"
if [ -n "$OUT" ]; then printf '%s\n' "$json" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(JSON.stringify(JSON.parse(s),null,2)+'\n'))" > "$OUT"; else printf '%s\n' "$json"; fi
exit $bad
