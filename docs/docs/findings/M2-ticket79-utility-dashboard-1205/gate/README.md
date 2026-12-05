# `node scripts/coverage-across-refs.mjs` — three runs, each with its own exit code

The gate reads **every ref under `refs/heads` AND `refs/remotes/origin`** (`coverage-across-refs.mjs`
line 14), so setting a branch aside locally does nothing while it is pushed, and the ref set in a
working repository holds other workers' branches too. PR #59's third round established the only
technique that answers "main alone" honestly, and it is the one used here: **a clone that cannot hold
any other ref.**

```
git clone -c core.longpaths=true --single-branch --branch main --no-tags \
  https://github.com/Abdimalik-Saed-Elmi/darify-platform.git C:/dev/t79-gate-clone
```

`core.longpaths` is set **in the clone command**, before the first run, not afterwards.
`clone-refs.txt` is the clone's ref list at the time of the quote: `refs/heads/main`,
`refs/remotes/origin/main` and `refs/remotes/origin/HEAD` all at `4ccd655f`, plus — for run B only —
`refs/remotes/origin/fix/79-utility-dashboard` at `a8e1f70f`. Nothing else exists in it.

| run | ref set | held file in the tree | ANSWERING IDENTICALLY | owner-ruled | held | **COVERED** | exit | output |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **A** | main alone | `origin/main`'s, **5** holds | 443 | 9 of 9 | 5 of 5 | **447** | **0** | `run-A-main-alone-clone.txt` |
| **C** | main alone, **this branch's held file swapped in** and nothing else changed | this branch's, **4** holds | 443 | 9 of 9 | 4 of 4 | **448** | **0** | `run-C-main-refs-with-this-branchs-held-file.txt` |
| **B** | main **plus this branch** (`fix/79-utility-dashboard` at `a8e1f70f`) | this branch's, **4** holds | 443 | 9 of 9 | 4 of 4 | **448** | **0** | `run-B-main-plus-this-branch.txt` |

## The attribution, and it is not flattering to the reports

**COVERED 447 → 448, and the +1 is the hold removal. All of it.**

**Run B equals run C exactly.** `ANSWERING IDENTICALLY` is **443 in all three runs** — with this
branch and without it. The two PASS comparator reports this branch commits add **nothing** to that
figure, and the reason is worth stating rather than hiding: `/api/v1/utility/dashboard` was ALREADY
status-clean in a committed PASS report, as **403 on both sides**. The gate counts "statuses agree and
no 5xx", and two refusals agree. **What changed is not that the route started serving; it is that the
403 was not the whole truth about it** — which is precisely the owner's 5 December ruling, and
precisely why the hold existed. This branch earns its +1 by discharging the hold, and the three-run
arithmetic is what makes that visible instead of letting the reports claim it.

Run B's `sum of per-lane PASS counts` is **1356** against runs A and C's **904**, which is the
cross-check that the gate really is reading this branch's two reports in run B — it reads them, and
they still move no route into ANSWERING IDENTICALLY.

## MAIN IS 447, NOT THE 444 THIS TICKET WAS BRIEFED WITH

The brief for ticket 79 said "main measures COVERED 444 of 452 with 5 holds". **Run A, on a clone
that holds nothing but main, says 447 with 5 holds, exit 0.** The 444 is PR #59's *pre-merge* figure;
PR #59 then merged and its three releases are on main. The sibling worker on ticket 64 measures the
same **447** in its own PR title, independently. This is the exact trap PR #59's own gate README
warns about — "the brief's 442 is stale" — one round later, and the lesson is the same: the figure
has to be re-measured in the cycle that quotes it, never inherited.

## Every run exited 0

None took the gate's exit-3 path (its fail-loud path for a report it cannot read), so no figure above
was computed on a partial read of the reports.
