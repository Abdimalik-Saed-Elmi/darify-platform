# M2 `m2-financial-manager` re-taken as the CONTROL for `m2-financial-admin` — **28 of 28 compared, FAIL, and the same signature on an independent lane**

**26 November 2026, 08:18–08:4x.** This lane was not taken as a claim. **It was taken as the
control**, and it is the reason the `m2-financial-admin` finding is a property of the mechanism
rather than of one lane.

> **Routes compared this cycle: 28 here, 28 in `m2-financial-admin`. Neither is creditable: both
> verdicts are FAIL and the coverage tool refuses to read coverage off a FAIL.**

## Said plainly: this lane was NOT free by ruling F

**It has a committed claim file** (`expected-differences-financial-manager.json`) **and a committed
comparator report** — `docs/docs/findings/M2-coverage-artifacts-0018/m2-financial-manager-comparator-report.json`
on `land-0800` and `m2-coverage-lane3`, verdict **PASS**, taken 25 Nov 18:33Z. Its branch was also
moved **at 05:33 this morning** by the other session (`cb53c121`, *"the money map completed both
ways, a fifth declared difference"*). **So it is claimed, and this run does not claim it.**

**Nothing of that lane's was touched.** A new branch at its own commit `cb53c121`, a new worktree,
mongod **27271** on a dbpath that did not exist, MongoDB `m2_financial_manager_mongo` loaded again
from `sukaan_b23_test`, PostgreSQL **`m2_financial_manager_retake_pg0818`** dropped and created from
empty, harness ports **4671 / 4672**. Both sides stated their identity out of their live connection
before a request was put (`harness-identities.txt`).

## The verdicts

| step | verdict | how it was read |
|---|---|---|
| the baseline `0001` + `apply-raw-ddl.js` | **PASS** | `07-raw-ddl.json`, exit 0 |
| **load 1 vs load 2** | **byte-identical** | `cmp` over the two measurements — row counts **and** in-PostgreSQL sha256 over `to_jsonb(row)::text`, a zero-byte diff over 40 tables |
| `legacy_id` coverage | **PASS** | exit 0: 40 declared models, 1 declared exempt, every table equal to its source count |
| **the comparator, run 1** | **FAIL, exit 1, report `verdict` agrees** | both channels read separately |
| **the comparator, run 2** | **FAIL, exit 1** | same two databases, two minutes later |
| `judge-moved-classes --prove` | **13 of 13 as wanted, exit 0** | its own JSON report |

**174 comparisons over 28 read routes, `coverage.unplanned` and `coverage.foreign` both empty,
`money.comparedExactly: true`, `epsilonUsed: false`.**

## The control's result, and it is the whole point

```
FAIL (0 undeclared, 0 stale, 0 changed, 0 unhashed, 40 class(es) moved, 0 stale class(es),
      0 uncompared route(s), 0 stale rule(s))
```

**Forty moved classes. Zero undeclared differences. Every one of the forty on ONE route:
`GET /api/v1/manager/financial/invoices`. 39 of the 40 are index-keyed; the fortieth is
`/data/(order)`.** All forty reproduced byte-identically on the second pass against the same two
databases.

**That is the same number, the same composition and the same single route as `m2-financial-admin` —
a different lane, a different role, a different request plan, a different declared set, written by
a different worker.** Two independent lanes do not meet the same forty-class failure on the same
shape of route by coincidence. **The defect is in keying a declared class member by its array index
on a list whose `ORDER BY` is not total**, and this lane's own header names the cause before the
fact: `invoiceDate desc` alone does not order the invoices.

The two lanes differ in which direction the membership moved — here **24 shrank and 12 grew**, in
`admin/financial` **21 grew and 3 shrank** — which is what an arbitrary order does, and not what a
data change does.

## What this does NOT claim

**It does not withdraw the lane's PASS of 25 November, and it does not replace it.** That report is
in git, it is recomputable, and it is one of the six PASS reports that compute today's 164 of 452.
**What this run shows is that re-taking the same lane on a correctly built pair of databases
contradicts its declaration** — which is a fact about the declaration mechanism, not about this
lane's correctness.

**It re-declares nothing.** 40 classes on a money route is a money verdict and it belongs to a
reviewer who did not write it.

Full reasoning, the three explanations ruled out by measurement, and the judge:
`docs/docs/findings/M2-financial-admin-retake-0818/README.md` on `m2-financial-admin-retake-0818`.

**This run's scratch is gone:** mongod 27271 shut down and the port confirmed free, its dbpath
removed, `m2_financial_manager_retake_pg0818` dropped, both harness listeners stopped by port.
