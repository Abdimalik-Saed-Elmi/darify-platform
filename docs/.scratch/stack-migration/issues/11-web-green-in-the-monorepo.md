# 11 — apps/web builds and passes inside the monorepo, with its freeze intact

**What to build:** The web app behaves as it does today from `apps/web`, and the diff guard still holds the web frozen - which it cannot do untouched, because moving a file deletes it at its old path and every allowlist entry stops matching. The allowlist is prefixed once and every written justification is kept. See ADR-053.

**Blocked by:** 09 - Merge the three histories into one repository.

**Status:** ready-for-agent

- [ ] `apps/web` builds and passes its current tests unchanged
- [ ] The diff guard's base ref resolves after the rewrite and the guard runs green
- [ ] Every allowlist path is prefixed to its new home and no written rule is lost or shortened
- [ ] The colour-layer check still reads the whole tree and still fails the guard with it
- [ ] The recorded DOM baselines are reachable from their new location and the compare still passes
