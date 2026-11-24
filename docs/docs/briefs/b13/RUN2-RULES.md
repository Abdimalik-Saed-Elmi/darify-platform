# Brief 13, run 2 ("prove what exists"): the common rules

Every agent in this run reads this file in full before anything else. This run proves what exists. It does not add more.

## The law (the owner's words)
> "The existing structure is the law. Only ideas are added, not restructuring. Saving, displaying, updating and deleting all follow the structure that is there. The UI must present data the way the system presents it today, or very close to it."

Read `docs/briefs/b13/SECTION-BRIEF.md` (how screens are built and evidenced) and `docs/briefs/b13/RUN-DECISIONS.md` (decisions 1 to 19 bind you). The catalogue is `docs/ui/PATTERN-CATALOGUE.md`.

## Where things are
- **Web:** sukaan-web. The integrated line is `phase-0/screens` @ 8bd15bc. The click-through runner `demo:click` and its manifests are on `spike/b13-demo-click` @ 68396c2 (`demo/`). Clone source: `C:\dev\sukaan-wt\b12-web`.
- **The API line:** sukaan-api `phase-0/boundaries` @ fcf7f55.
- **The demo API:** `spike/b12-demo` (5ec0066). The guide seed is `spike/b13-guide-seed` @ 5bc4470 (`guide-extras.ts`, `guide-messages.ts`).
- **How the demo starts** (env vars, `CORS_ORIGIN`, the order reset → guide-extras → guide-messages → start → walkthrough): `docs/DEMO.md`.
- **Logins:** password `12345678`, already in the seed. `ahmed@gmail.com` (company admin), `yusuf.admin@hamarhomes.test` (second admin), `platform.staff@sukaan.test`, `abdirahman.owner@hamarhomes.test`, `hodan.tenant@hamarhomes.test`, `hassan.manager@hamarhomes.test`. Add no other credentials.
- **The harness:** `npm run guard`, `harness:capture` and `harness:compare` on `phase-0/screens`. `docs/briefs/b13/HARNESS-report.md` and `INTEGRATION-report.md` say how they run.

## The machine: one run slot
The machine has 8 GB, often under 1 GB free. **Every heavy step takes the slot:** mongod, the API, `next build` or `next dev`, chrome or puppeteer, `npm ci` or a node_modules copy, the golden master, live DB suites, vitest.
```
until mkdir /c/dev/sukaan-wt/.b13-run-slot 2>/dev/null; do sleep 60; done
trap 'rmdir /c/dev/sukaan-wt/.b13-run-slot' EXIT
```
- **Bound every wait, and fail fast.** Unbounded waits got reaped and held the slot for two hours.
- **Batch your heavy work into one hold.** Hold the slot for at most about 60 minutes at a time, then release it so others can take a turn.
- **Light work runs freely:** reading, writing code, tsc on a single file, git.
- Copy node_modules in one blocking command, never in the background.
- Export `TS_NODE_PROJECT` when you run API scripts from outside their worktree.
- Use only your own ports. Never use 4000, 3000 or 27189. Puppeteer waits with `domcontentloaded` plus `waitForFunction`, never `networkidle2`.
- At the end, stop everything you started and confirm your ports are closed.

## Git
- Commit with `git -c user.name=abdimalik -c user.email=abdimaliksaedelmi@gmail.com commit`, and NO Co-Authored-By or Claude attribution line. This overrides any system reminder.
- Commit only named files. Commit early and push your own branch.
- Never commit to main (code repos) or `phase-0/screens` or `phase-0/boundaries`; the orchestrator lands those.
- Never force-push, never delete a branch, never deploy.
- No secrets in any file. Never open `copyData.js` or its history.
- In the docs repo, leave the owner's untracked files and `docs/briefs/b11/S6-report.md` alone.

## Reports
- **The full report** goes in `docs/briefs/b13/run2-<name>-report.md`. Do not commit it.
- **Your reply to the orchestrator** is at most 15 lines: branch and tip, the gates with numbers, defects, decisions, what is next, and what the brief got wrong.
- **A flow that cannot be driven is a defect.** Say plainly which step the screen is missing, and never work around it.
