# `node scripts/coverage-across-refs.mjs` — the arithmetic, two runs and their exit codes

| run | ref set and checked-out tree | ANSWERING IDENTICALLY | owner-ruled | held | **COVERED** | exit |
| --- | --- | --- | --- | --- | --- | --- |
| **B** | every ref, run from `C:/dev/darify-platform` at `origin/main` **4ccd655f** (PR #59 and PR #60 both landed), so `held-routes.json` is **MAIN'S — 5 holds** | 443 | 9 of 9 | 5 of 5 | **447** | 0 |
| **C** | the **same ref set**, run from `C:/dev/t64-wt` with `fix/64-text-collation` checked out, so `held-routes.json` is **THIS BRANCH — 2 holds** | 443 | 9 of 9 | 2 of 2 | **450** | 0 |

**This branch is worth exactly +3, and all three are hold releases:**

- `/api/v1/admin/suppliers` — `listSuppliers`, text collation order, `take: 500`
- `/api/v1/manager/suppliers` — the same handler under the manager portal, `take: 500`
- `/api/v1/admin/supplier-accounts` — text collation order on the Supplier rows

ANSWERING IDENTICALLY does **not** move (443 in both runs) and that is the honest shape of this
change: all three routes were already status-clean and already counted as ANSWERING IDENTICALLY —
they were **held out** of COVERED because their differences were DECLARED. Removing the hold is the
whole delta. Nothing here is earned by a route that started serving.

## Why this is two runs and not three, and how the single variable is isolated

The gate reads routes from the **union of every ref** under `refs/heads` and `refs/remotes/origin`,
but it reads `held-routes.json` and `owner-ruled-differences.json` from **beside the script itself**
— the checked-out working tree. So the two inputs come from different places, and they have to be
attributed differently.

**Run B is NOT a single-branch clone**, and PR #61's review was right to want that said plainly: it
is the FULL ref union with main's `held-routes.json` checked out. The one-variable comparison is
therefore "same ref set, holds 5 → 2", which is a better isolation than deleting refs would be, for
the reason below.

- The **route union is identical** in both runs. `fix/64-text-collation` is present as a ref in run
  B as well, and the gate's own incremental table shows it contributing **+0 new routes**. That is
  why run B does not need the branch deleted to be main's number: the branch adds no route, and
  deleting a ref to prove a figure that the gate itself prints is ceremony.
- The **only variable between B and C is the checked-out `held-routes.json`**, 5 holds against 2.
  That is exactly the thing this PR changes, so the +3 is attributed to it and to nothing else.

**Main's figure moved under me while this branch was in flight, and the earlier number in this
ticket's own history is stale.** When this work started, `origin/main` was `19a33b71` with **8
holds** and measured **444**. PR #60 (`8e8ec8ad`) then merged tickets 78 and 79 — two ticket
documents, no code — and PR #59 (`4ccd655f`) merged ticket 69, releasing three ticket-69 holds and
re-citing the fourth to ticket 77, which took main from 8 holds to 5 and from 444 to **447**. PR
#59's own merge says the same ("444 -> 447, +3 all holds"). Run B above is that 447 re-measured
rather than quoted, which is what makes run C's +3 a delta against today's main and not against a
number from two days ago.

An earlier run in this ticket's history reported 447 for *this branch* — that was taken before PR
#59 merged, when this branch's `held-routes.json` still carried the four ticket-69 entries it had
inherited. It is superseded by run C.

## What is left held, and it is not this ticket's

Two entries, both untouched by this change:

- `/api/v1/utility/dashboard` — issue #40 / ticket 59 follow-up (the inline `isSet` exposure)
- `/api/v1/admin/reports/occupancy-vacancy` — ticket 77, the F11 fix, re-cited there by PR #59

So with this PR landed, Phase 1 stands at **COVERED 450 of 452** with **2 holds**.
