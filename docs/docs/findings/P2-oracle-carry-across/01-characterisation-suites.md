# 01 — the characterisation suites

**The claim, in one sentence:** the responses these eight platform→core read sites and the two pm
routes produce are **byte-for-byte the ones recorded on the base commit** (ADR-018), so a rewrite
that changes one is a decision somebody makes rather than something that happens.

**Entry point:**

```
npx vitest run src/controller/global/company-core-lists.characterisation.test.ts \
               src/routes/admin/pm-routes-characterisation.test.ts \
               --reporter=json --outputFile.json=<file>
```

cwd: the **api root** — `C:\dev\sukaan-wt\b26-gate` at baseline, `C:\dev\darify-platform\apps\api`
in the monorepo. Run directly, never through `scripts/suite-shards.js`.

**Carried:** YES — nothing differed.

## What is in this gate

Two test files and ten recorded JSON fixtures:

- `src/controller/global/company-core-lists.characterisation.test.ts` — 8 tests, sites 1–8
- `src/routes/admin/pm-routes-characterisation.test.ts` — 2 tests
- `src/controller/global/__characterisation__/*.json` — 8 recorded responses
- `src/routes/admin/__fixtures__/pm-routes-at-9fad621.json`,
  `pm-routes-at-b12-integration.json` — the two the second file reads

### Why no path fix was needed, measured rather than assumed

Both fixture lookups are **relative to the test file**, not to a repo root or a cwd, so moving the
api under `apps/api` cannot reach them:

| site | the path it builds | resolves against |
|---|---|---|
| `company-core-lists.characterisation.test.ts:163` | `` `./__characterisation__/company-core-lists.${name}.json` `` | the test file (vitest `toMatchFileSnapshot`) |
| `pm-routes-characterisation.test.ts:124` | `path.join(__dirname, "__fixtures__", "pm-routes-at-b12-integration.json")` | `__dirname` = the test file's own directory |

Neither suite shells out to `git`. `pm-routes-characterisation.test.ts:63-66` **mocks
`child_process`** (`execSync` returns an empty buffer), so the one import of it in the tree under
test cannot reach a real `git`, and the repository-root-versus-cwd asymmetry that changes `git`
output in the monorepo has no way into this gate's answer.

### Ticket 02's four files are not on this gate's path

`git diff --name-only 324c21c` in `C:\dev\sukaan-wt\b26-gate` gives exactly four files, and
`--name-status` gives their kinds:

```
A  scripts/gate-classify.js
A  scripts/prove-gate-says-which.mjs
M  scripts/suite-shards.js
A  scripts/unhandled-reporter.mjs
```

All four are `.js`/`.mjs` under `scripts/`. This gate reads only its own two test files and its ten
`.json` fixtures, and is invoked directly rather than through `suite-shards.js`, so none of the four
is on its path. The verdicts below are identical, so no pristine `324c21cc` worktree was needed.

## Baseline — `C:\dev\sukaan-wt\b26-gate`, `324c21cc` + ticket 02's four `scripts/` files

| | |
|---|---|
| exit code | **0** (`BASE01_EXIT`, captured on its own line before anything else ran) |
| artifact | `C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\bab64bb1-56e8-4d6a-a64d-bb8f0933d568\scratchpad\l3a\base-01.json` |
| `success` | `true` |
| `numTotalTestSuites` / `numPassedTestSuites` / `numFailedTestSuites` | 4 / 4 / 0 |
| `numTotalTests` / `numPassedTests` / `numFailedTests` | 10 / 10 / 0 |
| `numPendingTestSuites` · `numPendingTests` · `numTodoTests` | 0 · 0 · **0 — nothing skipped** |
| per file | `company-core-lists.characterisation.test.ts` 8 tests, 0 not-passed · `pm-routes-characterisation.test.ts` 2 tests, 0 not-passed |

## In the monorepo — `C:\dev\darify-platform`, `b77c40f8`, cwd `apps/api`

| | |
|---|---|
| exit code | **0** (`MONO01_EXIT`) |
| artifact | `C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\bab64bb1-56e8-4d6a-a64d-bb8f0933d568\scratchpad\l3a\mono-01.json` |
| `success` | `true` |
| `numTotalTestSuites` / `numPassedTestSuites` / `numFailedTestSuites` | 4 / 4 / 0 |
| `numTotalTests` / `numPassedTests` / `numFailedTests` | 10 / 10 / 0 |
| `numPendingTestSuites` · `numPendingTests` · `numTodoTests` | 0 · 0 · **0** |
| per file | identical to baseline, file for file and count for count |

Exit code and `success` **agree** in both runs.

The five gate files were hash-compared across the two trees before either run, with
`git hash-object`, not with `git status` or an mtime:

```
src/controller/global/company-core-lists.characterisation.test.ts  219598e0…  SAME
src/routes/admin/pm-routes-characterisation.test.ts                5195190c…  SAME
```

## The difference, and the fix

**Nothing differed.** Same exit code, same `success`, same nine count fields, same two test files
with the same per-file test counts. No path fix, no config change, no file edited to make this gate
carry.

One cosmetic monorepo-only line on stderr, present on runs that exit 0 and therefore not the cause
of anything:

