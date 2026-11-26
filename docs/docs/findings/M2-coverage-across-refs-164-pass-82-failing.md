# Coverage, computed across every ref: **164 PASS · 82 surveyed but FAILING · 206 never attempted**

**26 November 2026.** `node scripts/coverage-across-refs.mjs` unions the routes each **committed**
comparator report says it compared, across every local and remote branch, preferring `origin/<lane>`
over a stale local. It counts **distinct routes**, because summing lanes double-counts.

| | routes |
|---|---|
| in a committed **PASS** report | **164** |
| in some committed report, but **only ever a FAIL** | **82** |
| in any committed report | 246 |
| **never attempted** | **206** |
| sum of per-lane PASS counts — the double-counted figure | 192 |

**The 28 that prove why you cannot sum lanes:** `m2-coverage-lane3` contributes **0 new routes** —
its 28 are `land-0800`'s 28. Adding lane totals gives 192 for a set of 164.

## The 82 are the cheapest coverage available, and they are not failing on behaviour

Seven lanes hold a committed report and **every one of their reports is FAIL**:

| lane | routes |
|---|---|
| `m2-global-auth-0918` | 28 |
| `m2-inventory-supply-0918` | 28 |
| `m2-financial-admin-retake-0818` | 28 |
| `m2-financial-manager-retake-0818` | 28 |
| `m2-accounting-retake-lane3` | 27 |
| `m2-cm-order-control-lane3` | 27 |
| `m2-core-manager-retake-lane3` | 27 |

Five of those are **re-takes of the lanes whose reports were lost** to an untracked `.m2out/`. The
re-take restored the evidence and **did not restore the verdict** — the owner's own page records why:
*"its FAIL is four declarations that expired at midnight"* and *"its FAIL is three declarations that
cannot say what they declared."*

**So these 82 routes have been migrated, served, requested and compared. They fail on declaration
hygiene, not on the port.** That is the owner's ruling G — *pin the request; a declaration that
expires by the clock fails for a reason that has nothing to do with the code* — and it is worth
**82 routes for the price of fixing declarations**, against 28 for the price of a new lane.

**Ranking the three ways to buy coverage, cheapest first:**

1. **Fix the declarations on the seven FAIL lanes — 82 routes**, already migrated and compared.
2. **The `isSet` translation — ~34 routes** that answer 500 on PostgreSQL and have never had their
   money bodies compared at all. In flight.
3. **A new lane — ~22-28 routes** for a full fixture, migration, plant and declaration set.

## What this script is for

It answers *"where are we"* in one command, from evidence, with no session's memory involved. Nine
cycles reported 28, then 62, then 102, because each counted what it had just run. **A total is
gathered across refs or it is not a total.**

It counts only PASS reports on purpose: a planted FAIL run proves the plant, not the coverage. Both
numbers are printed so the gap is visible rather than implied.
