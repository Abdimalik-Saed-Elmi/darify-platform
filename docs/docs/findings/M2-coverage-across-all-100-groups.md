# M2 coverage, across the whole inventory — **28 of 452 have a report behind them**, not 144

**26 November 2026, 00:18–01:0x.** The owner asked for one thing in M2's report:

> **"Coverage per group — compared, identical, declared, unreached. A group that compares 40 of its
> 81 has sampled."**

**Here it is, computed across all 100 read groups.** And the number is smaller than the five lanes'
commit messages, for a reason that is the finding:

| | measured |
|---|---|
| read routes in the inventory | **452**, across **100** groups |
| **compared, with a surviving comparator report behind it** | **28** |
| **UNREACHED** | **424** |
| groups **finished** · **SAMPLED** · **UNTOUCHED** | **1** · **0** · **99** |
| reviewer-free (identical **and** 2xx both sides) | **10** |
| identical but a **matched error** — no data compared | **5** |
| declared — each needs a reviewer | **13** |
| comparisons · declared differences | 174 · 1,371 |

```
# gate m2-coverage-all-groups  verdict PASS  M2 done-when met: NO
# inventory: 452 read route(s) across 100 group(s)
# report: lane m2-financial-manager verdict PASS takenAt 2026-11-25T18:33:15.939Z
#         - 174 request(s) over 28 read route(s)
group|routes|compared|reviewer-free|matched-error|declared|UNREACHED|state|lane(s)
manager/financial|28|28|10|5|13|0|finished|m2-financial-manager
TOTAL|452|28|10|5|13|424||
# groups: 1 finished · 0 SAMPLED · 99 UNTOUCHED, of 100
```

---

## THE FINDING: four of the five lanes' reports do not exist, so 116 route claims have no file

**Five lanes committed a verdict yesterday. Four of them left nothing behind to compute coverage
from:**

| lane | its commit says | `.m2out` on disk | `comparator-report.json` anywhere | countable |
|---|---|---|---|---|
| `m2-core-admin` `56cb9943` | 34 of 34 compared, PASS, 0 unreached | **gone** | **0** | **no** |
| `m2-core-manager` `1f2dd4de` | 27 of 27 compared, PASS, 0 unreached | **gone** | **0** | **no** |
| `m2-accounting` `5732b991` | 27 of 27 compared, 2 reviewer-free | **gone** | **0** | **no** |
| `m2-financial-admin` `237c4e9a` | 28 of 28 compared, PASS, 0 unreached | **gone** | **0** | **no** |
| `m2-financial-manager` `3312b0ba` | 28 of 28, PASS, 0 unreached, 10 reviewer-free | **present** | **6** | **YES** |

**Not one comparator report is committed in any of the five branches.** `git ls-files` across all
five finds no comparator report; the reports were written into an untracked `.m2out/`, and four of
those five directories no longer exist. Checked by name at depth ≤ 3 in every `m2-*` worktree:
`m2-financial-manager` has 6, the other four have 0.

**So the project's own standing rule lands on its own M2 report.** From the 22:18 page:

> *the 18:18 cycle left NO artifact behind any number in its finding … so every measurement was
> re-taken.*

**116 of the 144 compared-route claims are in exactly that position tonight.** They are not
disbelieved — four lanes plainly ran, and their committed `expected-differences-*.json` files name
24, 24, 23 and 17 distinct `/api/v1` paths respectively, which no lane could have recorded without
running. **But a declared-differences file names only the routes that DIFFERED.** It cannot say how
many routes were compared, how many were identical, or how many were unreached — **which is the
whole of what the owner asked for.** Those three numbers were only ever in the report.

**What this costs, stated plainly:** re-running four lanes to recover numbers that were already
measured. **What it costs to prevent:** committing one JSON file per lane, which is what this cycle
did for the one that survived.

## The one report that survived is preserved, by hash

`docs/docs/findings/M2-coverage-artifacts-0018/m2-financial-manager-comparator-report.json`,
copied out of the other worker's untracked `.m2out/verdict4/` **before it could go the way of the
other four**, byte-identical at the source:

```
5adaf5c728958ddc16b676fc644cd31be93894e59817557ecdc10e2f1a26a64b  (source)
5adaf5c728958ddc16b676fc644cd31be93894e59817557ecdc10e2f1a26a64b  (committed copy)
```

**Its own numbers were not trusted on their face either.** It carries `lane: m2-financial-manager`,
`verdict: PASS`, `takenAt: 2026-11-25T18:33:15.939Z`, 28 read routes, 174 comparisons — **and the
coverage script, which has never seen that lane's own classification, independently reproduces its
split: 10 reviewer-free and 13 declared, the same two numbers `split2.txt` printed.** Two routes to
one answer.

**One difference in the two readings, and it is a narrowing rather than a disagreement.** That lane
reported `same-error 1` and `mixed 4` separately; this script counts all five as **matched-error**,
because a route answering `200/200` on half its comparisons and `404/404` on the rest is not
identical-and-2xx, and the owner's unlock gives the reviewer-free pass only to the latter. **Both
readings agree the reviewer-free count is 10 and neither counts those five in it.**

