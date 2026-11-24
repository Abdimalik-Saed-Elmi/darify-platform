# 02 — Make the whole-suite gate answer for itself

**What to build:** The whole-suite gate stops returning a verdict nobody can act on. Today item I is built and pushed at `origin/spike/b24-prisma-align` `6977d46` and cannot land: the gate returned `pass: false` with exit 1 while 317 of 317 files and 3,392 tests passed, two shards exiting 1 with green JSON on `[vitest-worker]: Timeout calling "onTaskUpdate"`. The reporter and the exit code disagreeing is a failure, not a question, and this is the first stop condition in the plan.

**Blocked by:** None - can start immediately.

**Status:** ready-for-agent

- [ ] F7a: the two pinned suites re-run on the skewed pair, with the ~2.4x timing recorded, so the machine and the engine are distinguished
- [ ] F7b: the control gate run on the base commit, and item I lands only if the base fails the same way and the branch is clean
- [ ] F7c: the `package.json` one directory above the worktrees no longer changes the answer, and the new dev packages are named with a verdict on whether any runs at install
- [ ] The gate's exit code and its JSON reporter agree, proven both ways
- [ ] A planted failure still reddens it afterwards
