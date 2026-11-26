# Coverage over EVERY committed PASS report in git — **164 of 452, not 62**

**26 November 2026, 08:2x.** Computed by `coverage-all-groups.mjs`, exit **0**, verdict **PASS**.
`coverage-six-lanes.json` is the run; `coverage-six-lanes.log` is its output; `provenance.txt`
names every input by ref, path, git blob id and sha256 of the bytes.

```
TOTAL | 452 reads | 164 compared | 51 reviewer-free | 23 identical-but-not-a-pass | 90 declared | 288 UNREACHED
groups: 13 finished · 0 SAMPLED · 87 UNTOUCHED, of 100
1350 comparisons, 4484 declared differences
```

## Why the figure the loop has been reporting was low, and it was nobody's dishonesty

Every cycle has computed coverage **over its own reports only**, because a lane's reports live on a
lane's branch and `coverage-all-groups.mjs` is given `--report` paths. So 00:18 read 28, and 07:35
read 62 — *"28 → 62 of 452"* — while **six lanes' PASS reports were already in git, on six different
refs.** Put the six in one run and the judge accepts all of them: no route is counted twice
(`coverage.twice` empty across the set), no lane serves a route the inventory does not own, and the
inventory's own `totals.reads` agrees with what it enumerates.

**164 is not a new claim. It is the number the evidence already in git computes to.**

| lane | ref the report is committed on | read routes | verdict | taken |
|---|---|---|---|---|
| `m2-core-admin` | `m2-core-admin-retake-0735` | 34 | PASS | 26 Nov 05:00Z |
| `m2-financial-manager` | `land-0800` (and `m2-coverage-lane3`) | 28 | PASS | 25 Nov 18:33Z |
| `m2-hrm-branches` | `m2-hrm-branches` | 28 | PASS | 26 Nov 04:50Z |
| `m2-admin-reports` | `m2-reports-admin` | 23 | PASS | 26 Nov 05:02Z |
| `m2-reports-manager` | `m2-reports-manager` | 23 | PASS | 26 Nov 04:48Z |
| `m2-sales-settings` | `m2-sales-settings` | 28 | PASS | 26 Nov 05:03Z |
| **total** | **six refs** | **164** | | |

Each lane's **final** run was taken — the post-plant or `verdict/` report where a lane recorded
several. `m2-core-admin`'s sha256 in `provenance.txt` is
`fbf454842aa15b8df7069c1722200bb0a8db96ed4c07ed927184c357afc0d527`, which is the figure that lane's
own README quotes: the provenance is checkable against a page written by somebody else.

## What is NOT in the 164

- **`m2-accounting` (27 routes) and `m2-core-manager` (27).** Both have committed reports and both
  carry verdict **FAIL** — the 04:18 and 05:18/06:18 re-takes. Coverage cannot be read off a FAIL.
- **`m2-financial-admin` (28) and `m2-financial-manager` re-taken (28), this cycle.** Both FAIL.
- **288 read routes across 87 groups that nothing has ever asked a question of.**

## The caveat that matters, and it is this cycle's own finding

All six of these reports were taken on **one pair of databases each**. This cycle re-took two lanes
on freshly built pairs and both contradicted their own declarations — 40 classes each, every one on
a list route with no total order (see `../M2-financial-admin-retake-0818/README.md`). **So "PASS"
on a lane that was never re-taken means "its declarations matched the pair of databases they were
recorded on", which is weaker than it reads.** The 164 is the honest arithmetic over what is in
git; it is not a claim that all 164 would pass a re-take.

## Reproducing it

```
node apps/api/scripts/m2/coverage-all-groups.mjs \
  --report <each of the six, extracted with git show> \
  --out coverage-six-lanes.json
```
