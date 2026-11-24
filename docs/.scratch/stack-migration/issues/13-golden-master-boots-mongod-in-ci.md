# 13 — The golden master boots its mongod in CI

**What to build:** The golden master runs on the CI runner. Today it tries a hardcoded Windows mongod path before falling back to one on PATH, and it needs a replica set because Prisma transactions do.

**Blocked by:** 12 - CI on real Postgres and a mongod replica set.

**Status:** ready-for-agent

- [ ] The hardcoded absolute mongod path is gone; the binary is located or the service is used
- [ ] The harness still refuses any database URL that is not its own local mongod
- [ ] A full golden-master run completes in CI and its output matches the run on a developer machine
- [ ] The provenance stamp still identifies the code the run was made from
