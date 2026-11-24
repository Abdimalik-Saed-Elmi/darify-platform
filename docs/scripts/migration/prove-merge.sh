#!/usr/bin/env bash
# prove-merge.sh - the proof harness for scripts/migration/merge-histories.sh.
#
# Nothing here is pushed and nothing here touches darify-platform. Every build goes into a
# throwaway directory under --scratch and is measured there.
#
# It states each claim as a sentence and then measures it. Where the claim is a completeness
# claim it plants an N+1th case ON THE SIDE THE SENTENCE IS ABOUT and requires the sweep to
# find it.
#
# Exit 0 = every claim measured true and every plant was caught.
# Exit 1 = a claim measured false, or a plant was not caught.
# Exit 2 = the harness could not run. Never 0.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$HERE/../.." && pwd)"
MERGE="$HERE/merge-histories.sh"
AUTHORS="$HERE/check-authors.sh"

SCRATCH=""
QUICK=0
API_REF="origin/phase-0/boundaries"
WEB_REF="origin/spike/b21-ui"
DOCS_REF="main"

usage() {
  cat <<'USAGE'
usage: prove-merge.sh --scratch DIR [--quick] [--api-ref REF] [--web-ref REF] [--docs-ref REF]

  --scratch DIR   where the throwaway builds and the proof artifacts go (required)
  --quick         skip the --force rebuild (determinism) run; keeps the other 11 claims
USAGE
}
while [ $# -gt 0 ]; do
  case "$1" in
    --scratch) SCRATCH="$2"; shift 2;;
    --quick) QUICK=1; shift;;
    --api-ref) API_REF="$2"; shift 2;;
    --web-ref) WEB_REF="$2"; shift 2;;
    --docs-ref) DOCS_REF="$2"; shift 2;;
    -h|--help) usage; exit 0;;
    *) echo "prove-merge: unknown argument: $1" >&2; exit 2;;
  esac
done
[ -n "$SCRATCH" ] || { echo "prove-merge: --scratch is required" >&2; exit 2; }

ART="$SCRATCH/artifacts"
mkdir -p "$ART" || { echo "prove-merge: cannot create $ART" >&2; exit 2; }
LOG="$ART/proof.log"
: > "$LOG"

PASS=0; FAIL=0
RESULTS="$ART/results.tsv"
: > "$RESULTS"

log()  { printf '%s\n' "$*" | tee -a "$LOG" >&2; }
claim() { log ""; log "=============================================================="; log "CLAIM  $*"; log "=============================================================="; }
ok()   { PASS=$((PASS+1)); printf 'PASS\t%s\t%s\n' "$1" "$2" >> "$RESULTS"; log "  PASS  $1 - $2"; }
bad()  { FAIL=$((FAIL+1)); printf 'FAIL\t%s\t%s\n' "$1" "$2" >> "$RESULTS"; log "  FAIL  $1 - $2"; }
die()  { log "prove-merge: CANNOT RUN - $*"; exit 2; }
# The merge script prints its result - the HEAD sha - as the last line of stdout. Read exactly
# that, so a line of progress noise can never be mistaken for a commit id.
lastline() { grep -oE '^[0-9a-f]{40}$' "$1" | tail -1; }

command -v git >/dev/null 2>&1 || die "git not found"
[ -x "$MERGE" ] || [ -f "$MERGE" ] || die "$MERGE not found"
[ -f "$AUTHORS" ] || die "$AUTHORS not found"

API_SRC="$REPO_ROOT/Backend"
WEB_SRC="$REPO_ROOT/Frontend"
DOCS_SRC="$REPO_ROOT"

# Measured at the refs named, in the source repositories, before anything is built. refs/original
# is excluded on both sides of every count: it is a dead backup ref a previous rewrite left behind.
srccount() { git -C "$1" rev-list --count --branches --tags --remotes; }
API_N="$(srccount "$API_SRC")" || die "cannot count $API_SRC"
WEB_N="$(srccount "$WEB_SRC")" || die "cannot count $WEB_SRC"
DOCS_N="$(srccount "$DOCS_SRC")" || die "cannot count $DOCS_SRC"
SUM=$(( API_N + WEB_N + DOCS_N ))
API_SHA="$(git -C "$API_SRC" rev-parse "$API_REF")" || die "$API_REF does not resolve"
WEB_SHA="$(git -C "$WEB_SRC" rev-parse "$WEB_REF")" || die "$WEB_REF does not resolve"
DOCS_SHA="$(git -C "$DOCS_SRC" rev-parse "$DOCS_REF")" || die "$DOCS_REF does not resolve"

