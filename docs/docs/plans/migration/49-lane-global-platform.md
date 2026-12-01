# 49 — Lane: global-platform — 25 read routes answer from PostgreSQL

**What to build:** Every route below answering **identically** from MongoDB and from PostgreSQL, proven by the A/B comparator, with the report committed. This is a Phase 1 lane (RUN.md §3): migrate the lane's tables, run the comparator, push a branch, open a PR whose body is the report.

**Blocked by:** None — can start immediately. (No lane 46–52 consumes an artifact another produces — DEPENDENCIES.md's test. §8's two-workers-at-a-time is scheduling, not dependency.)

**Route list** — 25 routes, measured as inventory minus the committed-PASS set at `origin/main` `071a2248` (inventory: `apps/api/scripts/m2/route-inventory.json`, taken 2026-11-25; PASS set: `scripts/coverage-across-refs.mjs` logic). Re-derive before starting; do not trust this list over the artifact.

**global/plans** (4)
- `GET /api/v1/global/plans`
- `GET /api/v1/global/plans/:id`
- `GET /api/v1/global/plans/features`
- `GET /api/v1/global/plans/for-sale`

**global/payments** (3)
- `GET /api/v1/global/payments`
- `GET /api/v1/global/payments/:id`
- `GET /api/v1/global/payments/export`

**global/dashboard** (2)
- `GET /api/v1/global/dashboard/overview`
- `GET /api/v1/global/dashboard/platform`

**global/promo-codes** (2)
- `GET /api/v1/global/promo-codes`
- `GET /api/v1/global/promo-codes/:id/usages`

**global/reports** (2)
- `GET /api/v1/global/reports/companies-financials`
- `GET /api/v1/global/reports/platform-summary`

**global/selling** (2)
- `GET /api/v1/global/selling/:companyId/billing`
- `GET /api/v1/global/selling/:companyId/overrides`

**global/user** (2)
- `GET /api/v1/global/user/get`
- `GET /api/v1/global/user/get-by-id/:id`

**global/alarms** (1)
- `GET /api/v1/global/alarms`

**global/entitlements** (1)
- `GET /api/v1/global/entitlements/companies/:companyId`

**admin/alarms** (1)
- `GET /api/v1/admin/alarms`

**admin/dashboard** (1)
- `GET /api/v1/admin/dashboard`

**admin/module-access** (1)
- `GET /api/v1/admin/module-access`

**manager/dashboard** (1)
- `GET /api/v1/manager/dashboard`

**tenant/dashboard** (1)
- `GET /api/v1/tenant/dashboard`

**property-owner/dashboard** (1)
- `GET /api/v1/property-owner/dashboard`

**Lane resources** (next free set after 27331/m2lse): mongod port **27371**, replica set **m2glp**, dbpath **C:/dev/m2-glp-mongo**, PostgreSQL database **m2_global_pg**, harness ports **4771/4772**. Copy an existing `apps/api/scripts/m2/retake-*.sh`, substitute these, and keep the header honest. The script refuses a dbpath that already exists.

**The way of working** (RUN.md §2b entry points, found at `main` f322c8c3):
- `bash apps/api/scripts/m2/retake-global-platform.sh <outdir> [step ...]` from the monorepo root in Git Bash; steps `mongod replset dropdbs source pgdb ddl lane serve compare compare2 drift stop`.
- **The verdict is the exit code** — 0 PASS, 1 FAIL, 2 cannot answer. Never read a verdict through a pipe; a `--record` run always exits 2 and is never a verdict.
- Router mounts for the lane go in `apps/api/scripts/postgres-boot/lane-mounts.ts` — prove them by booting the harness, not by `tsc` on `apps/api`.
- **Open the session by proving the comparator bites**: plant one deliberate field difference in a ported route, see the comparator report it, assert the plant landed, revert (RUN.md §2b.3).

Platform territory: Plan / Entitlement / Override reads (a price is a version; a discount is an override with a reason and a date), module-access ('off means gone'), and the persona dashboards. global/payments and global/selling read platform money — verdicts apply. Platform billing never posts to a company's books.

## Acceptance criteria

- [ ] Tables migrated **idempotently**; row counts and checksums computed **inside PostgreSQL**; `legacyId` on every row
- [ ] **No money field is transformed without its `docs/docs/plans/MONEY-VERDICTS.md` verdict** — `node scripts/m2/assert-money-verdicts.mjs <Model...>` (from `apps/api`) passes for every model this lane touches
- [ ] Comparator PASS on **two runs** (`compare` and `compare2`), each verdict taken from the exit code, reporter and exit code agreeing — a disagreement is a failure, not a question
- [ ] The report committed on the lane branch under `docs/docs/findings/M2-global-platform-<MMDD>/` — `comparator-report-run1.json`, `-run2.json`, the lane's `expected-differences` copy, `stability.txt`. **A coverage claim is an expected-differences file and a committed report, or it is not a claim**
- [ ] **A declared difference is not a pass** — each goes to a reviewer in a fresh context, named in the PR body
- [ ] `node scripts/coverage-across-refs.mjs` on the pushed branch counts every route above in the COVERED union (identical, or owner-ruled with its committed report; a declared 200-vs-500 without a ruling does not count)
- [ ] PR open; the body is the report: routes compared / identical / declared / **unreached**, the committed report's path, one line per decision ("chose X because Y"), what a reviewer should look at
- [ ] The worker ran in its own worktree with its own mongod and database, and stayed under 30k context (ticket + harness only)
