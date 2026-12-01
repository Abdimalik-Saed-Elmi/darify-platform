# 52 — Lane: auth-audit — 11 read routes answer from PostgreSQL

**What to build:** Every route below answering **identically** from MongoDB and from PostgreSQL, proven by the A/B comparator, with the report committed. This is a Phase 1 lane (RUN.md §3): migrate the lane's tables, run the comparator, push a branch, open a PR whose body is the report.

**Blocked by:** None — can start immediately. (No lane 46–52 consumes an artifact another produces — DEPENDENCIES.md's test. §8's two-workers-at-a-time is scheduling, not dependency.)

**Route list** — 11 routes, measured as inventory minus the committed-PASS set at `origin/main` `071a2248` (inventory: `apps/api/scripts/m2/route-inventory.json`, taken 2026-11-25; PASS set: `scripts/coverage-across-refs.mjs` logic). Re-derive before starting; do not trust this list over the artifact.

**auth/check** (1)
- `GET /api/v1/auth/check`

**auth/invitation** (1)
- `GET /api/v1/auth/invitation/:token`

**auth/profile** (1)
- `GET /api/v1/auth/profile`

**auth/reservation-link** (1)
- `GET /api/v1/auth/reservation-link/:token`

**global/audit-logs** (5)
- `GET /api/v1/global/audit-logs`
- `GET /api/v1/global/audit-logs/:id`
- `GET /api/v1/global/audit-logs/entity/:entityType/:entityId`
- `GET /api/v1/global/audit-logs/stats`
- `GET /api/v1/global/audit-logs/user/:userId`

**admin/audit-logs** (2)
- `GET /api/v1/admin/audit-logs`
- `GET /api/v1/admin/audit-logs/stats`

**Lane resources** (next free set after 27331/m2lse): mongod port **27401**, replica set **m2aud**, dbpath **C:/dev/m2-aud-mongo**, PostgreSQL database **m2_authaudit_pg**, harness ports **4801/4802**. Copy an existing `apps/api/scripts/m2/retake-*.sh`, substitute these, and keep the header honest. The script refuses a dbpath that already exists.

**The way of working** (RUN.md §2b entry points, found at `main` f322c8c3):
- `bash apps/api/scripts/m2/retake-auth-audit.sh <outdir> [step ...]` from the monorepo root in Git Bash; steps `mongod replset dropdbs source pgdb ddl lane serve compare compare2 drift stop`.
- **The verdict is the exit code** — 0 PASS, 1 FAIL, 2 cannot answer. Never read a verdict through a pipe; a `--record` run always exits 2 and is never a verdict.
- Router mounts for the lane go in `apps/api/scripts/postgres-boot/lane-mounts.ts` — prove them by booting the harness, not by `tsc` on `apps/api`.
- **Open the session by proving the comparator bites**: plant one deliberate field difference in a ported route, see the comparator report it, assert the plant landed, revert (RUN.md §2b.3).

Two of §4's security rulings live here: an invitation link is NEVER returned to an administrator, and a reservation link reserves nothing until the deposit is recorded. Audit-log images are verbatim records — evidence, never rewritten by a conversion. If the old system leaks where the new one must not, that is a product behaviour to PRESERVE in Phase 1 and fix only by owner ruling — the comparator decides, not taste.

## Acceptance criteria

- [ ] Tables migrated **idempotently**; row counts and checksums computed **inside PostgreSQL**; `legacyId` on every row
- [ ] Comparator PASS on **two runs** (`compare` and `compare2`), each verdict taken from the exit code, reporter and exit code agreeing — a disagreement is a failure, not a question
- [ ] The report committed on the lane branch under `docs/docs/findings/M2-auth-audit-<MMDD>/` — `comparator-report-run1.json`, `-run2.json`, the lane's `expected-differences` copy, `stability.txt`. **A coverage claim is an expected-differences file and a committed report, or it is not a claim**
- [ ] **A declared difference is not a pass** — each goes to a reviewer in a fresh context, named in the PR body
- [ ] `node scripts/coverage-across-refs.mjs` on the pushed branch counts every route above in the COVERED union (identical, or owner-ruled with its committed report; a declared 200-vs-500 without a ruling does not count)
- [ ] PR open; the body is the report: routes compared / identical / declared / **unreached**, the committed report's path, one line per decision ("chose X because Y"), what a reviewer should look at
- [ ] The worker ran in its own worktree with its own mongod and database, and stayed under 30k context (ticket + harness only)
