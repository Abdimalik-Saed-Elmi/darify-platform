# 09 — Merge the three histories into one repository

**What to build:** One repository holding all 643 commits, with `git log --follow` working through the move. The two code repositories and the docs repository are each rewritten into their subdirectory and the three unrelated histories merged. The API comes from `origin/phase-0/boundaries` and the web from `origin/spike/b21-ui`; `main` travels too, because it is the characterisation baseline and not the product. See ADR-052.

**Blocked by:** 01 - Push and tag everything; 08 - The monorepo skeleton.

**Status:** ready-for-agent

- [ ] `git filter-repo --to-subdirectory-filter` applied per repository: api to `apps/api`, web to `apps/web`, docs to `docs/`
- [ ] The three histories are merged into one root and every pre-existing branch is reachable
- [ ] The source ref for each app is recorded in the merge commit message
- [ ] A tree comparison proves the move changed no file's content - 'not one line of logic' is a measurement, not a claim
- [ ] `git log --follow` on a file crosses the move
