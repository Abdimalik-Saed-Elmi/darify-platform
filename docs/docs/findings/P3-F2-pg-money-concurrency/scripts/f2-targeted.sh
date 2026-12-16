#!/bin/bash
D=/c/dev/wf2/docs/docs/findings/P3-F2-pg-money-concurrency/targeted
cd /c/dev/wf2/apps/api
npx vitest run $(cat /c/Users/hp/AppData/Local/Temp/claude/s/599182558125/scratchpad/f2-work/f2-targeted-files.txt) --reporter=json --outputFile="$(cygpath -w $D/vitest.json)" > $D/vitest.stdout.txt 2> $D/vitest.stderr.txt
echo $? > $D/vitest-exit.txt
