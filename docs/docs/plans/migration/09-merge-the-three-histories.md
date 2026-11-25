# 09 — Merge the three histories into one repository

**What to build:** One repository holding all 643 commits, with `git log --follow` working through the move. The two code repositories and the docs repository are each rewritten into their subdirectory and the three unrelated histories merged. The API comes from `origin/phase-0/boundaries` and the web from `origin/spike/b21-ui`; `main` travels too, because it is the characterisation baseline and not the product. See ADR-052.

**Blocked by:** 08 - The monorepo skeleton. The old edge on 01 was deleted on 25 November 2026: **a merge reads local history.** Pushing and tagging protects that history from being lost, which is worth doing and is not an input this merge consumes - none of `git merge`, `git read-tree` or the subtree graft reads a remote. (01 is since complete, so the edge is moot either way; what makes it *not a dependency* is the sentence above, not 01's state.) See `DEPENDENCIES.md`.

- [ ] `git filter-repo --to-subdirectory-filter` applied per repository: api to `apps/api`, web to `apps/web`, docs to `docs/`
- [ ] The three histories are merged into one root and every pre-existing branch is reachable
- [ ] The source ref for each app is recorded in the merge commit message
- [ ] A tree comparison proves the move changed no file's content - 'not one line of logic' is a measurement, not a claim
- [ ] `git log --follow` on a file crosses the move
- [ ] **Every commit in the monorepo carries the `noreply` author form.** The rewrite changes every SHA anyway, so this costs nothing extra here and is the only free moment it will ever have (ruled 24 Nov 13:30 §1). Measured before the merge: **482 commits carry `abdimaliksaedelmi@gmail.com`** and 8 carry `shiriyeid@gmail.com`, against 96 already on `Abdimalik-Saed-Elmi@users.noreply.github.com`
- [ ] The three old repositories are **archived with their SHAs intact**, so every finding that cites one — `75e345e`, `324c21cc`, `6977d46`, `fcf7f55`, `bb33179` — still resolves. Archive, never delete
- [ ] A check proves no commit in the new history carries a personal address, and it reddens on a planted commit that does
