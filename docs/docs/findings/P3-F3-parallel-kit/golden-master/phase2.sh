#!/usr/bin/env bash
# F3: compares, the money checksum proof, and the appended-step demonstration. Run inside ONE heavy slot, after
# f3-gm-arms.sh head. Every verdict is an exit code written to $S/f3-gm/<name>.rc.
S=<scratch>
W=<scratch>
G=$W/f3-gm
API=/c/dev/wf3/apps/api
cd $API || exit 2
export GM_MONGO_PORT=27317 CHECKPOINT_DISABLE=1
cmpgm() { # name left right [--expected=...]
  local name="$1"; shift
  pnpm run -s golden-master:compare -- "$@" > $S/f3-gm/$name.log 2>&1
  echo $? > $S/f3-gm/$name.rc
}

# ---- 1. the money checksum over the head runs' two databases (before anything else touches them)
cp $S/f3-checksum-proof.ts scripts/p2/write-comparator/f3-checksum-proof.ts
pnpm exec ts-node --transpile-only -r tsconfig-paths/register scripts/p2/write-comparator/f3-checksum-proof.ts "$W/f3-gm/checksum-proof.json" > $S/f3-gm/checksum-proof.log 2>&1
echo $? > $S/f3-gm/checksum-proof.rc
rm -f scripts/p2/write-comparator/f3-checksum-proof.ts

# ---- 2. the refactor: main against head on each arm, and the two arms at head judged (0 registered differences)
cmpgm compare-mongo-main-vs-head "$G/main-mongo" "$G/head-mongo"
cmpgm compare-postgres-main-vs-head "$G/main-postgres" "$G/head-postgres"
cmpgm compare-head-mongo-vs-postgres-judged "$G/head-mongo" "$G/head-postgres" --expected=scripts/golden-master/expected-differences-postgres.json

# ---- 3. the appended-step mechanism, end to end, with a throwaway step that writes money (never committed)
cp scripts/golden-master/extensions/index.ts $S/f3-extensions-index.backup.ts
cp $S/f3-demo-step.ts scripts/golden-master/extensions/f3-demo.ts
perl -0pi -e 's/export const EXTENSION_STEPS: readonly ExtensionStep\[\] = \[\];/export const EXTENSION_STEPS: readonly ExtensionStep[] = [{ name: "F3 demo (evidence only)", dir: "99-f3-demo", files: ["invoice.json", "books-after.json"], load: () => import(".\/f3-demo") }];/' scripts/golden-master/extensions/index.ts
grep -c '99-f3-demo' scripts/golden-master/extensions/index.ts > $S/f3-gm/demo-registered.txt
pnpm run -s golden-master:run -- --out "$G/demo-mongo" > $S/f3-gm/demo-mongo.log 2>&1
echo $? > $S/f3-gm/demo-mongo.rc
cmpgm compare-demo-main-vs-demo "$G/main-mongo" "$G/demo-mongo"
cmpgm compare-demo-main-vs-demo-judged "$G/main-mongo" "$G/demo-mongo" --expected=scripts/golden-master/expected-differences-postgres.json
# negatives, on copies of the demo output
rm -rf "$S/f3-gm/demo-extra" "$S/f3-gm/demo-missing"
cp -r "$S/f3-gm/demo-mongo" "$S/f3-gm/demo-extra" && echo '{}' > "$S/f3-gm/demo-extra/99-f3-demo/sneaked.json"
cmpgm compare-demo-negative-unregistered-file "$G/main-mongo" "$G/demo-extra"
cp -r "$S/f3-gm/demo-mongo" "$S/f3-gm/demo-missing" && rm "$S/f3-gm/demo-missing/99-f3-demo/books-after.json"
cmpgm compare-demo-negative-missing-file "$G/main-mongo" "$G/demo-missing"
# the step's output against itself: from then on compared byte for byte
cmpgm compare-demo-vs-demo "$G/demo-mongo" "$G/demo-mongo"
# restore the empty registry, then the same demo output is an unregistered directory
cp $S/f3-extensions-index.backup.ts scripts/golden-master/extensions/index.ts
rm -f scripts/golden-master/extensions/f3-demo.ts
grep -c 'EXTENSION_STEPS: readonly ExtensionStep\[\] = \[\];' scripts/golden-master/extensions/index.ts > $S/f3-gm/demo-unregistered.txt
cmpgm compare-demo-negative-unregistered-dir "$G/main-mongo" "$G/demo-mongo"
echo done > $S/f3-gm/phase2.done
