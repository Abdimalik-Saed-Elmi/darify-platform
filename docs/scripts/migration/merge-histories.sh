#!/usr/bin/env bash
# merge-histories.sh - build the Sukaan monorepo from three independent git histories.
#
#   sukaan-api  (Backend/)  --to-subdirectory-filter apps/api
#   sukaan-web  (Frontend/) --to-subdirectory-filter apps/web
#   sukaan-docs (.)         --to-subdirectory-filter docs
#
# then merge the three unrelated histories onto one skeleton root. Ticket 09, ADR-052.
#
# Re-runnable and idempotent. A second run with the same inputs is a no-op that prints the same
# result SHA; a run with changed inputs rebuilds into a temporary directory and only swaps it in
# once the build has succeeded, so a failed run never corrupts the previous result.
#
# NOTHING IS PUSHED. This script has no push path and never names a remote of its own.
set -euo pipefail

SCRIPT_VERSION=4
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$HERE/../.." && pwd)"

# ---------------------------------------------------------------- defaults (the system, not main)
API_REPO="$REPO_ROOT/Backend"
WEB_REPO="$REPO_ROOT/Frontend"
DOCS_REPO="$REPO_ROOT"
API_REF="origin/phase-0/boundaries"
WEB_REF="origin/spike/b21-ui"
DOCS_REF="main"
API_SUBDIR="apps/api"
WEB_SUBDIR="apps/web"
DOCS_SUBDIR="docs"
SKELETON="$HERE/skeleton"
MAILMAP="$HERE/mailmap.txt"
OUT=""
REPORT=""
FORCE=0
AUTHOR_REWRITE=1
TRUNK_BRANCH="main"
# Unprefixed aliases kept for refs a gate names by hand (ADR-053: the web diff guard's base ref).
ALIASES="web:phase-0/screens api:phase-0/boundaries"

usage() {
  cat <<'USAGE'
usage: merge-histories.sh --out DIR [options]

  --out DIR            where the monorepo is built (required)
  --api-ref REF        source ref in sukaan-api   (default: origin/phase-0/boundaries)
  --web-ref REF        source ref in sukaan-web   (default: origin/spike/b21-ui)
  --docs-ref REF       source ref in sukaan-docs  (default: main)
  --api-repo PATH      default: <repo>/Backend
  --web-repo PATH      default: <repo>/Frontend
  --docs-repo PATH     default: <repo>
  --docs-subdir DIR    default: docs   (pass '' to land the docs repo at the root)
  --skeleton DIR       template landed as the root commit (default: scripts/migration/skeleton)
  --no-author-rewrite  skip the mailmap pass (the author check will then fail - that is correct)
  --report FILE        write the measurement report as JSON
  --force              rebuild even when the recorded state already matches
  -h, --help           this
USAGE
}

while [ $# -gt 0 ]; do
  case "$1" in
    --out) OUT="$2"; shift 2;;
    --api-ref) API_REF="$2"; shift 2;;
    --web-ref) WEB_REF="$2"; shift 2;;
    --docs-ref) DOCS_REF="$2"; shift 2;;
    --api-repo) API_REPO="$2"; shift 2;;
    --web-repo) WEB_REPO="$2"; shift 2;;
    --docs-repo) DOCS_REPO="$2"; shift 2;;
    --docs-subdir) DOCS_SUBDIR="$2"; shift 2;;
    --skeleton) SKELETON="$2"; shift 2;;
    --no-author-rewrite) AUTHOR_REWRITE=0; shift;;
    --report) REPORT="$2"; shift 2;;
    --force) FORCE=1; shift;;
    -h|--help) usage; exit 0;;
    *) echo "merge-histories: unknown argument: $1" >&2; usage >&2; exit 2;;
  esac
done

[ -n "$OUT" ] || { echo "merge-histories: --out is required" >&2; exit 2; }

say() { printf '%s\n' "$*" >&2; }
die() { printf 'merge-histories: %s\n' "$*" >&2; exit 2; }