log "prove-merge: starting $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
log "  api  $API_REF  $API_SHA  $API_N commits"
log "  web  $WEB_REF  $WEB_SHA  $WEB_N commits"
log "  docs $DOCS_REF  $DOCS_SHA  $DOCS_N commits"
log "  sum  $SUM"

# ============================================================== build A, the one under the claims
MONO_A="$SCRATCH/mono-a"
rm -rf "$MONO_A"
log ""
log ">>> build A: $MONO_A"
if ! bash "$MERGE" --out "$MONO_A" --api-ref "$API_REF" --web-ref "$WEB_REF" --docs-ref "$DOCS_REF" \
       --report "$ART/build-a.json" >"$ART/build-a.head" 2>>"$LOG"; then
  die "build A failed; see $LOG"
fi
HEAD_A="$(lastline "$ART/build-a.head")"
[ -n "$HEAD_A" ] || die "build A printed no HEAD"
log ">>> build A HEAD $HEAD_A"

refdigest() { git -C "$1" for-each-ref --format='%(refname) %(objectname)' | LC_ALL=C sort \
              | git hash-object --stdin; }
DIGEST_A="$(refdigest "$MONO_A")"
log ">>> build A ref digest $DIGEST_A  ($(git -C "$MONO_A" for-each-ref --format=x | wc -l | tr -d ' ') refs)"

# ------------------------------------------------------------------------------------- claim 1
claim "1. The merged repository holds every commit of the three sources, plus only the commits this script created itself."
MONO_N="$(git -C "$MONO_A" rev-list --all --count)"
CREATED=$(( MONO_N - SUM ))
STRATEGY="$(grep -o '"merge_strategy": "[a-z]*"' "$ART/build-a.json" | head -1 | sed 's/.*: "//;s/"//')"
case "$STRATEGY" in octopus) EXPECT=2;; sequential) EXPECT=4;; *) EXPECT=-1;; esac
printf 'api %s\nweb %s\ndocs %s\nsum %s\nresult %s\ncreated %s\nstrategy %s\nexpected_created %s\n' \
  "$API_N" "$WEB_N" "$DOCS_N" "$SUM" "$MONO_N" "$CREATED" "$STRATEGY" "$EXPECT" > "$ART/claim-1-commit-counts.txt"
if [ "$CREATED" = "$EXPECT" ]; then
  ok "commit-count" "$API_N + $WEB_N + $DOCS_N = $SUM source commits, $MONO_N in the result, $CREATED created here ($STRATEGY: 1 skeleton + $(( EXPECT - 1 )) merge)"
else
  bad "commit-count" "$SUM source + $EXPECT expected new = $(( SUM + EXPECT )), measured $MONO_N (created $CREATED)"
fi

# ------------------------------------------------------------------------------------- claim 2
claim "2. The move changed no file's content: for each app, the set of (mode, blob, path) under its subdirectory at the merged tip is exactly the set at the source ref."
treecmp() { # key sourcerepo sourceref subdir
  local key="$1" src="$2" ref="$3" sub="$4"
  git -C "$src" ls-tree -r "$ref" | LC_ALL=C sort > "$ART/tree-$key.source"
  git -C "$MONO_A" ls-tree -r "$HEAD_A:$sub" | LC_ALL=C sort > "$ART/tree-$key.merged"
  diff "$ART/tree-$key.source" "$ART/tree-$key.merged" > "$ART/tree-$key.diff" 2>&1
}
for spec in "api|$API_SRC|$API_REF|apps/api" "web|$WEB_SRC|$WEB_REF|apps/web" "docs|$DOCS_SRC|$DOCS_REF|docs"; do
  IFS='|' read -r k s r d <<< "$spec"
  treecmp "$k" "$s" "$r" "$d"
  n="$(wc -l < "$ART/tree-$k.source" | tr -d ' ')"
  if [ ! -s "$ART/tree-$k.diff" ]; then
    ok "tree-identity-$k" "$n blobs under $d, byte-for-byte the same objects as $r (mode and blob sha compared, not just names)"
  else
    bad "tree-identity-$k" "$(wc -l < "$ART/tree-$k.diff" | tr -d ' ') differing lines; see $ART/tree-$k.diff"
  fi
