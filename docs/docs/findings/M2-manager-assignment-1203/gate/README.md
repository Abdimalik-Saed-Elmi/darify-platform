# `node scripts/coverage-across-refs.mjs` — THREE RUNS, each with its own exit code

The house arithmetic (PR #54's review ruling: "the coverage arithmetic is THREE RUNS"). Every number
below is the gate's own stdout; none is grepped from prose, and each run's exit code is recorded.

| run | ref set | ANSWERING IDENTICALLY | owner-ruled | held | **COVERED** | exit |
| --- | --- | --- | --- | --- | --- | --- |
| A | all refs at `6d314959`, **before PR #54 merged**, before this branch existed | 442 | 9 of 9 | 9 of 9 | **442** | 0 |
| B | all refs at `a519788a` (= `origin/main` today, PR #53 + #54 merged), **this branch set aside** | 442 | 9 of 9 | 10 of 10 | **441** | 0 |
| C | the same ref set **plus this branch** (`fix/73-manager-assignment` at `2e72acde`) | 443 | 9 of 9 | 10 of 10 | **442** | 0 |

## What this corrects

**Main measures COVERED 441 today, not 442.** The 442 figure was true at run A, before PR #54
merged. PR #54 added the tenth hold — `/api/v1/admin/financial/invoices`, ticket 72 — and a hold is
subtracted from COVERED, so main fell 442 → **441**. PR #54's own merge commit says as much
("baseline 434, main 442, this branch 441"): the 441 it measured on its branch is what main became
when it landed.

**This branch is worth exactly +1**, and it is this route:

- ANSWERING IDENTICALLY **442 → 443** — `/api/v1/manager/units/:unitId/assignment` stops being
  status-clean-but-5xx and starts answering 200/200 on all 42 of its requests
- COVERED **441 → 442**
- the route is in neither `scripts/held-routes.json` nor `scripts/owner-ruled-differences.json`, so
  nothing is subtracted and no ruling is counted on its behalf — it is earned by serving

Run B is how run C's +1 is attributed to this branch rather than to PR #54's merge. Taking only A
and C would have shown 442 → 442 and hidden both moves: a hold added and a route recovered.

## How run B was taken

`coverage-across-refs.mjs` reads every ref under `refs/heads` and `refs/remotes/origin`, so a local
branch counts whether or not it is pushed. To measure main alone, the branch commit was copied to
`refs/ticket73/aside` (outside `refs/heads`, which the gate does not read), HEAD was detached onto
it, `fix/73-manager-assignment` was deleted, the gate was run, and the branch was then recreated at
the same sha `2e72acde` and the safety ref deleted. No commit was rewritten and nothing was lost.
