# Resume the interface run

Written 14 November 2026, 20:05, after the background reaper killed the build a second time.
Everything below is committed and pushed. A fresh session loses no work.

## State

- **Web branch `spike/b21-ui`** in worktree `C:\dev\sukaan-wt\b13-land-web` (it has `node_modules`;
  it is also the worktree the demo builds from). Tip carries, in order: phase 1 tokens, the
  216px sidebar width, the density-sweep tool, phase 5 sidebar styling, phase 4 dashboard in six
  pieces, the stable building artwork, phase 3 table fixes, and the guard allowlist entries.
- `npx tsc --noEmit` clean. `npm run guard` fails on exactly one path, `harness/allowlist.json`,
  which is the expected protected-path state at landing.
- **`.next` is EMPTY/INVALID** — the killed build wiped it. Nothing can be served until a build
  completes. The demo is DOWN.
- API stack for the harness is UP: mongod 27255 (dbpath `.mongo-b16-cmp`, seeded today),
  API 4215 from worktree `C:\dev\sukaan-wt\b16-cmp-api` at `ef04a06`. The run slot
  `/c/dev/sukaan-wt/.b13-run-slot` is HELD by this run; release it with `rmdir` when done.
- Nothing has landed. Rulings G and J still wait on decision L (the golden master's fourth file).

## What is left, in order

1. **Build:** `cd C:\dev\sukaan-wt\b13-land-web && node /c/dev/sukaan-wt/.b17-cmp-scripts/web-b13.mjs build`
   (about 20 minutes; it needs memory, which is why it was killed twice).
2. **Serve and verify:** `node /c/dev/sukaan-wt/.b17-cmp-scripts/web-b13.mjs start` (port 3215),
   then screenshot the dashboard and the sidebar and look at them.
3. **Re-measure the sidebar**, which is the one open finding from the sweep:
   `HARNESS_WEB_URL=http://localhost:3215 HARNESS_API_URL=http://localhost:4215 node harness/density-sweep.mjs --roles admin --only reports`
   and check that `button.group.w-full` no longer escapes its parent by 8px.
4. **Phase 6:** rebuild the demo (`bash /c/dev/sukaan-wt/.b14-owner-demo/run.sh` or
   `scripts/demo/dayax.sh up` in `C:\dev\sukaan-wt\b14-hweb-api`), click the Dayax story, leave it
   running, confirm by signing in. Delete `.demo/dayax-session-*.json` first or every step stops at
   the sign-in page.
5. **Phase 1's last step, the comparison baseline re-capture**, if the hour allows. It was declared
   droppable before phase 6, not after.

## The one thing only the owner can do

Start Claude Code with `CLAUDE_CODE_DISABLE_BG_SHELL_PRESSURE_REAP=1` in the environment. Two jobs
were killed tonight for low memory — the first sweep (119 pages, lost) and the build (twice). A
running session cannot set it for itself.