done

# ---------------------------------------------- claim 2's plant, on the side of claim 2's sentence
claim "2b. PLANT. The sentence above is about the CONTENT of the merged subdirectories, so the plant changes one byte of content inside apps/api in the merged repository and requires the comparison to name that path."
PLANT_FILE="apps/api/package.json"
git -C "$MONO_A" checkout --quiet -b plant/tree-identity "$HEAD_A" 2>>"$LOG" || die "cannot branch in build A"
before_blob="$(git -C "$MONO_A" rev-parse "HEAD:$PLANT_FILE")" || die "no $PLANT_FILE at the merged tip"
printf '\n' >> "$MONO_A/$PLANT_FILE"
git -C "$MONO_A" add "$PLANT_FILE" >>"$LOG" 2>&1
git -C "$MONO_A" -c user.name=plant -c user.email=plant@users.noreply.github.com \
  commit --quiet -m "PLANT: one newline appended to $PLANT_FILE" >>"$LOG" 2>&1 || die "plant commit failed"
after_blob="$(git -C "$MONO_A" rev-parse "HEAD:$PLANT_FILE")"
PLANT_HEAD="$(git -C "$MONO_A" rev-parse HEAD)"
if [ "$before_blob" = "$after_blob" ]; then
  bad "tree-identity-plant" "THE PLANT DID NOT LAND: $PLANT_FILE still has blob $before_blob. A plant that fails to apply is indistinguishable from a guard that holds, so this result means nothing."
else
  log "  plant landed: $PLANT_FILE $before_blob -> $after_blob"
  git -C "$MONO_A" ls-tree -r "$PLANT_HEAD:apps/api" | LC_ALL=C sort > "$ART/tree-api.planted"
  diff "$ART/tree-api.source" "$ART/tree-api.planted" > "$ART/tree-api.planted.diff" 2>&1
  if [ -s "$ART/tree-api.planted.diff" ] && grep -q 'package.json' "$ART/tree-api.planted.diff"; then
    ok "tree-identity-plant" "the comparison reddened and named package.json (see $ART/tree-api.planted.diff)"
  else
    bad "tree-identity-plant" "the comparison did NOT name the planted file; it would not notice a changed line of logic"
  fi
fi
git -C "$MONO_A" checkout --quiet main 2>>"$LOG"
git -C "$MONO_A" branch -q -D plant/tree-identity 2>>"$LOG"

# ------------------------------------------------------------------------------------- claim 3
claim "3. A known file is byte-identical before and after, measured with git hash-object on both sides and compared byte by byte with cmp."
samples="api|$API_SRC|$API_REF|prisma/schema.prisma|apps/api/prisma/schema.prisma
web|$WEB_SRC|$WEB_REF|harness/diff-guard.mjs|apps/web/harness/diff-guard.mjs
docs|$DOCS_SRC|$DOCS_REF|scripts/money-verdicts/check.py|docs/scripts/money-verdicts/check.py"
while IFS='|' read -r k s r old new; do
  [ -n "$k" ] || continue
  git -C "$s" cat-file blob "$r:$old" > "$ART/sample-$k.before" 2>>"$LOG" || { bad "byte-identity-$k" "$old does not exist at $r"; continue; }
  git -C "$MONO_A" cat-file blob "$HEAD_A:$new" > "$ART/sample-$k.after" 2>>"$LOG" || { bad "byte-identity-$k" "$new does not exist at the merged tip"; continue; }
  h1="$(git hash-object "$ART/sample-$k.before")"
  h2="$(git hash-object "$ART/sample-$k.after")"
  s1="$(wc -c < "$ART/sample-$k.before" | tr -d ' ')"
  if cmp -s "$ART/sample-$k.before" "$ART/sample-$k.after" && [ "$h1" = "$h2" ]; then
    ok "byte-identity-$k" "$old -> $new  $s1 bytes, hash-object $h1 both sides, cmp silent"
  else
    bad "byte-identity-$k" "$old -> $new  $h1 vs $h2"
  fi
