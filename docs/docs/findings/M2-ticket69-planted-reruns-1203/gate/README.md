# `node scripts/coverage-across-refs.mjs` — THREE RUNS, each with its own exit code

Run from the ticket-69 worktree on 3 December 2026. Refs at the quote: `refs-at-quote.txt`
(this branch `0f507883`, `origin/main` `6d250afe`). Every number below is the gate's own stdout;
nothing is grepped from prose, and each run's exit code is recorded.

| run | ref set | held file in the tree | ANSWERING IDENTICALLY | owner-ruled | held | **COVERED** | exit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | every ref the gate walks **with this branch's ref deleted** | `origin/main`'s, 10 holds | 443 | 9 of 9 | 10 of 10 | **442** | 0 |
| C | the same ref set, **this branch's held file swapped in** and nothing else changed | this branch's, 7 holds | 443 | 9 of 9 | 7 of 7 | **445** | 0 |
| B | that ref set **plus this branch** (`fix/69-planted-reruns` at `0f507883`) | this branch's, 7 holds | 443 | 9 of 9 | 7 of 7 | **445** | 0 |

## The attribution, and it is not flattering to the reports

**COVERED 442 -> 445, and all +3 are the three hold removals.** Run B equals run C exactly: the four
PASS comparator reports this branch commits add **nothing** to ANSWERING IDENTICALLY (443 in all
three runs), because every route they compare was already status-clean in some other ref's PASS
report. What this branch earns, it earns by proving that three held routes may stop being held - not
by making a route serve that did not serve.

**ANSWERING IDENTICALLY is 443, not the 442 this ticket was briefed with**, and that is true WITHOUT
this branch (run A). The brief's 442 is stale: other refs the gate walks - among them the sibling
worker's pushed `origin/fix/72-invoice-tiebreak` and `fix/73-manager-assignment` - had already lifted
it. Runs A and C are what separate that from this branch's own work; taking only A and B would have
let this branch claim a route it did not recover.

## How runs A and C were taken

`coverage-across-refs.mjs` reads every ref under `refs/heads` and `refs/remotes/origin`, so a local
branch counts whether or not it is pushed - and the ref set includes several other workers' local and
pushed branches, which is why runs A and C set aside THIS branch only and change nothing else. The
technique is the one PR #54's review established (`findings/M2-manager-assignment-1203/gate/`): the
branch commit was copied to `refs/ticket69/aside` (outside `refs/heads`, which the gate does not
read), HEAD was detached onto it, `fix/69-planted-reruns` was deleted, the gate was run twice - once
with this branch's `scripts/held-routes.json` in the tree (run C), once with `origin/main`'s checked
out over it (run A) - and then the branch was recreated at the same sha `0f507883`, the held file
restored from the saved ref, and the safety ref deleted. No commit was rewritten and nothing was
lost: `git diff HEAD -- scripts/held-routes.json` is empty afterwards, and HEAD is `0f507883`.

The gate exited **0** on all three runs. It never took its exit-3 path (the fail-loud path for a
report it cannot read), so no run was computed on a partial read of the reports.
