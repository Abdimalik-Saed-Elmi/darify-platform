# `node scripts/coverage-across-refs.mjs` — four runs, each with its own exit code

Every number below is the gate's own stdout, and every run's exit code is recorded in its file. The
house arithmetic is several runs because **the gate unions EVERY ref under `refs/heads` and
`refs/remotes/origin`**, so a number is only "main's" when the unmerged branches are set aside — and
there are several on this machine today, including a sibling worker's `fix/69-planted-reruns`.

| run | ref set | where it was run | ANSWERING IDENTICALLY | owner-ruled | held | **COVERED** | exit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **A** | `main` ALONE, nothing else — a fresh `--single-branch` clone of `main` at `6d250afe` | `C:/dev/t72-gate-clone` | 443 | 9 of 9 | 10 of 10 | **442** | 0 |
| **A2** | all refs on this machine, this branch included, **before** the holds were released | `C:/dev/t72-wt` | 443 | 9 of 9 | 10 of 10 | **442** | 0 |
| **B** | `main` + **this branch only** (`fix/72-invoice-tiebreak` at `28c40949`), fetched into the same clean clone | `C:/dev/t72-gate-clone` | 443 | 9 of 9 | **8 of 8** | **444** | 0 |
| **C** | all refs on this machine, this branch included, after the release | `C:/dev/t72-wt` | 443 | 9 of 9 | 8 of 8 | **444** | 0 |

## The attribution, honestly

**Main alone measures COVERED 442 today** (run A, at `6d250afe`), with 10 holds. That is measured in
a clone that holds `main` and nothing else, which is the only way to say "main's number" while this
machine carries half a dozen unmerged branches.

**This branch is worth exactly +2, and both come from the two holds it releases** (run B):

- DISTINCT routes ANSWERING IDENTICALLY: **443 → 443, unchanged.** The two invoice routes were
  already answering identically (200/200 on every request); what kept them out of COVERED was the
  hold, not the serving.
- held on fix tickets: **10 → 8** — `/api/v1/manager/financial/invoices` and
  `/api/v1/admin/financial/invoices`, and nothing else.
- COVERED: **442 → 444.**

**Run A2 is why run B was needed.** Taken from this worktree with every ref in the union and this
branch's four PASS runs already committed, A2 still reads 442: the lane reports alone move nothing,
because a held route is subtracted whatever its reports say. The gate holds BY ROUTE, not by report.
So the +2 is the hold release, and the four from-nothing PASS runs are what EARNS it rather than what
scores it.

**Run C is the same measurement from this worktree over every ref**, which is the number a reader
standing in this worktree will see. It is reported separately from B on purpose: with a sibling's
branch in the union, a figure from this worktree cannot be attributed to this branch alone, and
`fix/69-planted-reruns` will release four more holds of its own. As it happens run C reads **444 as
well**, identical to run B in every line: the sibling's branch carries no new reports yet (234, the
same as main) and has not released its holds, so today it adds nothing to the union. That is a fact
about today, not an attribution - which is why B exists.

Run B was taken with this branch at `28c40949`. The two commits after it add only this findings
directory's documents - no comparator report and no gate file - so they cannot move a figure the gate
computes from reports, held routes and rulings; run C, taken at the later tip, reads the same 444.

## How run A was taken (no ref of this repository was deleted or rewritten)

    git clone --single-branch --branch main --no-tags C:/dev/darify-platform C:/dev/t72-gate-clone
    cd C:/dev/t72-gate-clone && git config core.longpaths true     # before the first gate run
    node scripts/coverage-across-refs.mjs

`git for-each-ref` in that clone lists `refs/heads/main` and `refs/remotes/origin/main` only, and its
HEAD is `6d250afe` — the clone's own log records both. Run B then fetched this branch into the same
clone and checked it out, so the only difference between A and B is this branch (and the branch's own
`held-routes.json`, which is the point).

`core.longpaths true` was set in the clone BEFORE its first gate run, on the standing instruction
that a gate exiting 3 ("cannot read or parse") is the fail-loud path and is to be fixed rather than
worked around. No run here exited 3, and none exited anything but 0.