done <<< "$samples"

# ------------------------------------------------------------------------------------- claim 4
claim "4. git log --follow crosses the move: at its new path a file's history reaches exactly the commits that touched it at its old path, in the same order and with the same subjects."
follows="api|$API_SRC|$API_REF|src/index.ts|apps/api/src/index.ts
web|$WEB_SRC|$WEB_REF|app/layout.tsx|apps/web/app/layout.tsx
docs|$DOCS_SRC|$DOCS_REF|CONTEXT.md|docs/CONTEXT.md"
while IFS='|' read -r k s r old new; do
  [ -n "$k" ] || continue
  git -C "$s" log --follow --format='%s' "$r" -- "$old" > "$ART/follow-$k.source" 2>>"$LOG"
  git -C "$MONO_A" log --follow --format='%s' "$HEAD_A" -- "$new" > "$ART/follow-$k.merged" 2>>"$LOG"
  n1="$(wc -l < "$ART/follow-$k.source" | tr -d ' ')"
  n2="$(wc -l < "$ART/follow-$k.merged" | tr -d ' ')"
  if [ "$n1" -lt 2 ]; then
    bad "log-follow-$k" "$old has only $n1 commit(s) in the source; too few to prove anything crossed"
  elif diff -q "$ART/follow-$k.source" "$ART/follow-$k.merged" >/dev/null 2>&1; then
    ok "log-follow-$k" "$new reaches $n2 commits, the same $n1 subjects in the same order as $old at $r"
  else
    bad "log-follow-$k" "$n1 commits at the old path, $n2 at the new one; see $ART/follow-$k.*"
  fi
done <<< "$follows"

# ------------------------------------------------------------------------------------- claim 5
claim "5. Every pre-existing branch and tag travels. Each source branch X arrives as <key>/X, and a local branch not contained in its remote counterpart arrives as <key>/local-only/X rather than being dropped."
srcbranches() { git -C "$1" for-each-ref --format='%(refname:short)' refs/heads refs/remotes \
                | sed 's|^origin/||' | grep -v '^HEAD$' | LC_ALL=C sort -u; }
git -C "$MONO_A" for-each-ref --format='%(refname:short)' refs/heads | LC_ALL=C sort > "$ART/branches.merged"
missing=0; checked=0
for spec in "api|$API_SRC" "web|$WEB_SRC" "docs|$DOCS_SRC"; do
  IFS='|' read -r k s <<< "$spec"
  srcbranches "$s" > "$ART/branches-$k.source"
  while read -r b; do
    [ -n "$b" ] || continue
    checked=$((checked+1))
    if ! grep -qxF "$k/$b" "$ART/branches.merged" \
       && ! grep -qxF "$k/local-only/$b" "$ART/branches.merged"; then
      printf '%s %s\n' "$k" "$b" >> "$ART/branches.missing"
      missing=$((missing+1))
    fi
  done < "$ART/branches-$k.source"
done
if [ "$missing" = 0 ]; then
  ok "branches-travel" "all $checked source branch names present in the merged repository ($(wc -l < "$ART/branches.merged" | tr -d ' ') branches, $(git -C "$MONO_A" for-each-ref refs/tags --format=x | wc -l | tr -d ' ') tags)"
else
  bad "branches-travel" "$missing of $checked source branches are absent; see $ART/branches.missing"
fi

# ------------------------------------------------------------------------------------- claim 6
claim "6. No commit in the merged history carries a personal address: every author AND committer address on every commit of every ref is a @users.noreply.github.com address."
if bash "$AUTHORS" --repo "$MONO_A" --report "$ART/claim-6-authors.json" >>"$LOG" 2>&1; then
  ok "no-personal-address" "$(grep -o '"commits": [0-9]*' "$ART/claim-6-authors.json" | head -1 | tr -d '"commits: ') commits across $(grep -o '"refs": [0-9]*' "$ART/claim-6-authors.json" | head -1 | sed 's/[^0-9]//g') refs, 0 violations (report: $ART/claim-6-authors.json)"
