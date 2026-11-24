#!/usr/bin/env bash
#
# TICKET 09's CONDITION, in the owner's words (24 Nov 2026, 18:20):
#
#   "Because an identity mapping rewrites authorship it does not go in silently: ticket 09 PRINTS
#    the mailmap and the subjects of all 17 commits before the merge is pushed, and I read them."
#
# So this prints both, from the SOURCE repositories, before anything is rewritten — not from the
# merged result, because the point is to show what is about to change while it can still be stopped.
#
#   bash scripts/migration/print-identity-rewrite.sh
#
# Exit 0 = printed. 2 = could not run, which is a refusal and not a pass.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
MAILMAP="$HERE/mailmap.txt"

API="${1:-$ROOT/Backend}"
WEB="${2:-$ROOT/Frontend}"
DOCS="${3:-$ROOT}"

die() { printf 'print-identity-rewrite: %s\n' "$*" >&2; exit 2; }

[ -f "$MAILMAP" ] || die "no mailmap at $MAILMAP"
for r in "$API" "$WEB" "$DOCS"; do
  git -C "$r" rev-parse --git-dir >/dev/null 2>&1 || die "not a git repository: $r"
done

echo "============================================================================"
echo " THE MAILMAP THAT IS ABOUT TO REWRITE AUTHORSHIP"
echo " $MAILMAP"
echo "============================================================================"
cat "$MAILMAP"
echo
echo "============================================================================"
echo " EVERY COMMIT THE SECOND ADDRESS TOUCHES, author or committer"
echo " Measured now, across ALL refs of each source repository."
echo "============================================================================"

total=0
for pair in "api:$API" "web:$WEB" "docs:$DOCS"; do
  key="${pair%%:*}"
  repo="${pair#*:}"
  # author OR committer: --author alone would miss a commit somebody else authored and this
  # identity committed, and the mailmap rewrites both.
  mapfile -t shas < <(
    git -C "$repo" log --all --format='%H %ae %ce' \
      | awk '$2 == "shiriyeid@gmail.com" || $3 == "shiriyeid@gmail.com" { print $1 }' \
      | sort -u
  )
  echo
  echo "--- $key  ($repo):  ${#shas[@]} commit(s)"
  for sha in "${shas[@]:-}"; do
    [ -n "$sha" ] || continue
    git -C "$repo" log -1 --format='    %h  %ad  %ae -> %ce%n        %s' --date=short "$sha"
    total=$((total + 1))
  done
done

echo
echo "============================================================================"
printf ' TOTAL: %s commit(s) whose author or committer address changes.\n' "$total"
echo " After the rewrite every one of them reads"
echo "   abdimalik <Abdimalik-Saed-Elmi@users.noreply.github.com>"
echo
echo " The SHAs above are the source SHAs. The merge rewrites every SHA in all three histories"
echo " anyway, so these are not the SHAs the monorepo will carry — the three old repositories are"
echo " archived with their SHAs intact, so a finding citing one still resolves."
echo "============================================================================"
