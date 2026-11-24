# Brief 13: the common brief for every screen section

Every screen section reads this file in full before anything else. The section's own message adds only its scope, its branch and its ports.

## The law (the owner's words)

> "The existing structure is the law. Only ideas are added, not restructuring. Saving, displaying, updating and deleting all follow the structure that is there. The UI must present data the way the system presents it today, or very close to it."

1. **Every new screen has an existing analogue. Find it, read it, follow it.** Someone who knows the rent screen must recognise the levy screen without being taught.
2. **No new design language.** Use the same components, table conventions, filter and pagination behaviour, button placement, empty states, error wording, and date and money formatting. Something the design has never had is a question, not an invention.
3. **The API is the given.** Screens render what the endpoints already return. There are no new endpoints and no reshaped responses (ADR-018).
4. **Property Management must not move.** A shared component may only be extended in ways that leave every existing usage identical.

**A section that invented a pattern instead of following one has failed, however good the screen looks, and will be sent back.**

## Read, in this order
1. `docs/briefs/BRIEF-13.md`: your section's part.
2. `docs/briefs/b13/RUN-DECISIONS.md`: all of it. It binds you.
3. `docs/ui/PATTERN-CATALOGUE.md`: section 0, every pattern your rows name, your mapping rows, and Appendices A and B.
4. `docs/questions/PHASE-0-questions-round-9.md`: every entry your rows touch. **Its "Default applied this run" is what you build.**
5. **The analogue files themselves, before writing a line.**

## Code
- **Web:** sukaan-web. Make your own worktree `C:\dev\sukaan-wt\b13-<section>-web` from the clone behind `C:\dev\sukaan-wt\b12-web`. Your branch is `spike/b13-<section>`, cut from `origin/phase-0/screens` as it is when you start. Run npm ci, or copy node_modules from `b12-web`.
- **API and seed:** sukaan-api `spike/b12-demo`.
  - **Make your own detached worktree `C:/dev/sukaan-wt/b13-<section>-api`** at `origin/spike/b12-demo`, and copy node_modules from `C:/dev/sukaan-wt/b12-demo`, then run `npx prisma generate`.
  - **Never run the demo scripts from `b12-demo` or from another section's worktree.** Their pid files (`.demo/*.pid`) live in the worktree, and `demo:reset` and `demo:stop` end whatever those files name. Run the API, never edit it.
  - **Set your ports with the env vars the scripts already read:** `DEMO_MONGO_PORT`, `DEMO_MONGO_DBPATH` (your own folder), `DEMO_API_PORT`, `DEMO_WEB_PORT` and `DEMO_WEB_DIR` (your web worktree). See `scripts/demo/env.ts` and `web.ts`.
  - **Use only the ports your message gives you.** Check the port with netstat and the exact dbpath first. Never use 4000, 3000 or 27189 (the owner's), or any port another agent holds.
  - **`demo:reset` against your own mongod is allowed.** A screen that writes (a levy run, a deal) mutates only your database.

## How you build
- **Header comment.** Every new file starts with a comment naming the existing file it follows: `// Follows: app/dashboard/admin/…/X.tsx (catalogue row N)`. A file with no analogue is a **new pattern**. Stop, write it as a round-9 candidate in your report, and build the nearest following version instead.
- **Where files go.** New files go under new route folders, e.g. `app/dashboard/admin/associations/…`, in their own `_components`, as every PM route does.
- **Existing files.** Edit only files on Appendix B's allowlist, and only under its rule. Run `npm run guard` (the diff guard) before each push. Until the guard exists on `phase-0/screens`, check `git diff --name-status origin/phase-0/screens` yourself: any `M` or `D` outside the allowlist is a failure.
- **Money.**
  - Use the formatters the catalogue names.
  - Parse input in cents, as the catalogue says.
  - Never compute apportionment, residuals, balances or anything money-shaped in the browser. Show what the API returns.
- **Refusals.** Show them exactly as catalogue pattern 16 records, using the API's own sentence.
- **Verbs.** Create with POST and edit with PATCH, as the endpoints are. There is no Delete action in the new modules.
- **Missing data.** A datum the brief asks for that no endpoint returns gets the round-9 default. If no default covers it, record a new round-9 candidate in your report and leave the datum out, never inventing it. Ids alone are not display: resolve them through an existing endpoint, or report the gap.

## Evidence before you report done
- tsc, `next build` and lint must be green.
- The guard (or the manual name-status check) must be green.
- **Click through every screen you built,** in a real browser session (puppeteer is in node_modules), against your seeded API, signed in as the company admin `ahmed@gmail.com`. The demo password is `12345678`; it is already in the seed, so add no other credentials. Save one screenshot per screen to `C:\dev\sukaan-wt\.b13-<section>-scripts\shots\`.
- **Exercise every refusal your rows name,** and capture its on-screen wording.
- **Once `harness:compare` exists on `phase-0/screens`,** merge `origin/phase-0/screens` into your branch and run it. Every PM page must be identical apart from the `data-module` masks.

## Commits and limits
- **Commit as** `git -c user.name=abdimalik -c user.email=abdimaliksaedelmi@gmail.com commit`, with NO co-author or attribution line.
- Commit only named files. Commit early and push your branch.
- **Never:** force-push, delete a branch, commit to `main` or to `phase-0/screens` (the orchestrator integrates), deploy, or use anything but local databases. No secrets go in any file.
- **Scripts and logs** go in `C:\dev\sukaan-wt\.b13-<section>-scripts\` only.
- **Before each push:** run a NUL-byte scan over the changed files.
- **Git config:** never run two config-writing git commands at once.
- **Stop at provable boundaries, never mid-screen.** If time or the pool runs out, commit and push what passes and list what remains.
- **At the end:** stop your API, web and mongod, and confirm the ports are closed.

## Report: write `docs/briefs/b13/<section>-report.md` in the docs repo, and do not commit it
1. **Per screen:** the route, the catalogue row, the file it follows, the endpoints used, and a screenshot path.
2. **The component count.** Classify every component you used as one of:
   - **reused:** imported unchanged;
   - **extended:** an existing component given a new prop that leaves every existing usage identical;
   - **local-following:** a new file in the route's `_components`, naming its analogue;
   - **new pattern.**

   List each by file. The target is **zero new patterns**.
3. **Refusals:** each one exercised, with its wording.
4. **Round 9:** each default applied, and any new candidate.
5. **Evidence:** the tsc, build, lint, guard and harness results, and your commits.