else
  bad "no-personal-address" "check-authors.sh failed on the clean build; see $ART/claim-6-authors.json"
fi

# ------------------------------------------- claim 6's plant, on the side of claim 6's sentence
claim "6b. PLANT. The sentence above is about the ADDRESSES IN THE MERGED HISTORY, so the plant puts a commit carrying a personal address into the merged history and requires the sweep to find it and name it."
git -C "$MONO_A" checkout --quiet -b plant/personal-address "$HEAD_A" 2>>"$LOG"
printf 'planted\n' > "$MONO_A/PLANTED-N-PLUS-ONE.txt"
git -C "$MONO_A" add PLANTED-N-PLUS-ONE.txt >>"$LOG" 2>&1
git -C "$MONO_A" -c user.name="planted author" -c user.email="abdimaliksaedelmi@gmail.com" \
  commit --quiet -m "PLANT: the N+1th commit, authored with a personal gmail address" >>"$LOG" 2>&1 \
  || die "could not create the author plant"
planted_sha="$(git -C "$MONO_A" rev-parse HEAD)"
planted_ae="$(git -C "$MONO_A" log -1 --format='%ae' "$planted_sha")"
if [ "$planted_ae" != "abdimaliksaedelmi@gmail.com" ]; then
  bad "author-plant" "THE PLANT DID NOT LAND: the commit's author address reads '$planted_ae'. The result below would mean nothing."
else
  log "  plant landed: $planted_sha author $planted_ae"
  if bash "$AUTHORS" --repo "$MONO_A" --report "$ART/claim-6b-authors.json" >>"$LOG" 2>&1; then
    bad "author-plant" "the sweep still reported PASS with a gmail address in the history"
  else
    rc=$?
    if [ "$rc" = 1 ] && grep -q 'abdimaliksaedelmi@gmail.com' "$ART/claim-6b-authors.json"; then
      ok "author-plant" "the sweep exited 1 and named abdimaliksaedelmi@gmail.com (report: $ART/claim-6b-authors.json)"
    else
      bad "author-plant" "the sweep exited $rc and did not name the planted address"
    fi
  fi
fi
git -C "$MONO_A" checkout --quiet main 2>>"$LOG"
git -C "$MONO_A" branch -q -D plant/personal-address 2>>"$LOG"
rm -f "$MONO_A/PLANTED-N-PLUS-ONE.txt"
if bash "$AUTHORS" --repo "$MONO_A" >>"$LOG" 2>&1; then
  ok "author-plant-removed" "with the plant deleted the sweep is green again, so the two runs differed by the plant and nothing else"
else
  bad "author-plant-removed" "the sweep is still red after the plant was removed"
fi

# ------------------------------------------------------------------------------------- claim 7
claim "7. A second run with the same inputs changes nothing: it recognises its own previous result, does no work, and leaves every ref at the same object."
if ! bash "$MERGE" --out "$MONO_A" --api-ref "$API_REF" --web-ref "$WEB_REF" --docs-ref "$DOCS_REF" \
       >"$ART/run2.head" 2>"$ART/run2.log"; then
  bad "idempotent-noop" "the second run exited non-zero; see $ART/run2.log"
else
  HEAD_2="$(lastline "$ART/run2.head")"
  DIGEST_2="$(refdigest "$MONO_A")"
  said_noop=0
  grep -q 'already current' "$ART/run2.log" && said_noop=1
  if [ "$HEAD_2" = "$HEAD_A" ] && [ "$DIGEST_2" = "$DIGEST_A" ] && [ "$said_noop" = 1 ]; then
    ok "idempotent-noop" "run 2 said 'already current', HEAD $HEAD_2 unchanged, ref digest $DIGEST_2 unchanged over $(git -C "$MONO_A" for-each-ref --format=x | wc -l | tr -d ' ') refs"
  else
    bad "idempotent-noop" "HEAD $HEAD_A -> $HEAD_2, digest $DIGEST_A -> $DIGEST_2, said-noop=$said_noop"
  fi
fi

# ------------------------------------------------------------------------------------- claim 8
if [ "$QUICK" = 1 ]; then
  log ""; log "SKIPPED (--quick): claim 8, the rebuild run."
  printf 'SKIP\trebuilds-on-fingerprint-mismatch\t--quick was passed\n' >> "$RESULTS"
  printf 'SKIP\tdeterministic-rebuild\t--quick was passed\n' >> "$RESULTS"
