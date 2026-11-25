# 14 — The PowerShell gates answer in CI

**What to build:** The queue gate and its prover run on the CI runner from their new home in `docs/`, so a gate does not live in a repository the workflow never checks out.

**Blocked by:** 12 - CI on real Postgres and a mongod replica set, **for the CI claim only.** Split on 25 November 2026: the gates' move into `docs/` and their verdict-from-an-exit-code shape need nothing; only *answering in CI* consumes 12 (`DEPENDENCIES.md`).

- [ ] The queue gate runs in CI and returns the same verdict it returns locally for the same queue file
- [ ] Its prover runs in CI and demonstrates the gate catches a queue with no live row
- [ ] The gate judges from a reporter or an exit code, never from grepped human output
- [ ] A gate that cannot run exits non-zero and says so
