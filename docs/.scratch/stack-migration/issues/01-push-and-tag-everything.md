# 01 — Push and tag every branch, worktree and tip

**What to build:** Every commit this project owns is on a remote and every tip is tagged, so nothing that follows can lose work. Measured on 24 November: 79 branches have no upstream (77 in sukaan-api, `main` among them, 2 in sukaan-web), 4 web branches are ahead of theirs, and 13 of 145 worktrees are dirty - 109 worktrees in sukaan-api and 36 in sukaan-web.

**Blocked by:** None - can start immediately.

**Status:** ready-for-agent

- [ ] Every local branch in all three repositories has an upstream and is pushed
- [ ] Each branch tip is tagged `pre-migration/<branch>`
- [ ] Every tag and branch is verified present with `git ls-remote`, never with a local ref
- [ ] `git status` is clean in all 145 worktrees, or each remaining dirty worktree is named with the reason
- [ ] The count of branches pushed and worktrees cleaned is copied from command output into the ticket