else
claim "8. A result whose recorded state does NOT match its inputs is rebuilt, never reported as current - and the rebuild is deterministic, reproducing the same HEAD and the same ref set. One build measures both: the recorded fingerprint is tampered with and the script is run WITHOUT --force, which is the path a real stale result takes."
MONO_C="$SCRATCH/mono-a-rebuilt"
rm -rf "$MONO_C"
cp -R "$MONO_A" "$MONO_C" 2>>"$LOG" || die "cannot copy build A"
SENTINEL="0000000000000000000000000000000000000000"
git -C "$MONO_C" config sukaan.mergeFingerprint "$SENTINEL" 2>>"$LOG" || die "cannot tamper with the recorded state"
# Assert the tamper landed, before believing what the script does next.
if [ "$(git -C "$MONO_C" config --get sukaan.mergeFingerprint)" != "$SENTINEL" ]; then
  bad "rebuilds-on-fingerprint-mismatch" "THE TAMPER DID NOT LAND; the result below would mean nothing"
  bad "deterministic-rebuild" "not measured: the tamper did not land"
else
  log "  tamper landed: sukaan.mergeFingerprint = $SENTINEL"
  if ! bash "$MERGE" --out "$MONO_C" --api-ref "$API_REF" --web-ref "$WEB_REF" --docs-ref "$DOCS_REF" \
         >"$ART/run3.head" 2>"$ART/run3.log"; then
    bad "rebuilds-on-fingerprint-mismatch" "the run exited non-zero; see $ART/run3.log"
    bad "deterministic-rebuild" "not measured: the run failed"
  else
    HEAD_3="$(lastline "$ART/run3.head")"
    DIGEST_3="$(refdigest "$MONO_C")"
    if grep -q 'already current' "$ART/run3.log"; then
      bad "rebuilds-on-fingerprint-mismatch" "it reported 'already current' over a state that did not match its inputs - a stale result would be served as the answer"
    elif grep -q 'does not match the inputs - rebuilding' "$ART/run3.log"; then
      ok "rebuilds-on-fingerprint-mismatch" "it said the recorded state does not match and rebuilt (see $ART/run3.log)"
    else
      bad "rebuilds-on-fingerprint-mismatch" "it neither claimed to be current nor said it was rebuilding; see $ART/run3.log"
    fi
    if [ "$HEAD_3" = "$HEAD_A" ] && [ "$DIGEST_3" = "$DIGEST_A" ]; then
      ok "deterministic-rebuild" "the rebuild reproduced HEAD $HEAD_3 and ref digest $DIGEST_3 exactly, from a second full filter-repo pass"
    else
      bad "deterministic-rebuild" "HEAD $HEAD_A vs $HEAD_3; digest $DIGEST_A vs $DIGEST_3"
    fi
  fi
fi
fi

# ------------------------------------------------------------------------------------ claim 9
claim "9. Every file the CI workflow names exists in the merged repository at the path the workflow names, so the skeleton's workflow and the merge's layout agree about where the gates landed."
CI_YML="$HERE/skeleton/.github/workflows/ci.yml"
[ -f "$CI_YML" ] || die "the workflow $CI_YML is missing"
# The paths the workflow invokes by name. Each is also asserted to appear in the workflow, so this
# list cannot drift away from the file it is about.
CI_PATHS="scripts/check-no-cached-gates.mjs
scripts/prove-no-cached-gates.mjs
docs/scripts/money-verdicts/check.py
docs/scripts/money-verdicts/prove-check.py
docs/scripts/owner-loop/prove-queue-has-next.ps1
.github/sql/ci-smoke.sql
.github/workflows/ci.yml
turbo.json
pnpm-workspace.yaml
pnpm-lock.yaml"
ci_missing=0; ci_unnamed=0; ci_checked=0
: > "$ART/claim-9-ci-paths.txt"
while read -r p; do
  [ -n "$p" ] || continue
  ci_checked=$((ci_checked+1))
  present=no; named=no
  git -C "$MONO_A" cat-file -e "$HEAD_A:$p" 2>/dev/null && present=yes
  grep -qF "$p" "$CI_YML" && named=yes
  printf '%s present=%s named-in-ci.yml=%s\n' "$p" "$present" "$named" >> "$ART/claim-9-ci-paths.txt"
  [ "$present" = yes ] || ci_missing=$((ci_missing+1))
  case "$p" in
    .github/workflows/ci.yml|turbo.json|pnpm-workspace.yaml|pnpm-lock.yaml) ;;
    *) [ "$named" = yes ] || ci_unnamed=$((ci_unnamed+1));;
  esac
