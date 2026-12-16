#!/usr/bin/env bash
# F3 round 3 (merged head with #201): golden master both arms + compares, and the L3 proof both ways. One heavy slot.
S=<scratch>
W=<scratch>
G=$W/f3-gm
API=/c/dev/wf3/apps/api
cd $API || exit 2
export GM_MONGO_PORT=27317 CHECKPOINT_DISABLE=1
cmpgm() { local name="$1"; shift; pnpm run -s golden-master:compare -- "$@" > $S/f3-gm/$name.log 2>&1; echo $? > $S/f3-gm/$name.rc; }
rm -f $S/f3-gm/phase3.done
bash $S/f3-gm-arms.sh head3
cmpgm r3-compare-mongo-main-vs-head3 "$G/main-mongo" "$G/head3-mongo"
cmpgm r3-compare-postgres-main-vs-head3 "$G/main-postgres" "$G/head3-postgres"
cmpgm r3-compare-head3-mongo-vs-postgres-judged "$G/head3-mongo" "$G/head3-postgres" --expected=scripts/golden-master/expected-differences-postgres.json
# L3: a registered step that hard-deletes the core scenario's first Invoice
cp scripts/golden-master/extensions/index.ts $S/f3-extensions-index.backup3.ts
cp scripts/golden-master/run.ts $S/f3-run.backup3.ts
cp $S/f3-demo-step-l3.ts scripts/golden-master/extensions/f3-demo.ts
perl -0pi -e 's/export const EXTENSION_STEPS: readonly ExtensionStep\[\] = \[\];/export const EXTENSION_STEPS: readonly ExtensionStep[] = [{ name: "F3 L3 demo (evidence only)", dir: "99-f3-demo", files: ["invoice.json", "books-after.json"], load: () => import(".\/f3-demo") }];/' scripts/golden-master/extensions/index.ts
grep -c '99-f3-demo' scripts/golden-master/extensions/index.ts > $S/f3-gm/l3-registered.txt
pnpm run -s golden-master:run -- --out "$G/l3-fixed-mongo" > $S/f3-gm/l3-fixed-mongo.log 2>&1; echo $? > $S/f3-gm/l3-fixed-mongo.rc
cmpgm r3-compare-l3-fixed "$G/main-mongo" "$G/l3-fixed-mongo"
# control: the same step with core outputs canonicalised by the labels after the step (the code before L3)
perl -0pi -e 's/canonicalize\(o\.value, o\.extension \? labels : coreOrAll,/canonicalize(o.value, labels,/' scripts/golden-master/run.ts
grep -c 'canonicalize(o.value, labels,' scripts/golden-master/run.ts > $S/f3-gm/l3-control-applied.txt
pnpm run -s golden-master:run -- --out "$G/l3-control-mongo" > $S/f3-gm/l3-control-mongo.log 2>&1; echo $? > $S/f3-gm/l3-control-mongo.rc
cmpgm r3-compare-l3-control "$G/main-mongo" "$G/l3-control-mongo"
# restore
cp $S/f3-run.backup3.ts scripts/golden-master/run.ts
cp $S/f3-extensions-index.backup3.ts scripts/golden-master/extensions/index.ts
rm -f scripts/golden-master/extensions/f3-demo.ts
cmp $S/f3-run.backup3.ts scripts/golden-master/run.ts && cmp $S/f3-extensions-index.backup3.ts scripts/golden-master/extensions/index.ts && echo restored > $S/f3-gm/r3-restored.txt
echo done > $S/f3-gm/phase3.done
