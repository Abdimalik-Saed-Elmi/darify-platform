# Web baseline re-capture: NOT COMPLETED (stopped by memory pressure)

The re-capture did not finish. Claude Code stopped the admin capture because the machine was critically low on memory. No new baseline was produced, nothing was committed or pushed.

## What was done
- Slot taken and released.
- API worktree `C:\dev\sukaan-wt\b16-cmp-api` recreated (detached ef04a06, `scripts/demo/*` from origin/spike/b15-demo-seed, node_modules junction to b15-int's, `npx prisma generate` run, 17 s). It still exists.
- Scripts copied with ports 4215 / 3215 / 27255 to `C:\dev\sukaan-wt\.b17-cmp-scripts\`.
- Fresh dbpath `.mongo-b16-cmp`, reset-b13.ts seeded 13 November, exit 0, 1m48s.
- API (4215) and `next start -p 3215` on the existing build were up and the web returned 200.
- Web worktree `b13-land-web`, branch `spike/b17-web-int`, tip 7e09bf1.
- Admin capture (191 routes) ran about 6 minutes (to /dashboard/admin/hrm/advances) and was killed by the memory reaper. Manager, owner, plotOwner, tenant and platform were never started. No compares were run.

## Cleanup
- `git checkout -- harness/baseline` in b13-land-web: the partial admin capture had overwritten 189 baseline files; they are restored, the worktree is clean. The old 11 November baseline is intact.
- API, web and mongod 27255 stopped; ports 4215, 3215, 27255 closed. Slot released. The owner's demo and `.mongo-owner-demo` untouched.
- About 47 chrome processes were visible after stopping; I did not kill them (cannot tell puppeteer's from the user's own).

## To resume (only when asked, memory permitting)
Close other programs, then run the stack again (`bash reset.sh`, start-api.sh, `node web-b13.mjs start`, detached) and capture one role at a time with `--roles <role>` (the script merges the manifest and rewrites only that role's folder). Pages are slow (admin about 6 pages a minute at the start), so each large role needs more than ten minutes and will be auto-backgrounded by the harness.