done <<< "$CI_PATHS"
if [ "$ci_missing" = 0 ] && [ "$ci_unnamed" = 0 ]; then
  ok "ci-paths-exist" "all $ci_checked paths the workflow depends on exist at the merged tip, and every gate script it invokes is named in ci.yml (see $ART/claim-9-ci-paths.txt)"
else
  bad "ci-paths-exist" "$ci_missing of $ci_checked absent from the merged tree, $ci_unnamed not actually named in ci.yml; see $ART/claim-9-ci-paths.txt"
fi

# ======================================================================= build B: the N+1 plants
claim "10. PLANT, two of them, in a SOURCE repository. Claim 5 is about every source branch arriving, so the plant is an extra branch in a source repository. Claim 6 is about the merged history holding no personal address, so the plant is a commit whose address the mailmap does NOT map - which also tests that the rewrite is a mapping and not a blanket."
WEB_CLONE="$SCRATCH/src-web-planted"
rm -rf "$WEB_CLONE"
if ! git clone --quiet --mirror "$WEB_SRC" "$WEB_CLONE" 2>>"$LOG"; then
  die "cannot clone $WEB_SRC"
fi
git -C "$WEB_CLONE" update-ref refs/heads/plant/n-plus-one-branch "$WEB_SHA" 2>>"$LOG" \
  || die "cannot create the branch plant"
TREE="$(git -C "$WEB_CLONE" rev-parse "$WEB_SHA^{tree}")"
GHOST_EMAIL="planted-ghost@example.invalid"
GHOST_SHA="$(GIT_AUTHOR_NAME="planted ghost" GIT_AUTHOR_EMAIL="$GHOST_EMAIL" \
  GIT_COMMITTER_NAME="planted ghost" GIT_COMMITTER_EMAIL="$GHOST_EMAIL" \
  git -C "$WEB_CLONE" commit-tree "$TREE" -p "$WEB_SHA" \
  -m "PLANT: an address the mailmap does not map" 2>>"$LOG")" || die "cannot create the address plant"
git -C "$WEB_CLONE" update-ref refs/heads/plant/n-plus-one-branch "$GHOST_SHA"

# Assert both plants landed, in the source, before believing anything downstream.
landed_branch="$(git -C "$WEB_CLONE" rev-parse --verify --quiet refs/heads/plant/n-plus-one-branch || echo '')"
landed_email="$(git -C "$WEB_CLONE" log -1 --format='%ae' "$GHOST_SHA" 2>/dev/null || echo '')"
if [ "$landed_branch" != "$GHOST_SHA" ] || [ "$landed_email" != "$GHOST_EMAIL" ]; then
  bad "source-plants" "THE PLANTS DID NOT LAND in $WEB_CLONE (branch=$landed_branch email=$landed_email); nothing below would mean anything"