# ---------------------------------------------------------------------------- the tools we need
command -v git >/dev/null 2>&1 || die "git not found"
if ! git filter-repo --version >/dev/null 2>&1; then
  for d in "$(python -c 'import sysconfig;print(sysconfig.get_path("scripts"))' 2>/dev/null)" \
           "$HOME/.local/bin" "${APPDATA:-}/Python/Scripts"; do
    if [ -n "$d" ] && [ -d "$d" ]; then PATH="$PATH:$d"; fi
  done
  export PATH
fi
git filter-repo --version >/dev/null 2>&1 || die \
"git filter-repo is not installed. Install it with: pip install git-filter-repo
   (a single Python script; it must be on PATH as git-filter-repo). This script does NOT
   silently fall back to another mechanism - a different mechanism gives a different history."
FILTER_REPO_VERSION="$(git filter-repo --version 2>&1 | head -1)"

[ -d "$SKELETON" ] || die "skeleton directory not found: $SKELETON"
if [ "$AUTHOR_REWRITE" = 1 ] && [ ! -f "$MAILMAP" ]; then die "mailmap not found: $MAILMAP"; fi

# ------------------------------------------------------------------ resolve the three source tips
resolve() { # repo ref -> sha
  git -C "$1" rev-parse --verify "$2^{commit}" 2>/dev/null \
    || die "ref '$2' does not resolve in $1 (measure against origin/, never a local ref)"
}
API_SHA="$(resolve "$API_REPO" "$API_REF")"
WEB_SHA="$(resolve "$WEB_REPO" "$WEB_REF")"
DOCS_SHA="$(resolve "$DOCS_REPO" "$DOCS_REF")"

# A fingerprint over every input that can change the answer, including each repo's FULL ref set -
# a new branch in a source repo must rebuild, not be reported as "up to date".
refset() {
  git -C "$1" for-each-ref --format='%(refname) %(objectname)' refs/heads refs/remotes refs/tags \
    | LC_ALL=C sort | git hash-object --stdin
}
skelprint() {
  ( cd "$SKELETON" && find . -type f | LC_ALL=C sort \
      | while read -r f; do printf '%s %s\n' "$f" "$(git hash-object "$f")"; done ) | git hash-object --stdin
}
if [ "$AUTHOR_REWRITE" = 1 ]; then MAILMAP_HASH="$(git hash-object "$MAILMAP")"; else MAILMAP_HASH=none; fi
FINGERPRINT="$(printf 'v%s|%s|%s\napi %s %s %s %s\nweb %s %s %s %s\ndocs %s %s %s %s\nskel %s\nmailmap %s %s\n' \
  "$SCRIPT_VERSION" "$TRUNK_BRANCH" "$ALIASES" \
  "$API_REF" "$API_SHA" "$API_SUBDIR" "$(refset "$API_REPO")" \
  "$WEB_REF" "$WEB_SHA" "$WEB_SUBDIR" "$(refset "$WEB_REPO")" \
  "$DOCS_REF" "$DOCS_SHA" "$DOCS_SUBDIR" "$(refset "$DOCS_REPO")" \
  "$(skelprint)" "$AUTHOR_REWRITE" "$MAILMAP_HASH" | git hash-object --stdin)"

STATE_REL="sukaan-merge-state.json"   # lives in .git/, so it never enters a tree

# -------------------------------------------------------------------------- the idempotent no-op
if [ -d "$OUT/.git" ] && [ "$FORCE" = 0 ]; then
  prev_fp="$(git -C "$OUT" config --get sukaan.mergeFingerprint 2>/dev/null || echo '')"
  prev_head="$(git -C "$OUT" config --get sukaan.mergeHead 2>/dev/null || echo '')"
  live_head="$(git -C "$OUT" rev-parse --verify HEAD 2>/dev/null || echo '')"
  if [ -n "$prev_fp" ] && [ "$prev_fp" = "$FINGERPRINT" ] \
     && [ -n "$live_head" ] && [ "$live_head" = "$prev_head" ]; then
    say "merge-histories: already current (fingerprint $FINGERPRINT), nothing to do."
    say "merge-histories: HEAD $live_head"
    if [ -n "$REPORT" ] && [ -f "$OUT/.git/$STATE_REL" ]; then cp "$OUT/.git/$STATE_REL" "$REPORT"; fi
    printf '%s\n' "$live_head"
    exit 0
  fi
  say "merge-histories: recorded state does not match the inputs - rebuilding."
