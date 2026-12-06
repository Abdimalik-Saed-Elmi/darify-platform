# Batch A's tree verdicts say TREE MOVED - read line by line, the move is one untracked doc

Batch A (`maintenance-suppliers`, `financial-admin`, `owner-tenant-financials`, started 22:54:36 on
5 Dec) ran while `rerun-1205/THE-ROSTER-AND-ITS-RESOURCES.md` was written into the worktree
**untracked**. `run-lane.sh` hashes `git status --porcelain`, so all three lanes' `00-tree-verdict.txt`
say `TREE MOVED`.

Diffing `00-tree-before.txt` against `00-tree-after.txt` for each lane gives **exactly two changed
lines, both the `dirty=` line** (`e3b0c442...` = the empty status, before; `50cfac14...`, after).
`HEAD=75be1271...` and the `git hash-object` of every guarded file - `apply-raw-ddl.js`, the lane's
driver, `retake-port66-lane.sh`, the lane's `expected-differences-*.json`, `scripts/held-routes.json`,
`scripts/owner-ruled-differences.json` - are **identical** before and after. No file a lane reads
moved, so the three runs are read as sound.

| lane | wrapper exit | reading |
|---|---|---|
| `maintenance-suppliers` | 0 | PASS, two runs stable. `07-raw-ddl.json` lists `0002`, `0003`, `0004` (133 of 133 statements applied) and `collation: PASS` (64 of 64 text columns `C`), `generatedCompanions: PASS` (16 of 16) - so the three routes PR #68 released hold **with** the DDL they depend on. |
| `owner-tenant-financials` | 0 | PASS, two runs stable. |
| `financial-admin` (attempt 1) | **2** | **CANNOT ANSWER - not a verdict.** Run 1 reported PASS (345 comparisons); run 2's comparator threw `TypeError: fetch failed` at 23:04:22 and wrote no report. The Mongo-side harness's log stops at 23:03:51 mid-sequence, yet the process was still alive and answering afterwards, so this was a stalled request, not a dead server. The machine had ~2 GB physical / 4.4 GB virtual memory free with a sibling session's mongod and node processes also running. The summary line's `verdict PASS` is **run 1's** report, read by the wrapper; the exit code 2 is the verdict. Kept as `financial-admin-attempt1/`; the lane is re-run as `financial-admin/`. |
