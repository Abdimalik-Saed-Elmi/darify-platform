# 02 — the money-writer register

**The claim, in one sentence:** every site under `src/` that **creates a money record** is accounted
for on a line of `KNOWN_MONEY_WRITERS`, with a basis that names a guard this code actually has — so a
twelfth money writer cannot be added silently (ruling I, the owner, 14 November 2026).

**Entry point:**

```
npx vitest run src/architecture/money-writers.test.ts \
               --reporter=json --outputFile.json=<file>
```

cwd: the **api root** — `C:\dev\sukaan-wt\b26-gate` at baseline, `C:\dev\darify-platform\apps\api`
in the monorepo. Run directly, never through `scripts/suite-shards.js`.

**Carried:** YES — nothing differed.

## What is in this gate

- `src/architecture/money-writers.test.ts` — the 21 cases
- `src/architecture/money-writers.ts` — the sweep (`findMoneyWriterSites`, `moneyWriterFailures`,
  `isScannedFile`, `MONEY_MODELS`, `PM_GUARDS`, `ASSOC_MONEY_MODELS`)
- `src/architecture/known-money-writers.ts` — the pinned register

The register is checked in four directions, so it can fail by being too small *or* too large: a site
not on the list; a listed site that no longer writes money (stale); an entry whose basis says
nothing; a basis naming a guard that does not exist (`money-writers.ts`, the `moneyWriterFailures`
doc comment).

### Why no path fix was needed, measured rather than assumed

The sweep's reach is decided by `isScannedFile` at `money-writers.ts:215-223`, which tests **string
prefixes on a repo-relative path** — `src/`, `.ts`, not `.test.ts`, not `src/test-support/`, not
`src/prisma/`, not `src/architecture/`. Those relative paths come from `load-repo.ts`:

```
load-repo.ts:10   export const REPO_ROOT = path.resolve(__dirname, "..", "..");
load-repo.ts:53   walk(path.join(REPO_ROOT, "src"));
load-repo.ts:48   const rel = path.relative(REPO_ROOT, abs).split(path.sep).join("/");
```

`__dirname` is `<api root>/src/architecture`, so two levels up is **the api root** — in the monorepo
that is `apps/api`, which is exactly where the api's `src/` now lives. The paths the sweep sees are
therefore still `src/…` and never `apps/api/src/…`, and `isScannedFile`'s `startsWith("src/")` holds
unchanged. This was the hazard worth measuring and it resolves correctly by construction, not by
luck: `REPO_ROOT` is anchored to the module's own location, not to a cwd and not to a git root.

**Nothing in this gate shells out to `git`.** Grepped before anything was run:
`grep -rn "execSync\|spawnSync\|child_process" src/architecture/*.ts` returns **no match**. So the
repository-root-versus-cwd asymmetry in `git diff` / `git ls-files` / `git show <rev>:path` — the most
likely cause of a changed verdict in the monorepo — cannot reach this gate at all.

### Ticket 02's four files are not on this gate's path

From `git diff --name-status 324c21c` in `C:\dev\sukaan-wt\b26-gate`:

```
A  scripts/gate-classify.js
A  scripts/prove-gate-says-which.mjs
M  scripts/suite-shards.js
A  scripts/unhandled-reporter.mjs
```

Two independent reasons none of them is on this gate's path:

1. **Location** — all four are under `scripts/`, and `isScannedFile` returns `false` for anything
   that does not start with `src/` (`money-writers.ts:216`).
2. **Extension** — all four are `.js`/`.mjs`, and the sweep takes only `.ts`
   (`money-writers.ts:217`; `load-repo.ts:20` the same).

And the gate is invoked directly, so the modified `suite-shards.js` never executes. The verdicts
below are identical, so no pristine `324c21cc` worktree was needed.

## Baseline — `C:\dev\sukaan-wt\b26-gate`, `324c21cc` + ticket 02's four `scripts/` files

| | |
|---|---|
| exit code | **0** (`BASE02_EXIT`, captured on its own line before anything else ran) |
| artifact | `C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\bab64bb1-56e8-4d6a-a64d-bb8f0933d568\scratchpad\l3a\base-02.json` |
| `success` | `true` |
| `numTotalTestSuites` / `numPassedTestSuites` / `numFailedTestSuites` | 4 / 4 / 0 |
| `numTotalTests` / `numPassedTests` / `numFailedTests` | 21 / 21 / 0 |
| `numPendingTestSuites` · `numPendingTests` · `numTodoTests` | 0 · 0 · **0 — nothing skipped** |
| per file | `src/architecture/money-writers.test.ts` 21 tests, 0 not-passed |

## In the monorepo — `C:\dev\darify-platform`, `b77c40f8`, cwd `apps/api`

| | |
|---|---|
| exit code | **0** (`MONO02_EXIT`) |
| artifact | `C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\bab64bb1-56e8-4d6a-a64d-bb8f0933d568\scratchpad\l3a\mono-02.json` |
| `success` | `true` |
| `numTotalTestSuites` / `numPassedTestSuites` / `numFailedTestSuites` | 4 / 4 / 0 |
| `numTotalTests` / `numPassedTests` / `numFailedTests` | 21 / 21 / 0 |
| `numPendingTestSuites` · `numPendingTests` · `numTodoTests` | 0 · 0 · **0** |
| per file | identical to baseline |

Exit code and `success` **agree** in both runs.

The three gate files were hash-compared across the two trees before either run, with
`git hash-object`, not with `git status` or an mtime:

```
src/architecture/money-writers.test.ts       4ac6453b82e0e8efafdbc61a393bd51f7f31ffdf  SAME
src/architecture/money-writers.ts            3637b1cd6e862824911a28458c7dc1f7d7627d5a  SAME
src/architecture/known-money-writers.ts      bc7e7dd30dd8bc9f43c4f69df2fd789a6d7faa3a  SAME
```