fi

# ------------------------------------------------------------------------------------- build area
BUILD="$OUT.building.$$"
WORK="$BUILD/.sukaan-work"
rm -rf "$BUILD"
mkdir -p "$WORK"
cleanup() { if [ "${KEEP_BUILD:-0}" != 1 ]; then rm -rf "$BUILD"; fi; }
trap cleanup EXIT

# Deterministic identity and timestamp for the commits THIS script creates, so two runs over the
# same inputs produce the same SHAs. The timestamp is the newest of the three source tips.
newest=0
for pair in "$API_SHA|$API_REPO" "$WEB_SHA|$WEB_REPO" "$DOCS_SHA|$DOCS_REPO"; do
  s="${pair%%|*}"; r="${pair#*|}"
  t="$(git -C "$r" log -1 --format=%ct "$s")"
  if [ "$t" -gt "$newest" ]; then newest="$t"; fi
done
DET_DATE="$newest +0000"
DET_NAME="abdimalik"
DET_EMAIL="Abdimalik-Saed-Elmi@users.noreply.github.com"

# ------------------------------------------------------------------------- rewrite one repository
# $1 key  $2 repo  $3 ref  $4 subdir
rewrite() {
  key="$1"; src="$2"; ref="$3"; subdir="$4"
  mirror="$WORK/$key.git"
  say ">>> $key: cloning $src"
  git clone --quiet --mirror "$src" "$mirror"

  # A --mirror clone of a local repository carries refs/remotes/origin/* as well as refs/heads/*,
  # and the two disagree: the local phase-0/boundaries is 274 commits behind its remote and the
  # local main is the 6 November baseline. So the REMOTE ref wins the name - measure against
  # origin/, never a local ref - and a local branch that is not already contained in its remote
  # counterpart is kept under local-only/<name> rather than silently dropped, because its commits
  # would otherwise leave the history.
  git -C "$mirror" for-each-ref --format='%(refname)' refs/remotes > "$WORK/$key.remotes"
  while read -r r; do
    case "$r" in */HEAD) continue;; esac
    name="${r#refs/remotes/*/}"
    local_name="refs/heads/$name"
    if git -C "$mirror" rev-parse --verify --quiet "$local_name" >/dev/null; then
      if ! git -C "$mirror" merge-base --is-ancestor "$local_name" "$r"; then
        git -C "$mirror" update-ref "refs/heads/local-only/$name" "$local_name"
        say ">>> $key: local $name is not contained in origin/$name - kept as local-only/$name"
      fi
    fi
    git -C "$mirror" update-ref "$local_name" "$r"
  done < "$WORK/$key.remotes"
  # refs/original/* is dropped deliberately and before the measurement. It is the backup ref a
  # PREVIOUS history rewrite left in the source repository (sukaan-api has one at
  # refs/original/refs/heads/spike/b19-int, sukaan-docs has one too), and it makes 11 commits of a
  # dead parallel history reachable. filter-repo discards that namespace anyway; dropping it here
  # means the before/after commit counts are measuring the same thing, so the assertion below
  # catches a real loss instead of reporting this one every time.
  git -C "$mirror" for-each-ref --format='%(refname)' \
    refs/remotes refs/stash refs/notes refs/pull refs/original > "$WORK/$key.drop"
  while read -r r; do
    [ -n "$r" ] && git -C "$mirror" update-ref -d "$r"
  done < "$WORK/$key.drop"
  git -C "$mirror" remote remove origin 2>/dev/null || true

  # Mark the trunk so it is still findable after every SHA has changed.
  git -C "$mirror" update-ref refs/heads/zz-sukaan-trunk-marker \
    "$(git -C "$src" rev-parse "$ref^{commit}")"

  before_commits="$(git -C "$mirror" rev-list --all --count)"
  before_branches="$(git -C "$mirror" for-each-ref refs/heads --format=x | wc -l | tr -d ' ')"
  before_tags="$(git -C "$mirror" for-each-ref refs/tags --format=x | wc -l | tr -d ' ')"

  say ">>> $key: filter-repo --to-subdirectory-filter ${subdir:-<root>} over $before_commits commits"
  # --prune-empty never --prune-degenerate never: filter-repo's defaults DROP commits. On the api
  # history those defaults removed 11 of 579 commits, and "all 643 commits stay reachable"
  # (ADR-052) is a measurement, not a wish. Nothing is being filtered out of the tree here, so
  # there is no empty commit this rewrite created and none to prune.
  set -- --force --quiet --prune-empty never --prune-degenerate never
  if [ -n "$subdir" ]; then set -- "$@" --to-subdirectory-filter "$subdir"; fi
  if [ "$AUTHOR_REWRITE" = 1 ]; then set -- "$@" --mailmap "$MAILMAP"; fi
  # filter-repo writes its progress to STDOUT even with --quiet. This script's stdout is its
  # result - the HEAD sha - so the progress goes to stderr where it belongs; a caller reading
  # stdout otherwise gets "New history written in 2.85 seconds..." instead of a commit.
  ( cd "$mirror" && git filter-repo "$@" ) >&2

  after_commits="$(git -C "$mirror" rev-list --all --count)"
  [ "$after_commits" = "$before_commits" ] || die \
    "$key: filter-repo changed the commit count ($before_commits -> $after_commits); it must not"

  # The trunk, after the rewrite.
  trunk_sha="$(git -C "$mirror" rev-parse refs/heads/zz-sukaan-trunk-marker)"
  git -C "$mirror" update-ref refs/sukaan/trunk "$trunk_sha"
  git -C "$mirror" update-ref -d refs/heads/zz-sukaan-trunk-marker

  # Namespace every surviving branch and tag under <key>/ . `main` exists in all three
  # repositories and `spike/tier2-m9-no-hard-delete` in two, so an unprefixed merge would lose a
  # branch silently. The trunk itself is not a branch here - it becomes the monorepo's main.
  git -C "$mirror" for-each-ref --format='%(refname) %(objectname)' refs/heads > "$WORK/$key.heads"
  while read -r r o; do
    git -C "$mirror" update-ref "refs/heads/$key/${r#refs/heads/}" "$o"
    git -C "$mirror" update-ref -d "$r"
  done < "$WORK/$key.heads"
  git -C "$mirror" for-each-ref --format='%(refname) %(objectname)' refs/tags > "$WORK/$key.tagrefs"
  while read -r r o; do
    git -C "$mirror" update-ref "refs/tags/$key/${r#refs/tags/}" "$o"
    git -C "$mirror" update-ref -d "$r"
  done < "$WORK/$key.tagrefs"

  printf '%s %s %s %s\n' "$trunk_sha" "$before_commits" "$before_branches" "$before_tags" \
    > "$WORK/$key.measured"
}