```
▲ [WARNING] Cannot find base config file "@sukaan/tsconfig/base.json" [tsconfig.json]
    ../../tsconfig.json:3:13
```

That is the **monorepo root** `tsconfig.json` extending a pnpm-workspace package that the npm-lockfile
install does not place. esbuild warns and proceeds; it changes no verdict. It belongs to the
pnpm/Turborepo unification (tickets 10 and 11), not to this gate.

## The plant

**The sentence the plant is on the side of:** *"the response this handler produces is the one that
was recorded."* Two sides exist — the recording and the producer. The gate's own words are *"the
proof that their responses stay frozen"*, so the thing under guard is the **produced response**, and
the regression it exists to catch is a code change that moves it. **I planted on the producing
side.** Editing a fixture would have proved the converse — that the gate notices someone editing its
own baseline — which is a different and weaker claim.

**The plant:** `apps/api/src/controller/global/company/CompanyController.ts:774`, inside
`getCompanyBranches`, the metric that site 6 records:

```diff
-          totalUnits: building.units.length,
+          totalUnits: building.units.length + 1,
```

**The assertion that it landed — and the first attempt that did not.** A `perl -i` one-liner
reported success and changed nothing: `git hash-object` before and after were both
`211082eb1ea7ab62cef77a58c1b9b0b0f5816e71`. The file has **mixed CRLF/LF line terminators**, so the
anchored pattern never matched. Had the gate been run at that point it would have passed, and a plant
that failed to apply is indistinguishable from a guard that holds. Re-planted line-exactly with
`awk`, then asserted three ways before the gate was run at all:

```
sed -n '774p'  ->           totalUnits: building.units.length + 1,
git hash-object -> f1f1e00b071f6a212a9d012da14e4a5e1af65037   (HEAD: 211082eb…)  CHANGED
git diff --numstat -> 1  1  apps/api/src/controller/.../CompanyController.ts
```

**The gate's verdict with it in** — `…\scratchpad\l3a\plant-01.json`, monorepo, `b77c40f8`:

| | |
|---|---|
| exit code | **1** |
| `success` | **`false`** |
| suites | 4 total, 2 passed, **2 failed** |
| tests | 10 total, 9 passed, **1 failed** |
| the failing test | `site 6: GET /company/branches/:id keeps buildings, staff and unit metrics` |
| the message | ``Error: Snapshot `… site 6: GET /company/branches/:id keeps buildings, staff and unit metrics 1` mismatched`` |

The gate reddened on **exactly the one site** whose recorded response the plant moved, and the other
seven stayed green. Exit code and `success` agree.

**The removal, and the proof it is gone.** Restored from a byte copy taken before the plant:

```
cmp -s CompanyController.ts <pre-plant copy>   -> YES, byte-identical
git hash-object -> 211082eb1ea7ab62cef77a58c1b9b0b0f5816e71
git rev-parse HEAD:apps/api/src/controller/global/company/CompanyController.ts
                -> 211082eb1ea7ab62cef77a58c1b9b0b0f5816e71   MATCH
```

**No fixture was rewritten by the red run** — checked individually rather than assumed, because a
snapshot runner that decides to update its own baseline would turn this gate into a no-op. All ten,
`git hash-object` against `git rev-parse HEAD:apps/api/<path>`:

```
SAME  __characterisation__/company-core-lists.site1-billing.json
SAME  __characterisation__/company-core-lists.site2-setup.json
SAME  __characterisation__/company-core-lists.site3-get.json
SAME  __characterisation__/company-core-lists.site4-get-by-id-A.json
SAME  __characterisation__/company-core-lists.site4-get-by-id-B.json
SAME  __characterisation__/company-core-lists.site5-report.json
SAME  __characterisation__/company-core-lists.site6-branches.json
SAME  __characterisation__/company-core-lists.site7-8-reports.json
SAME  __fixtures__/pm-routes-at-9fad621.json
SAME  __fixtures__/pm-routes-at-b12-integration.json
```

**The gate green again** — `…\scratchpad\l3a\unplant-01.json`, monorepo, `b77c40f8`: exit **0**,
`success: true`, 4/4 suites, **10/10 tests**, 0 failed, 0 pending, 0 todo. Identical to `mono-01.json`.

## Its own prover, if it has one

This gate ships **no** `--self-test` or `prove-*` script of its own; it is a pair of plain vitest
files. The nearest thing to one is the mocked `child_process` at `pm-routes-characterisation.test.ts:63`,
which is an isolation device rather than a prover. The plant above is therefore the only proof that
this gate can fail, which is why it was planted on the producing side and asserted before it was
believed.

## Note for tickets 10 and 11, not a link-3 result

There is no `turbo run` form of *this gate*. `apps/api` exposes `test` =
`node scripts/suite-shards.js && npm run -s test:business-day`, and `turbo.json`'s `test` task
(`cache: false`) runs that whole-suite script. So `turbo run test --filter=…` would route through
`suite-shards.js`, which link 3 is explicitly not run through and which is in any case one of
ticket 02's four refused files. Whether the gate is reachable through Turborepo is tickets 10/11.