The register is pinned **per site**, so an identical verdict here also says the sweep found the same
set of sites in the same files at the same line numbers in both trees — a changed `src/` would have
shown up as a new or stale entry, not as the same 21 green cases.

## The difference, and the fix

**Nothing differed.** Same exit code, same `success`, same nine count fields. No path fix, no config
change, no file edited to make this gate carry.

The monorepo-only esbuild warning about `@sukaan/tsconfig/base.json` (the root `tsconfig.json`
extending a pnpm-workspace package the npm-lockfile install does not place) is present on this run,
which exits 0, so it is cosmetic. It is a tickets 10/11 note.

## The plant

**The sentence the plant is on the side of:** *"this money write is on no line of the register."*
The claim is about **a money write that is not in the register**, so the plant adds a real money
write and leaves the register alone. Adding a register line for a site that does not exist would
have tested the stale-entry direction instead — a real direction of this gate, but not this gate's
headline claim, and the test file already covers it in-memory at case 4.

The three in-file cases named `FAILS on a planted…` do their planting **in memory**, by appending to
the array `readSourceFiles()` returned. That proves the checker, not the sweep. This plant is a
**real file on disk**, so it has to be found by `readSourceFiles()` walking `REPO_ROOT/src` in the
monorepo layout — which is the thing link 3 is actually asking about.

**The plant:** a new file, `apps/api/src/services/financial/l3a-plant-unregistered-writer.service.ts`,
in a directory the sweep is supposed to reach (`src/`, `.ts`, not a test, not `src/architecture/`):

```ts
import prisma from "@/lib/prisma";

export async function l3aPlantChargesTheFlat(companyId: string, unitId: string) {
  return prisma.invoice.create({ data: { companyId, unitId, rentAmount: 300 } as never });
}
```

`invoice` is the first entry of `MONEY_MODELS` (`money-writers.ts:66`).

**The assertion that it landed,** before the gate's result was believed:

```
ls -l   -> 211 bytes on disk
git hash-object -> ba77a25d5923858d227c3ddc1cd054bae65bcfef
grep -n "prisma.invoice.create" -> 4:  return prisma.invoice.create({ data: { … } as never });
```

and then, decisively, **the gate's own message names it** — which is the assertion that the *sweep*
reached it in the monorepo layout, not merely that the file exists.

**The gate's verdict with it in** — `…\scratchpad\l3a\plant-02.json`, monorepo, `b77c40f8`:

| | |
|---|---|
| exit code | **1** |
| `success` | **`false`** |
| suites | 4 total, 2 passed, **2 failed** |
| tests | 21 total, 15 passed, **6 failed** |

The headline case's message, copied from the artifact:

```
AssertionError: src/services/financial/l3a-plant-unregistered-writer.service.ts:4 creates a money
record (invoice) in l3aPlantChargesTheFlat, and is on no line of KNOWN_MONEY_WRITERS. Ruling I:
every money writer is accounted for in writing. Add it with the guard that protects it, or with why
none is needed.: expected [ Array(1) ] to deeply equal []
```

It names the **file, the line (4), the model (`invoice`) and the enclosing function** — so the path
is reported as `src/…`, not `apps/api/src/…`, confirming `REPO_ROOT` resolved to `apps/api` as
measured above. Six of 21 went red rather than one because the other five cases layer their own
perturbation on top of a repository the gate expects to be clean; that is the suite's shape, not
noise. Exit code and `success` agree.

**The removal, and the proof it is gone:**

```
rm src/services/financial/l3a-plant-unregistered-writer.service.ts
test -e …                      -> NO
git status --porcelain (repo root, C:\dev\darify-platform)
                               -> no file of mine in the tree
```

**The gate green again** — `…\scratchpad\l3a\unplant-02.json`, monorepo, `b77c40f8`: exit **0**,
`success: true`, 4/4 suites, **21/21 tests**, 0 failed, 0 pending, 0 todo. Identical to `mono-02.json`.

## Its own prover, if it has one

No separate `--self-test` or `prove-*` script. This gate's prover is **built into the suite**: three
of the 21 cases exist only to prove the check can fail, and the test file says so in its header —
*"If that case ever stops failing, the check has stopped working."*

| the case | what it proves | monorepo verdict in `mono-02.json` |
|---|---|---|
| `FAILS on a planted ungated money writer — the whole point of the check` | a new unregistered writer is refused | passed |
| `FAILS on a second money writer added to a file that already has a guarded one` | the pin is per **site**, not per file | passed |
| `fails on a stale entry: a listed site that writes no money any more` | the register may only shrink honestly | passed |
| `fails on an entry whose basis says nothing` | a basis that protects nothing is refused | passed |
| `fails on a basis that names a guard which does not exist` | the named guard must exist | passed |
| `does not count a money write shown inside a comment` | no phantom site nobody can ever delete | passed |

All six are green in the monorepo, so the gate's own self-proofs carried across with it. **They do
not replace the plant above**, because every one of them perturbs an in-memory copy of
`readSourceFiles()` and so cannot tell whether the sweep still reads the right directory after the
move. The on-disk plant is what proves that.

## Note for tickets 10 and 11, not a link-3 result

No `turbo run` form of this gate exists. `apps/api`'s `test` script is
`node scripts/suite-shards.js && npm run -s test:business-day`, and `turbo.json`'s `test` task
(`cache: false`) runs that; so Turborepo reaches this gate only through `suite-shards.js`, which
link 3 is not run through and which is one of ticket 02's four refused files.
