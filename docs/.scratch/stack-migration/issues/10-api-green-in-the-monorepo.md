# 10 — apps/api builds, runs and passes inside the monorepo

**What to build:** The existing API behaves exactly as it does today, from its new home, with nothing in its logic changed.

**Blocked by:** 09 - Merge the three histories into one repository.

**Status:** ready-for-agent

- [ ] `apps/api` builds, starts and passes its current test suite unchanged
- [ ] The sharded suite runner and its prover are wired into the turbo `test` task, not bypassed
- [ ] `patch-package` is replaced by `pnpm.patchedDependencies`, and the patched dependency is proven still patched
- [ ] No logic file is modified - only configuration, paths and manifests
- [ ] The golden master runs from the new location and produces its provenance stamp
