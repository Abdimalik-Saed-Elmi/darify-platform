# 12 — CI on real Postgres and a mongod replica set

**What to build:** A verdict that does not depend on whose machine it ran on. GitHub Actions checks out the monorepo, brings up the services the gates need, and runs lint, type-check, test and build as separate steps so each owns its exit code.

**Blocked by:** 09 - Merge the three histories. The old edges on 10 and 11 were deleted on 25 November 2026: **a CI that reports red is a working CI**, and 10 and 11 are what make this workflow's answer green - a landing condition on them, not a build blocker here. Writing the workflow first is how 10 and 11 get a verdict that does not depend on whose machine it ran on, which is this ticket's own point (`DEPENDENCIES.md`).

- [ ] Node 22, pnpm with a frozen lockfile, a `postgres:16` service and a `mongod` replica-set service
- [ ] Lint, type-check, test and build are separate steps, each read by its own exit code and none through a pipe
- [ ] `paths-ignore` keeps documentation-only pushes from running the full workflow
- [ ] The checkout is not shallow - no `fetch-depth` that puts a comparison's base out of reach
- [ ] Python is provisioned with its version pinned, in the same step that runs `scripts/money-verdicts/` — that gate is Python until ticket 34 (ADR-053)
- [ ] A deliberately broken commit reddens the workflow
