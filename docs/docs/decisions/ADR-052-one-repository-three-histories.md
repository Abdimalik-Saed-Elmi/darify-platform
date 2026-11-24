# ADR-052 — One repository: three histories merged with filter-repo, docs included

**Date:** 2026-11-24
**Status:** accepted
**Builds on:** ADR-051.

**Question.** The migration brief describes P1 as moving `Backend/` → `apps/api` and `Frontend/` → `apps/web`. Measured, these are **three independent git repositories**, nested but not submodules: `sukaan-docs` at the root tracks nothing under either folder (`git ls-files Backend` returns 0), `Backend/` is `sukaan-api`, `Frontend/` is `sukaan-web`. What becomes of the three histories, and does the docs repository join?

**Answer.** One repository. Each code repository is cloned and rewritten with `git filter-repo --to-subdirectory-filter apps/api` (and `apps/web`), the docs repository likewise to `docs/`, and the three unrelated histories are merged into the new root. All 643 commits stay reachable and `git log --follow` works through the move.

**The docs repository joins.** An ADR and the code it governs can then land in one commit, and `queue-has-next.ps1` — a gate — sits beside the other gates instead of in a repository the CI does not check out. GitHub Actions carries `paths-ignore` for documentation-only pushes, because the owner loop commits about nineteen times a day (131 commits in the seven days to 24 November).

**Which tree moves, since the brief does not say.** Both working trees sit on `main`, and in both repositories `main` is the 6 November baseline with no commits since — `main...origin/phase-0/boundaries` is `0 441`, and for the web `main...origin/spike/b21-ui` is `0 202`. The system is `origin/phase-0/boundaries` for the API and `origin/spike/b21-ui` for the web. `main` travels too: it is the characterisation baseline, not the product.

**Considered options.**
- `git subtree add` is the closest alternative: it keeps the original SHAs reachable with no rewrite, so every SHA quoted in a findings document still resolves inside the monorepo. It was not chosen because paths before the graft stay at the old root, and because P8 archives rather than deletes the old repositories, so an old SHA stays resolvable where it was written.
- A fresh repository with the files copied in was rejected. The gates would survive it — the characterisation expectations are checked-in JSON under `__characterisation__/`, and only `scripts/golden-master/run.ts` touches git at all, for a `rev-parse --short HEAD` provenance stamp — but 643 commits of reasoning would stay behind, and that stamp would point at a SHA with nothing behind it.
- Leaving the docs repository separate was rejected. "One repository" would be false, an ADR could never land with the change it governs, and a gate would live outside the repository the gate runs in.

**What changed because of it.** P1 is a history merge with a named source ref per app, not a folder move, and P0 must push and tag before it. Measured at 24 November: **79 branches have no upstream** — 77 in `sukaan-api`, `main` among them, 2 in `sukaan-web`, plus 4 web branches ahead of theirs — and **13 of 145 worktrees are dirty**: 109 worktrees in `sukaan-api` and **36 in `sukaan-web`**, which the brief's "all 109 worktrees" omitted. Every tip is tagged `pre-migration/<branch>` and verified with `git ls-remote`, never with a local ref.
