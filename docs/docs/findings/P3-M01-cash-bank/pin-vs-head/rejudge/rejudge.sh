#!/bin/bash
# Re-judge every committed run of record that has judge-runs/, with the head's ruled-writes judge, against the
# owner-ruled-differences.json of the commit that judged it; compare with the committed ruled-writes.json.
W=/c/dev/w-m01; F=$W/docs/docs/findings; OUT=/c/dev/m01-rejudge2; rm -rf $OUT; mkdir -p $OUT
winpath() { cygpath -m "$1"; }
ALL=0
for rel in P3-M25-platform-catalogue/pin-vs-head/final P3-03-unit-rulings/pin-vs-head/final P3-04-unit-audit-tx/pin-vs-head/final P3-05-cleared-rent/pin-vs-head/final P3-06-168-followups/pin-vs-head/final P3-M01-cash-bank/pin-vs-head/final P3-M01-cash-bank/pin-vs-head/final-merged-head; do
  d=$F/$rel; name=$(echo "$rel" | tr '/' '_')
  head=$(awk '$1=="head"{print $2}' $d/judge-trees.txt)
  git -C $W show "$head:scripts/owner-ruled-differences.json" > $OUT/$name.differences.json || { echo "$rel: no differences file at $head"; ALL=1; continue; }
  (cd $W/apps/api && npx ts-node --transpile-only scripts/p2/write-comparator/ruled-writes.ts "--runs=$(winpath $d/judge-runs)" "--report=$(winpath $OUT/$name.json)" "--differences=$(winpath $OUT/$name.differences.json)") > $OUT/$name.log 2>&1; rc=$?
  same=$(node -e "
    const fs=require('fs'); const strip=(o)=>{const c={...o}; delete c.differences; return JSON.stringify(c)};
    const a=JSON.parse(fs.readFileSync(process.argv[1],'utf8')), b=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
    process.stdout.write(strip(a)===strip(b) ? 'identical' : 'DIFFERENT');" "$(winpath $d/ruled-writes.json)" "$(winpath $OUT/$name.json)")
  rec=$(node -e "const r=require(process.argv[1]); process.stdout.write(r.verdict+' exit '+r.exitCode)" "$(winpath $d/ruled-writes.json)")
  echo "$rel (judged at ${head:0:8}): committed $rec; re-judged exit $rc; committed vs re-judged report (bar the differences path): $same"
  [ "$same" = identical ] || ALL=1
done
exit $ALL
