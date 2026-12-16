#!/usr/bin/env bash
# Route-stack dump at the merged head: "before" with main c266a474's ported-routes.ts in place, "after" with F3's.
S=<scratch>
W=<scratch>
cd /c/dev/wf3/apps/api || exit 2
F=src/routes/nest/ported-routes.ts
cp $F $S/f3-ported-routes.f3.ts
cp $S/f3-route-stack-dump.test.ts src/routes/nest/f3-route-stack-dump.test.ts
git show c266a474:apps/api/$F > $F
F3_DUMP_OUT="$W/f3-route-stack-before-c266.json" pnpm exec vitest run src/routes/nest/f3-route-stack-dump.test.ts > $S/f3-checks/dump2-before.log 2>&1
echo $? > $S/f3-checks/dump2-before.rc
cp $S/f3-ported-routes.f3.ts $F
F3_DUMP_OUT="$W/f3-route-stack-after-merge.json" pnpm exec vitest run src/routes/nest/f3-route-stack-dump.test.ts > $S/f3-checks/dump2-after.log 2>&1
echo $? > $S/f3-checks/dump2-after.rc
rm -f src/routes/nest/f3-route-stack-dump.test.ts
cmp $S/f3-ported-routes.f3.ts $F && echo restored > $S/f3-checks/dump2-restored.txt
