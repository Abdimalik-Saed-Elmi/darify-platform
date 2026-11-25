# 15 — No gate verdict comes from a cache

**What to build:** A green gate always means the gate ran. Turborepo caches by input hash, and a gate that seeds its own database has inputs the hash cannot see - so the same code against a different database state would replay a stale pass. See ADR-053.

**Blocked by:** 12 - CI on real Postgres and a mongod replica set, **for the CI claim only.** Split on 25 November 2026: the turbo configuration - cache forced off where it counts, database-booting tasks marked uncacheable, no runner flag that lets zero matched files exit 0 - is writable today. Only *"CI still reddens"* consumes 12 (`DEPENDENCIES.md`).

- [ ] CI runs the gate tasks with the cache forced off, so no verdict can be replayed where it counts
- [ ] Tasks that boot a database are additionally marked uncacheable
- [ ] No test runner anywhere passes a flag that lets zero matched test files exit 0
- [ ] A test proves a cached replay cannot produce a green verdict in CI: plant a failure, warm the cache with a pass, and show CI still reddens
