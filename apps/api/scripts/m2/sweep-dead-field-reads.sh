#!/usr/bin/env bash
# Ticket 53: the sweep of every call site naming the three dead field reads, by named searches,
# with a plant that proves the sweep finds an N+1th site.
#
#   bash scripts/m2/sweep-dead-field-reads.sh <ref>     the sweep, read out of <ref>'s tree
#   bash scripts/m2/sweep-dead-field-reads.sh --plant   the plant, on the working tree
#
#   SEARCH A  "identifier"  git grep -o -w -F <field>              -- 'src/*.ts'  (exact identifier)
#   SEARCH B  "spellings"   git grep -o -w -i -E <spelling regex>  -- src          (camel, snake,
#                           kebab, any case, every file type)
#   SEARCH C  "the seam"    every PrismaClient construction and every raw query in src/ (non-test):
#                           ticket 53 translates on the one client lib/prisma.ts builds, so a site is
#                           ported if and only if it reaches the database through that client.
#
# git grep, not rg: rg on this machine is a shell function that a child bash does not inherit, and
# a missing tool once made this sweep report zero sites with exit 0. So: any baseline count of zero
# is a CANNOT-ANSWER (exit 2), because every one of the three fields is known to be present.
# Plant exit: 0 = both searches found exactly one more site per field and the plant was removed;
# 1 = a search missed it; 2 = it did not land, or could not be removed, or a count was zero.
set -u
API="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$API" || exit 2
command -v git > /dev/null || { echo "CANNOT-ANSWER: no git"; exit 2; }
FIELDS="parentCompanyId utilityCompanyIds assignedBuildingIds"
spelling() {
  case "$1" in
    parentCompanyId) echo 'parent[_-]?company[_-]?id' ;;
    utilityCompanyIds) echo 'utility[_-]?company[_-]?ids' ;;
    assignedBuildingIds) echo 'assigned[_-]?building[_-]?ids' ;;
  esac
}
# $1 field, $2 tree ("" = working tree incl. untracked)
grepA() { if [ -n "$2" ]; then git grep -o -w -F "$1" "$2" -- 'src/*.ts'; else git grep --untracked -o -w -F "$1" -- 'src/*.ts'; fi; }
grepB() { if [ -n "$2" ]; then git grep -o -w -i -E "$(spelling "$1")" "$2" -- src; else git grep --untracked -o -w -i -E "$(spelling "$1")" -- src; fi; }
# file = the path field (a tree prefix "ref:" is stripped)
perfile() { sed -E "s#^[0-9a-f]+:##" | cut -d: -f1 | sort | uniq -c | awk '{print "  " $2 ": " $1}'; }
nonzero() { [ "$1" -gt 0 ] || { echo "CANNOT-ANSWER: a search found 0 sites of $2 - the tool, not the code"; exit 2; }; }

if [ "${1:-}" != "--plant" ]; then
  REF="${1:?usage: sweep-dead-field-reads.sh <ref> | --plant}"
  TREE="$(git rev-parse --short "$REF")" || exit 2
  echo "sweep of ref $TREE ($REF), $(date -u +%Y-%m-%dT%H:%MZ)"
  for f in $FIELDS; do
    a=$(grepA "$f" "$TREE" | wc -l | tr -d ' '); nonzero "$a" "$f"
    b=$(grepB "$f" "$TREE" | wc -l | tr -d ' '); nonzero "$b" "$f"
    fa=$(grepA "$f" "$TREE" | perfile | wc -l | tr -d ' ')
    fn=$(grepA "$f" "$TREE" | perfile | grep -v -c '\.test\.ts:')
    echo "== SEARCH A [$f]: git grep -o -w -F $f -- 'src/*.ts'   occurrences=$a files=$fa non-test-files=$fn"
    grepA "$f" "$TREE" | perfile
    echo "== SEARCH B [$f]: git grep -o -w -i -E '$(spelling "$f")' -- src   occurrences=$b"
    grepB "$f" "$TREE" | perfile
    echo "== A vs B [$f]: in B and not A:"
    diff <(grepA "$f" "$TREE" | perfile) <(grepB "$f" "$TREE" | perfile) | grep '^>' || echo "  (none)"
  done
  echo "== SEARCH C: PrismaClient constructions in src (non-test)"
  git grep -n -E "new PrismaClient|new ClientCtor" "$TREE" -- 'src/*.ts' ':!src/*.test.ts' | sed -E "s#^[0-9a-f]+:##"
  echo "== SEARCH C: raw queries in src (non-test) on a line naming any of the three, any spelling"
  git grep -n -F -e 'Raw(' -e '$queryRaw' -e '$executeRaw' "$TREE" -- 'src/*.ts' ':!src/*.test.ts' \
    | grep -i -E 'parent[_-]?company[_-]?id|utility[_-]?company[_-]?ids|assigned[_-]?building[_-]?ids' || echo "  (none)"
  exit 0
fi

PLANT="src/__ticket53_sweep_plant__.ts"
[ -e "$PLANT" ] && { echo "CANNOT-ANSWER: plant path already exists: $PLANT"; exit 2; }
declare -A A0 B0
for f in $FIELDS; do
  A0[$f]=$(grepA "$f" "" | wc -l | tr -d ' '); nonzero "${A0[$f]}" "$f"
  B0[$f]=$(grepB "$f" "" | wc -l | tr -d ' '); nonzero "${B0[$f]}" "$f"
done
cat > "$PLANT" <<'EOF'
import prisma from "@/lib/prisma";
export const plant = (c: string) =>
  Promise.all([
    prisma.utilityBill.findMany({ where: { parentCompanyId: c } }),
    prisma.user.findMany({ select: { utilityCompanyIds: true } }),
    prisma.utilityCompany.findMany({ select: { assignedBuildingIds: true } }),
  ]);
EOF
[ -s "$PLANT" ] || { echo "CANNOT-ANSWER: PLANT DID NOT LAND"; exit 2; }
echo "plant landed: $PLANT ($(wc -l < "$PLANT" | tr -d ' ') lines, sha256 $(sha256sum "$PLANT" | cut -c1-12)), one new site per field"
rc=0
for f in $FIELDS; do
  a=$(grepA "$f" "" | wc -l | tr -d ' '); b=$(grepB "$f" "" | wc -l | tr -d ' ')
  inA=$(grepA "$f" "" | grep -c "^$PLANT:"); inB=$(grepB "$f" "" | grep -c "^$PLANT:")
  echo "[$f] A ${A0[$f]} -> $a (plant file: $inA)   B ${B0[$f]} -> $b (plant file: $inB)"
  [ "$a" -eq $(( ${A0[$f]} + 1 )) ] && [ "$inA" -eq 1 ] || rc=1
  [ "$b" -eq $(( ${B0[$f]} + 1 )) ] && [ "$inB" -eq 1 ] || rc=1
done
rm -f "$PLANT"
[ -e "$PLANT" ] && { echo "CANNOT-ANSWER: PLANT NOT REMOVED"; exit 2; }
echo "plant removed; back to: $(for f in $FIELDS; do printf '%s A=%s B=%s  ' "$f" "$(grepA "$f" "" | wc -l | tr -d ' ')" "$(grepB "$f" "" | wc -l | tr -d ' ')"; done)"
echo "plant verdict exit $rc"
exit $rc