A second trap the file itself ruled out: the `.m2out/m1c2/m1c-report.json` sitting beside it, whose
mtime is 21:34 and looks newest, is **lane `m1c`, 6 read routes** — M1c's regression re-proof, not a
lane report. Reading coverage off it would have published 6 routes as the money lane's.

---

## The script, and it is proved before any number from it is believed

`apps/api/scripts/m2/coverage-all-groups.mjs`. The existing `coverage-table.mjs` already does this
**for one lane, against the group names on its command line** — and that is why it cannot answer
M2's done-when: **a lane told only its own group names can never report a group nobody ran.** The
391 untouched routes are invisible to it by construction. This script is handed the **inventory**
and told nothing about which groups were attempted, so an unrun group reads as **100% UNREACHED**
rather than as an absence.

**Four conditions make the measurement unsound rather than merely incomplete, and each fails it:**

1. a report whose own `verdict` is not PASS — coverage is not read off a run that did not pass;
2. **two lanes with requests to the same route** — it would be counted twice and coverage would read
   higher than it is;
3. a lane serving a route **the inventory does not own** — the denominator would be wrong, and the
   denominator is the number;
4. the inventory's `totals.reads` disagreeing with the paths it itself enumerates.

**UNREACHED > 0 is not one of them.** It is the answer, not the failure — so `verdict` and `m2Done`
are two separate fields, and `--require-complete` is what ties an exit code to M2's done-when. A
future gate asserting *"M2 is finished"* passes that flag; a run that wants today's number does not.

**Proved both ways, through the same `judge()` the real run uses — 9 of 9 as wanted, exit 0:**

| the synthetic input | what the judge must say |
|---|---|
| two routes, one identical 2xx, one with differences | PASS · compared 2 · reviewer-free 1 · declared 1 · finished |
| **no reports at all** | **PASS** · 452-shaped UNREACHED · `m2Done false` · UNTOUCHED |
| a lane whose own verdict is FAIL | **FAIL** `report-not-pass` |
| **two lanes claiming the same route** | **FAIL** `contested-route` |
| a route no group owns | **FAIL** `foreign-route`, **and never counted** |
| a route served with **no request** | PASS · **UNREACHED, not compared** · SAMPLED |
| `totals.reads` 99 against 2 enumerated paths | **FAIL** `inventory-totals-disagree` |
| identical but a **matched 500** | PASS · matched-error 1, **reviewer-free unchanged** |
| one group part-compared, another untouched | PASS · 1 SAMPLED · 1 UNTOUCHED · 0 finished |

**The verdict is the report's JSON `verdict` field and the exit code, never a line of this prose.**
`--prove` writes its own JSON report too. A missing file, unreadable JSON or an unknown argument
exits **2 — CANNOT ANSWER**, which is never a verdict. *That path was confirmed by accident:* a
first attempt at the plant below wrote to a Git-Bash `/tmp` path that reached Node as `C:\tmp`, the
file was never written, and **the run said `CANNOT ANSWER (2)` rather than reporting a table.**

### The plant goes on the side of the claim

**The claim this script makes is "the table is computed from the report, not typed."** So the plant
goes **in the report**: every request to one route — `manager/financial/invoices/kpis` — removed
from a copy, leaving the route still listed in `routeTable.readRoutes`. If the table were typed, or
read the route table instead of the requests, nothing would move.

| | real report | planted copy |
|---|---|---|
| `manager/financial` | `28\|28\|10\|5\|13\|0\|finished` | **`28\|27\|9\|5\|13\|1\|SAMPLED`** |
| TOTAL compared / UNREACHED | 28 / 424 | **27 / 425** |
| groups finished | 1 | **0** |
| `--require-complete` exit | **0** | **1** |

**The route moved to UNREACHED and the group lost the word `finished`** — the precise distinction
the owner's *"a group that compares 40 of its 81 has sampled"* turns on. The source report is
unaltered, by hash: `5adaf5c7…a64b` before the plant and `5adaf5c7…a64b` after.

## What M2 needs next, as a list rather than a feeling

- **Four lanes' reports re-taken and COMMITTED** — `m2-core-admin`, `m2-core-manager`,
  `m2-accounting`, `m2-financial-admin`. Each is a re-run of a lane that already passed, so it is
  cheap in thinking and dear only in machine time. **With them, this table's TOTAL becomes 144 of
  452 and five groups read finished.**
- **A gate that refuses a lane verdict with no report beside it.** The fault is not that four
  reports were lost; it is that a lane could publish `0 unreached` with nothing on disk to check it
  against. One existence check, on the side of the claim.
- **95 groups, 308 routes, never attempted.** At the measured 2 workers and one group per worker per
  session, that is the shape of the remaining work, and it is now a list.

## Where it stands against M2's own done-when

> **"Done when: every read route either answers identically or carries a difference declared by
> name, content and reason — and the unreached count is zero."**

**Not met, and the honest reading is 28 of 452 rather than 144 of 452** — because a coverage number
is only as good as the report it is computed from, and tonight 116 of those routes have no report.
`--require-complete` makes that an exit code whenever somebody wants it to be one.