rewrite api  "$API_REPO"  "$API_REF"  "$API_SUBDIR"
rewrite web  "$WEB_REPO"  "$WEB_REF"  "$WEB_SUBDIR"
rewrite docs "$DOCS_REPO" "$DOCS_REF" "$DOCS_SUBDIR"

read -r API_NEW api_c api_b api_t < "$WORK/api.measured"
read -r WEB_NEW web_c web_b web_t < "$WORK/web.measured"
read -r DOCS_NEW docs_c docs_b docs_t < "$WORK/docs.measured"

# ------------------------------------------------------------------------------ the new repository
MONO="$BUILD/repo"
git init --quiet -b "$TRUNK_BRANCH" "$MONO"
git -C "$MONO" config user.name "$DET_NAME"
git -C "$MONO" config user.email "$DET_EMAIL"
git -C "$MONO" config core.autocrlf false
git -C "$MONO" config commit.gpgsign false

for key in api web docs; do
  git -C "$MONO" remote add "$key" "$WORK/$key.git"
  git -C "$MONO" fetch --quiet --no-tags "$key" \
    'refs/heads/*:refs/heads/*' 'refs/tags/*:refs/tags/*' "refs/sukaan/trunk:refs/sukaan/$key-trunk"
done

# The skeleton, as the root commit. Its tree is disjoint from all three subdirectory trees, which
# is what makes the merge below conflict-free by construction rather than by luck.
cp -R "$SKELETON"/. "$MONO"/
git -C "$MONO" add -A
GIT_AUTHOR_NAME="$DET_NAME" GIT_AUTHOR_EMAIL="$DET_EMAIL" GIT_AUTHOR_DATE="$DET_DATE" \
GIT_COMMITTER_NAME="$DET_NAME" GIT_COMMITTER_EMAIL="$DET_EMAIL" GIT_COMMITTER_DATE="$DET_DATE" \
  git -C "$MONO" commit --quiet -m "Monorepo skeleton: Turborepo 2, pnpm 9 workspaces, Node 22

