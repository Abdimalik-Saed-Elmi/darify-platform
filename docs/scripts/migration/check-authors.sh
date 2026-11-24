#!/usr/bin/env bash
# check-authors.sh - the gate behind ticket 09's last line.
#
# The claim: "no commit in the new history carries a personal address."
#
# It reads EVERY commit reachable from EVERY ref, and both the author and the committer address of
# each, and fails when any of them is not a @users.noreply.github.com address.
#
# Exit 0 = every author and committer address in the history is a noreply address.
# Exit 1 = at least one is not; the offending commits are named.
# Exit 2 = the gate could not run (not a git repository, no refs, git failed). Never 0.
#
# The verdict is the exit code and the `pass` field of the JSON report. Nothing is read through a
# pipe: git writes to a file, and the file is counted.
set -euo pipefail

REPO="."
REPORT=""
PATTERN='@users\.noreply\.github\.com$'

usage() {
  cat <<'USAGE'
usage: check-authors.sh [--repo DIR] [--report FILE] [--pattern ERE]

  --repo DIR      the repository to read (default: .)
  --report FILE   write the JSON report here as well as to stdout
  --pattern ERE   the address form that is allowed (default: @users\.noreply\.github\.com$)
USAGE
}

while [ $# -gt 0 ]; do
  case "$1" in
    --repo) REPO="$2"; shift 2;;
    --report) REPORT="$2"; shift 2;;
    --pattern) PATTERN="$2"; shift 2;;
    -h|--help) usage; exit 0;;
    *) echo "check-authors: unknown argument: $1" >&2; exit 2;;
  esac
done

emit() { # pass ran why
  printf '%s\n' "$3" >&2
  printf '{ "gate": "no-personal-addresses", "pass": %s, "ran": %s, "why": "%s" }\n' "$1" "$2" "$3"
}

cannot_run() {
  emit false false "check-authors: CANNOT RUN - $1"
  exit 2
}

git -C "$REPO" rev-parse --git-dir >/dev/null 2>&1 || cannot_run "$REPO is not a git repository"

refs="$(git -C "$REPO" for-each-ref --format='%(refname)' refs/heads refs/tags | wc -l | tr -d ' ')"
[ "$refs" -gt 0 ] || cannot_run "$REPO has no branches or tags - there is nothing to judge"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# One line per commit: <sha> <author-email> <committer-email>. --all walks the whole graph of
# every branch and tag, not just the tips.
if ! git -C "$REPO" log --all --format='%H %ae %ce' > "$TMP/all" 2>"$TMP/err"; then
  cannot_run "git log failed: $(tr -d '\r\n' < "$TMP/err")"
fi

total="$(wc -l < "$TMP/all" | tr -d ' ')"
[ "$total" -gt 0 ] || cannot_run "no commits were listed; the gate cannot answer"

: > "$TMP/bad"
while read -r sha ae ce; do
  if ! printf '%s' "$ae" | grep -Eq "$PATTERN"; then
    printf '%s author %s\n' "$sha" "$ae" >> "$TMP/bad"
  fi
  if ! printf '%s' "$ce" | grep -Eq "$PATTERN"; then
    printf '%s committer %s\n' "$sha" "$ce" >> "$TMP/bad"
  fi
done < "$TMP/all"

bad="$(wc -l < "$TMP/bad" | tr -d ' ')"
distinct="$(awk '{print $3}' "$TMP/bad" | LC_ALL=C sort -u | tr '\n' ' ')"

if [ "$bad" = 0 ]; then
  printf 'check-authors: PASS - %s commits, %s refs, every author and committer on %s\n' \
    "$total" "$refs" "$PATTERN" >&2
  printf '{ "gate": "no-personal-addresses", "pass": true, "ran": true, "commits": %s, "refs": %s, "violations": 0 }\n' \
    "$total" "$refs" > "$TMP/report.json"
else
  head -50 "$TMP/bad" >&2
  printf 'check-authors: FAIL - %s of %s commits carry a non-noreply address (%s)\n' \
    "$bad" "$total" "$distinct" >&2
  printf '{ "gate": "no-personal-addresses", "pass": false, "ran": true, "commits": %s, "refs": %s, "violations": %s, "addresses": "%s" }\n' \
    "$total" "$refs" "$bad" "$distinct" > "$TMP/report.json"
fi

cat "$TMP/report.json"
if [ -n "$REPORT" ]; then cp "$TMP/report.json" "$REPORT"; fi
[ "$bad" = 0 ]
