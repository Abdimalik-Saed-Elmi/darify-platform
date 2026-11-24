# 44 — F7 / the Prisma skew: closed as Tier 3, with the finding kept

**What to build:** Nothing. **This is a closure note, not a build ticket**, and it is here so the finding has a home in the migration's own index rather than only in a findings file. The owner's ruling of 24 November 2026, 14:15: *"F7 / the Prisma skew: Tier 3 - stop. PostgreSQL deletes this problem. Keep the finding, close the item."* **Why PostgreSQL deletes it:** the skew's whole harm was a Prisma CLI and client at two different versions generating and running one Mongo client, and tickets 17 to 22 replace that client's database with PostgreSQL behind a single declared, pinned toolchain installed once in the monorepo - so there is no second resolution path left to disagree with the first. Queue row X3.

**Blocked by:** None - closed, no work.

- [ ] Nothing is built, polished or re-reviewed on the old stack for this item - that is the ruling, and a later cycle re-opening it is the defect
- [ ] The finding survives the migration: `docs/findings/F7-the-prisma-skew-aligned.md` and `docs/findings/F7-the-review-NOT-FIT.md` are carried into `docs/` by ticket 09's history merge, with their SHAs still resolving
- [ ] The one thing the skew taught that is **not** closed is carried by ticket 02, not by this note: a gate must not answer differently on two machines, and `C:\dev\sukaan-wt\node_modules` made **thirteen** worktrees answer from a Prisma one directory up (measured in `docs/findings/L5-renewed-count-and-F7c-the-parent-package.md`, not the two the ruling assumed)
- [ ] The monorepo declares one exact version per tool, not a caret, and installs once - the shape ticket 08 and ticket 09 already set up, recorded here as the reason this item needs nothing of its own

## The finding, kept

Measured on `spike/b24-prisma-align`, three commits on `origin/spike/b19-int` `b5cce93`, pushed at `origin/spike/b24-prisma-align` `6977d46`, with `31b4b68` fixing two of the review's defects.

- **The skew was real.** Declared in all four api worktrees and in the docs repository's `Backend/package.json`: `"@prisma/client": "^6.19.0"` against `"prisma": "^6.12.0"`. Installed uniformly: **CLI 6.12.0, client 6.19.2** - two declared ranges for two packages that must be one version, with the generator seven minors behind the client it generates.
- **The alignment worked and changed nothing it should not.** Both pinned exactly to `6.19.2`, which is what was already installed, so only the CLI moved. All three engine hashes agreed afterwards and `prisma generate` exited 0, read directly and not through a pipe. The six driver behaviours were re-measured on the **skewed** pair first and then the aligned pair, on a mongod this cycle started itself.
- **It did not land, and the reason is not the skew.** The whole-suite gate returned `pass: false` with exit 1 while 317 of 317 files and 3,392 tests passed, two shards exiting 1 on green JSON with `[vitest-worker]: Timeout calling "onTaskUpdate"` - the fault recorded in `docs/findings/U-exit-code-disagrees-with-the-reporter.md`, which is ticket 02's subject.
- **An independent review returned NOT FIT TO LAND**, and its third defect is the one that mattered: a **2.4x slowdown on the aligned pair** sitting in the item's own artifacts and unreported by the author - summed assertion time quota 3,358 ms to 8,005 ms (2.38x) and reslink 2,594 ms to 6,377 ms (2.46x), every one of the 14 cases slower in the same session on the same mongod five minutes apart - which is the cost-concentration mechanism the gate's timeout is blamed on. The review's own caveat is kept: **not proven as cause**. **Read the costs, not only the pass counts.**
- **F7c was ruled on the wrong mechanism and corrected.** Node walks `node_modules` directories upward and never consults an ancestor's `package.json`, so pinning that file changes nothing; deleting `C:\dev\sukaan-wt\node_modules` is the only change that stops the capture. And it captured **thirteen** worktrees, not two. The parent's `package.json` contents went onto the record before it was deleted.
- **`giget` is not there - closed.** The three install-time scripts are Prisma's own engine fetches.