The root of the merged repository. apps/*, packages/{tsconfig,eslint,config,types,ui},
Prettier + ESLint 9, and the GitHub Actions workflow. No gate task is cached (ADR-053).

Built by scripts/migration/merge-histories.sh v$SCRIPT_VERSION from scripts/migration/skeleton/."

MSG="Merge the three histories into one repository

sukaan-api   $API_REF  $API_SHA  -> $API_SUBDIR/
sukaan-web   $WEB_REF  $WEB_SHA  -> $WEB_SUBDIR/
sukaan-docs  $DOCS_REF  $DOCS_SHA  -> ${DOCS_SUBDIR:-<root>}/

Rewritten with git filter-repo --to-subdirectory-filter per repository, then merged as three
unrelated histories onto the skeleton root. Every pre-existing branch travels, namespaced
api/<branch>, web/<branch>, docs/<branch>; every tag likewise. ADR-052, ticket 09.

filter-repo: $FILTER_REPO_VERSION"

MERGE_STRATEGY=octopus
if ! GIT_AUTHOR_NAME="$DET_NAME" GIT_AUTHOR_EMAIL="$DET_EMAIL" GIT_AUTHOR_DATE="$DET_DATE" \
     GIT_COMMITTER_NAME="$DET_NAME" GIT_COMMITTER_EMAIL="$DET_EMAIL" GIT_COMMITTER_DATE="$DET_DATE" \
     git -C "$MONO" merge --quiet --allow-unrelated-histories --no-edit -m "$MSG" \
       refs/sukaan/api-trunk refs/sukaan/web-trunk refs/sukaan/docs-trunk >/dev/null 2>&1; then
  say "merge-histories: octopus merge declined; falling back to three sequential merges"
  git -C "$MONO" merge --abort 2>/dev/null || true
  git -C "$MONO" reset --hard --quiet HEAD
  MERGE_STRATEGY=sequential
  for key in api web docs; do
    GIT_AUTHOR_NAME="$DET_NAME" GIT_AUTHOR_EMAIL="$DET_EMAIL" GIT_AUTHOR_DATE="$DET_DATE" \
    GIT_COMMITTER_NAME="$DET_NAME" GIT_COMMITTER_EMAIL="$DET_EMAIL" GIT_COMMITTER_DATE="$DET_DATE" \
      git -C "$MONO" merge --quiet --allow-unrelated-histories --no-edit \
        -m "$MSG

This commit merges the $key history; see its siblings for the other two." \
        "refs/sukaan/$key-trunk" \
      || die "$key: merge failed - the three subdirectory trees were expected to be disjoint"
  done
fi

for key in api web docs; do git -C "$MONO" remote remove "$key"; done

# The unprefixed aliases a gate names by hand (ADR-053).
alias_lines=""
for a in $ALIASES; do
  k="${a%%:*}"; b="${a#*:}"
  if git -C "$MONO" rev-parse --verify --quiet "refs/heads/$k/$b" >/dev/null; then
    git -C "$MONO" update-ref "refs/heads/$b" "refs/heads/$k/$b"
    alias_lines="$alias_lines $b->$k/$b"
  fi
done

git -C "$MONO" reflog expire --expire=now --all >/dev/null 2>&1 || true
git -C "$MONO" gc --quiet --prune=now

HEAD_SHA="$(git -C "$MONO" rev-parse HEAD)"

# --------------------------------------------------------------------------------- the measurement
mono_commits="$(git -C "$MONO" rev-list --all --count)"
source_sum=$(( api_c + web_c + docs_c ))
mono_branches="$(git -C "$MONO" for-each-ref refs/heads --format=x | wc -l | tr -d ' ')"
mono_tags="$(git -C "$MONO" for-each-ref refs/tags --format=x | wc -l | tr -d ' ')"
created=$(( mono_commits - source_sum ))

if [ "$AUTHOR_REWRITE" = 1 ]; then AR=true; else AR=false; fi
mkdir -p "$(dirname "$OUT")"
cat > "$MONO/.git/$STATE_REL" <<JSON
{
  "script": "scripts/migration/merge-histories.sh",
  "script_version": $SCRIPT_VERSION,
  "fingerprint": "$FINGERPRINT",
  "filter_repo": "$FILTER_REPO_VERSION",
  "merge_strategy": "$MERGE_STRATEGY",
  "author_rewrite": $AR,
  "head": "$HEAD_SHA",
  "trunk_branch": "$TRUNK_BRANCH",
  "sources": {
    "api":  { "repo": "$API_REPO",  "ref": "$API_REF",  "sha": "$API_SHA",  "subdir": "$API_SUBDIR",  "commits": $api_c,  "branches": $api_b,  "tags": $api_t,  "rewritten_tip": "$API_NEW" },
    "web":  { "repo": "$WEB_REPO",  "ref": "$WEB_REF",  "sha": "$WEB_SHA",  "subdir": "$WEB_SUBDIR",  "commits": $web_c,  "branches": $web_b,  "tags": $web_t,  "rewritten_tip": "$WEB_NEW" },
    "docs": { "repo": "$DOCS_REPO", "ref": "$DOCS_REF", "sha": "$DOCS_SHA", "subdir": "$DOCS_SUBDIR", "commits": $docs_c, "branches": $docs_b, "tags": $docs_t, "rewritten_tip": "$DOCS_NEW" }
  },
  "result": {
    "commits_all_refs": $mono_commits,
    "source_commit_sum": $source_sum,
    "commits_created_by_this_script": $created,
    "branches": $mono_branches,
    "tags": $mono_tags
  }
}
JSON

git -C "$MONO" config sukaan.mergeFingerprint "$FINGERPRINT"
git -C "$MONO" config sukaan.mergeHead "$HEAD_SHA"

# ------------------------------------------- swap in atomically; a failure above left $OUT alone
PREV=""
if [ -e "$OUT" ]; then PREV="$OUT.superseded.$$"; mv "$OUT" "$PREV"; fi
mv "$MONO" "$OUT"
if [ -n "$PREV" ]; then rm -rf "$PREV"; fi
rm -rf "$BUILD"
trap - EXIT

if [ -n "$REPORT" ]; then cp "$OUT/.git/$STATE_REL" "$REPORT"; fi

say ""
say "merge-histories: built $OUT"
say "  strategy            $MERGE_STRATEGY"
say "  source commits      api $api_c + web $web_c + docs $docs_c = $source_sum"
say "  result commits      $mono_commits  (created here: $created)"
say "  branches / tags     $mono_branches / $mono_tags"
if [ -n "$alias_lines" ]; then say "  aliases            $alias_lines"; fi
say "  HEAD                $HEAD_SHA"
printf '%s\n' "$HEAD_SHA"