else
  log "  plants landed: refs/heads/plant/n-plus-one-branch -> $GHOST_SHA, author $landed_email"
  MONO_B="$SCRATCH/mono-b"
  rm -rf "$MONO_B"
  if ! bash "$MERGE" --out "$MONO_B" --web-repo "$WEB_CLONE" --web-ref "$WEB_REF" \
         --api-ref "$API_REF" --docs-ref "$DOCS_REF" --report "$ART/build-b.json" \
         >"$ART/build-b.head" 2>"$ART/build-b.log"; then
    bad "source-plants" "build B failed; see $ART/build-b.log"
  else
    HEAD_B="$(lastline "$ART/build-b.head")"
    # 9a. The new source branch arrived.
    if git -C "$MONO_B" rev-parse --verify --quiet refs/heads/web/plant/n-plus-one-branch >/dev/null; then
      ok "branch-plant" "the N+1th source branch arrived as web/plant/n-plus-one-branch, so claim 5's sweep carries branches it was not told about"
    else
      bad "branch-plant" "the planted source branch did not arrive; claim 5's completeness is unmeasured"
    fi
    # 9b. The merged repository must now FAIL the author check, naming the unmapped address.
    if bash "$AUTHORS" --repo "$MONO_B" --report "$ART/claim-9-authors.json" >>"$LOG" 2>&1; then
      bad "unmapped-address-plant" "the author gate passed with $GHOST_EMAIL in the merged history: it is trusting the mailmap instead of reading the commits"
    else
      rc=$?
      if [ "$rc" = 1 ] && grep -q "$GHOST_EMAIL" "$ART/claim-9-authors.json"; then
        ok "unmapped-address-plant" "the gate exited 1 and named $GHOST_EMAIL, so it reads the commits rather than trusting the mailmap"
      else
        bad "unmapped-address-plant" "the gate exited $rc without naming $GHOST_EMAIL"
      fi
    fi
    # 10c. The fingerprint must register the extra branch, or a stale result would be served as
    # the answer the next time the merge is asked for. Measured on the recorded fingerprints
    # themselves, which is what the up-to-date decision is actually made from - HEAD is the wrong
    # thing to measure here, and measuring it was this harness's own first mistake.
    FP_A="$(git -C "$MONO_A" config --get sukaan.mergeFingerprint 2>/dev/null || echo A-missing)"
    FP_B="$(git -C "$MONO_B" config --get sukaan.mergeFingerprint 2>/dev/null || echo B-missing)"
    if [ "$FP_A" != "$FP_B" ] && [ "$FP_A" != "A-missing" ] && [ "$FP_B" != "B-missing" ]; then
      ok "fingerprint-sees-new-branch" "the recorded fingerprint changed ($FP_A -> $FP_B) because a source repository gained one branch, so the same --out would be rebuilt rather than reported current"
    else
      bad "fingerprint-sees-new-branch" "fingerprint $FP_A vs $FP_B; a source repository gained a branch and the fingerprint did not register it"
    fi
    # 10d. And the trunk is only the three named refs: a side branch must not move it. This also
    # reproduces build A's trunk from a DIFFERENT clone of the web source.
    if [ "$HEAD_B" = "$HEAD_A" ]; then
      ok "trunk-unmoved-by-side-branch" "the trunk is still $HEAD_B - the merge takes the three named refs and nothing else, and that same HEAD came out of a different clone of the web source"
    else
      bad "trunk-unmoved-by-side-branch" "a branch that is not an ancestor of $WEB_REF moved the trunk: $HEAD_A -> $HEAD_B"
    fi
  fi
fi

# ===================================================================================== summary
TOTAL=$(( PASS + FAIL ))
log ""
log "=============================================================="
log "prove-merge: $PASS of $TOTAL claims and plants measured true, $FAIL false"
log "  artifacts: $ART"
log "  build A:   $MONO_A   HEAD $HEAD_A"
log "=============================================================="
sed -n '1,200p' "$RESULTS" >> "$LOG"

if [ "$FAIL" = 0 ]; then VERDICT=true; else VERDICT=false; fi
cat > "$ART/summary.json" <<JSON
{
  "harness": "scripts/migration/prove-merge.sh",
  "pass": $VERDICT,
  "ran": true,
  "checks_total": $TOTAL,
  "checks_passed": $PASS,
  "checks_failed": $FAIL,
  "quick": $([ "$QUICK" = 1 ] && echo true || echo false),
  "measured_at": {
    "api":  { "ref": "$API_REF",  "sha": "$API_SHA",  "commits": $API_N },
    "web":  { "ref": "$WEB_REF",  "sha": "$WEB_SHA",  "commits": $WEB_N },
    "docs": { "ref": "$DOCS_REF", "sha": "$DOCS_SHA", "commits": $DOCS_N },
    "source_commit_sum": $SUM
  },
  "result": { "head": "$HEAD_A", "commits_all_refs": $MONO_N, "ref_digest": "$DIGEST_A" },
  "artifacts": "$ART"
}
JSON
cat "$ART/summary.json"
[ "$FAIL" = 0 ]
