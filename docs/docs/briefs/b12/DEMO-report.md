# Brief 12 section D: demo report (phase 1)

Model: Sonnet, no subagents. Docs written, not committed (orchestrator commits).

## Web
- sukaan-web clone: worktrees rc4-web / tier2-web / b8-e-web / b9-as-web, all with origin `Abdimalik-Saed-Elmi/sukaan-web`. origin/main is only the baseline commit.
- New worktree `C:\dev\sukaan-wt\b12-web`, branch `spike/b12-demo-web` (pushed), started from `origin/spike/b9-as-assoc-web` (= main + Brief 8 E statement PDF + Brief 9 AS levy notice/receipt templates). No merge needed; it already contains both. No web code changed.
- Runs against the local API with no .env: the demo launcher passes `NEXT_PUBLIC_API_URL=http://localhost:4000`, `AUTH_SECRET`, `SESSION_JWT_SECRET` (fixed demo strings), `AUTH_URL`, `AUTH_TRUST_HOST`. `npm ci` done there.
- Note: `next.config.ts` has a dev-only debug fetch to 127.0.0.1:7918 (local, fails silently). Left alone.

## API (`spike/b11-demo`, pushed: e6b39b9, 184c1ed)
- `scripts/demo/web.ts` new: starts `next dev` (port 3000, `DEMO_WEB_PORT`; folder `DEMO_WEB_DIR` else sibling `sukaan-web`), pid files `.demo/web.pid` / `.demo/api.pid`.
- `demo:start` serves API (4000) and web (3000); Ctrl+C ends both. `demo:stop` ends API, web, mongod from any window. `demo:reset` first ends a running API/web, then wipes and reseeds; prints all role logins and the ids the association statement screen needs. If the web folder is missing, start says so and the API still runs.
- Verified: reset (2m50s), start, web sign-in via next-auth for admin, owner, tenant, platform staff, second admin all returned sessions; `/dashboard/admin` and the association statement page returned 200; walkthrough exit 0; stop closed 4000, 3000 and mongod 27189 (dbpath `C:\dev\sukaan-wt\.mongo-b11-s9`).
- Scripts/logs: `C:\dev\sukaan-wt\.b12-demo-scripts\` (env.sh, reset/start/walk logs, web npm ci log).

## Known behaviours
- (a) FIXED: `sales.controller.ts` attach default is now `startOfUtcDay(new Date())` (one line + import). Test `src/areas/sales/inventory-default-day.test.ts` (2 tests) and `sales.service.test.ts` (9) pass. The seed's back-dating workaround is left in place.
- (b) Early second title chain holds the first sale: listed as by design on DEMO.md.

## Demo logins (all password `12345678`, from the seed; none new)
Company admin `ahmed@gmail.com`; second admin `yusuf.admin@hamarhomes.test`; platform staff `platform.staff@sukaan.test`; owners `abdirahman.owner@` (+ fadumo, mohamed, khadija, abdikarim, nimco) `@hamarhomes.test`; tenants `hodan.tenant@` (+ yusuf, asha); manager `hassan.manager@`.

## Screens versus API
- PM: full screens (admin, manager, owner, tenant portals).
- Assoc: ONE screen, the association owner statement with PDF, at `/dashboard/admin/reports/association-owner-statement`, not in any menu, takes association id and owner Person id by hand. Levy notice and receipt PDF templates exist, no button opens them. Everything else (association, quotas, budget, levy run, payments, reconciliation) is API-only.
- Sales: NO screens (no listings, deals, title chain, holds, handover). API-only; shown by `demo:walkthrough`. Its only visible result is the handed-over plot among the PM units.

## Files for the owner
`docs/DEMO.md` (rewritten), `docs/OWNER-FEEDBACK.md` (new).

## Not done yet (phase 2)
Re-point at the final tip of `phase-0/boundaries`; two clean cycles on it. The cycles above ran on the pre-integration tree.

## Ready for phase 2
1. Demo branch `spike/b11-demo` @ 184c1ed and web branch `spike/b12-demo-web` are pushed.
2. Port 27189 mongod is stopped; API and web are stopped.
3. Send me the final tip of `phase-0/boundaries`.
4. I will merge it into a new branch `spike/b12-demo` without force-pushing.
5. I will run two full reset, start, walkthrough, stop cycles and record the output here.
6. I will then tell you whether DEMO.md needs any change for the final tree.

---

# Phase 2 (final tip)

Branch `spike/b12-demo` (pushed), tip `5ec0066`: `origin/phase-0/boundaries` fcf7f55 + merge of `origin/spike/b11-demo` (184c1ed), merge `697c769` with no conflicts, plus one commit. Worktree `C:\dev\sukaan-wt\b12-demo`; `npm ci` and `prisma generate` done; `demo:typecheck` clean; no NUL bytes. Web is unchanged: `C:\dev\sukaan-wt\b12-web` on `spike/b12-demo-web`.

## Fix (demo scripts only)
`scripts/demo/seed-three-lines.ts` now calls `registerBooksModulePorts()` (from `@/routes/books-module-ports`) at the start of `seedThreeLines`, as `src/index.ts` does. `demo:start` already gets it through `src/index.ts`; `reset` and `walkthrough` do not load `src/index.ts` (walkthrough only talks to the API). Two lines. No production code changed or needed changing.

## Two clean cycles (own mongod 127.0.0.1:27193, dbpath `C:\dev\sukaan-wt\.mongo-b12-demo`, port checked free first)
| Step | Cycle 1 | Cycle 2 |
|---|---|---|
| demo:reset | exit 0, 133 s | exit 0, 98 s |
| demo:start, API /health | 23 s | 20 s |
| demo:start, web answering | 33 s | 21 s |
| web sign-in (next-auth) for ahmed, yusuf.admin, platform.staff, abdirahman.owner, hodan.tenant, hassan.manager | all 6 sessions returned (roles ADMIN, ADMIN, GLOBAL_ADMIN, PROPERTY_OWNER, TENANT, MANAGER) | same, all 6 |
| demo:walkthrough | exit 0, 6 s | exit 0, 7 s |
| demo:stop | exit 0, 4 s; 4000, 3000, 27193 all closed | exit 0; ports closed |

Both resets ended with the reconciliation `MATCHED` (every check ok), Plot 14 sold and handed over, Plot 14A close refused with SAME_ADDRESS, SAME_COORDINATES, SAME_PLOT. Walkthrough: association month, Plot 15 handover, Plot 15A refused, the hold upheld by the second admin and a further close refused. Logs and sign-in script: `C:\dev\sukaan-wt\.b12-demo2-scripts\` (env.sh, reset/start/walk/stop/signin logs).

## DEMO.md
No change needed: it names no branch, and the commands, logins and screens are the same on the final tree. Stopped at the end: API, web, mongod 27193.
