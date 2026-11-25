# 03 — the architecture suite

**The claim, in one sentence:** on MongoDB this is the only enforcement of the Phase 0 area
boundaries there is — **no model, no stored or implied schema link, and no production import crosses
an area boundary the rules forbid**, except on a shrink-only allowlist, and the register, the mirror
snapshot and the schema agree with each other in both directions (ADR-001, ADR-019, ADR-020,
ADR-021, ADR-033, ADR-041).

**Entry point:**

```
npx vitest run src/architecture --reporter=json --outputFile.json=<file>
```

cwd: the **api root** — `C:\dev\sukaan-wt\b26-gate` at baseline, `C:\dev\darify-platform\apps\api`
in the monorepo. Run directly, never through `scripts/suite-shards.js`.

**Carried:** YES — the verdict is identical, and the one thing that is not identical to a *first*
baseline run reproduces identically **in the baseline tree itself** under the same machine load. See
"The difference, and the fix": it is item **U**, a filed, pre-existing, owner-level finding, and it
is not caused by the move. **Nothing was weakened to get here.**

## Which files I included in "the architecture suite", and why

**All thirteen `*.test.ts` in `src/architecture/`.** The reason is the suite's own instruction, at
`src/architecture/architecture.test.ts:4`:

```
 * Run alone with: npx vitest run src/architecture
```

The author names **the directory**, not a file list, as the way to run this suite alone. That makes
the directory the unit, and a judgement call about which of the thirteen "really" belong would be me
substituting my reading for the one written in the file. So the gate is the directory:

| file | tests |
|---|---|
| `architecture.test.ts` | 17 |
| `architecture-negative.test.ts` | 71 |
| `money-writers.test.ts` | 21 |
| `composition-root.test.ts` | 7 |
| `detached-promises.test.ts` | 10 |
| `occupancy-boundary.test.ts` | 13 |
| `unmapped-files.test.ts` | 5 |
| `user-email-write-sites.test.ts` | 9 |
| `unit-building-assertion.test.ts` | 4 |
| `entitlement-change-append-only.test.ts` | 3 |
| `brief9-gu-kernel.test.ts` | 6 |
| `brief11-s5-kernel.test.ts` | 13 |
| `brief17-p21-slice7.test.ts` | 14 |
| **total** | **193** |

`architecture.test.ts` and `architecture-negative.test.ts` are the core, and they are
**mutually dependent**: the negative file is where the proof that the positive file can fail lives,
so running either alone would be running half a gate.

**One deliberate overlap, declared:** `money-writers.test.ts` is in this directory, so gate 02's 21
tests are inside gate 03's 193. Gate 02 was *also* run on its own file, with its own artifact and
its own plant, so neither gate's verdict rests on the other's run.

## The path hazards, each one measured against the monorepo layout

Everything in this suite that touches the file system goes through **one** anchor:

```
load-repo.ts:10   export const REPO_ROOT = path.resolve(__dirname, "..", "..");
load-repo.ts:11   export const SCHEMA_PATH = path.join(REPO_ROOT, "prisma", "schema.prisma");
```

`__dirname` is `<api root>/src/architecture`, so two levels up is **the api root**. In the monorepo
that is `apps/api` — which is exactly where the api's `src/` and `prisma/` now live. The anchor is
tied to the module's own location, **not to a cwd and not to a git root**, which is why the move does
not reach it.

| hazard checked | what I found | verdict |
|---|---|---|
| `load-repo.ts` relative paths | `walk(path.join(REPO_ROOT, "src"))`; rel paths built with `path.relative(REPO_ROOT, abs)` → still `src/…`, never `apps/api/src/…` | holds |
| **`prisma-schema.ts` reaching for the schema by a repo-root path** | it does **not** touch the file system at all — it is a pure text parser, and its header says so (*"Pure: no file system access here"*). Grepped: no `fs` import. | **no path to fix** |
| **`schema-check.ts` likewise** | also pure — *"takes schema text and the register/rules/fixtures as arguments"*. No `fs` import. | **no path to fix** |
| who actually reads the schema | only `load-repo.ts:13 readSchema()`, via `SCHEMA_PATH` = `apps/api/prisma/schema.prisma`. **Confirmed present** (`ls prisma/` → `schema.prisma`). | holds |
| `code-area-map.ts` | no `fs`, no `__dirname`; it maps repo-relative path strings handed to it | holds |
| `mirror-snapshot.json` | consumed as an **ES import** (`architecture.test.ts:11`), resolved by the bundler relative to the importing file — not by a path prefix, so a prefix change cannot reach it | holds |
| `entitlement-change-append-only.test.ts:39-40` | `walk(REPO_ROOT/src)` **and** `walk(REPO_ROOT/scripts)`; `apps/api/scripts/` confirmed present (59 entries) | holds |
| `unit-building-assertion.test.ts:78` | `walk(REPO_ROOT/src)` | holds |
| **anything shelling out to `git`** | `grep -rn "execSync\|spawnSync\|child_process" src/architecture/*.ts` → **no match** | **the asymmetry cannot reach this gate** |

The `git` result is the important negative. The cwd-versus-repository-root asymmetry in
`git diff` / `git ls-files` / `git show <rev>:path` is the single most likely cause of a changed
verdict in a monorepo, and this suite is immune to it because it reads the tree with `fs` from an
anchor it computes itself. (I did observe the asymmetry directly while working — `git status` run at
`C:\dev\darify-platform` prints `apps/api/src/…` — it just has no way into this gate.)

### The measurement that actually proves the paths carried

Test counts alone would not prove the suite read the right files; a suite that found **nothing** could
also pass. `architecture.test.ts` prints its own derived census to stdout, and it is **identical in
both trees**, byte for byte:

```
[architecture] files: 676, mapped: 518 {"assoc":26,"core":52,"platform":118,"pm":124,"sales":20,
"utility":32,"books":54,"hr":11,"stock":21,"shop":10,"billing":22,"kernel":28},
unmapped: 158 (composition roots: 106, not yet mapped: 52)
```

Taken from `base-03b.console.log` (baseline, `324c21cc`) and from `mono-03b.console.log`,
`unplant-03.console.log` and `mono-03c.console.log` (monorepo, `b77c40f8`). Same 676 files, same 518
mapped, same twelve per-area counts, same 158 unmapped split the same way. `readSourceFiles()` reached
**exactly the same file set** after the move. And because the register check asserts
`AREA_REGISTER.length === schemaResult.schema.models.size`, a green run also proves
`apps/api/prisma/schema.prisma` was found and parsed — a wrong `SCHEMA_PATH` would have thrown
`ENOENT` at module load, not produced a passing test.

### Ticket 02's four files are not on this gate's path

From `git diff --name-status 324c21c` in `C:\dev\sukaan-wt\b26-gate`:

```
A  scripts/gate-classify.js
A  scripts/prove-gate-says-which.mjs
M  scripts/suite-shards.js
A  scripts/unhandled-reporter.mjs
```

The two walkers that reach `scripts/` at all take **`.ts` only** —
`entitlement-change-append-only.test.ts:33` (`entry.name.endsWith(".ts")`) and `load-repo.ts:20`. All
four files are `.js`/`.mjs`, so **none of the four is visible to any checker in this suite**, and the
gate is invoked directly so the modified `suite-shards.js` never executes. Measured, not assumed:
`find scripts -type f` gives 76 in the baseline and 73 in the monorepo (three additions, one
modification), and the census above is identical across the two anyway.

*Empirically confirmed for other carriers' files too:* `apps/api/prisma/schema.postgres.prisma` and
`apps/api/scripts/prove-verdict-is-this-runs.mjs` appeared in the working tree between my
`mono-03b` and `mono-03c` runs. The census is identical in both, so neither reached this gate —
`prisma/` is not walked, and `.mjs` is not read.

## Baseline — `C:\dev\sukaan-wt\b26-gate`, `324c21cc` + ticket 02's four `scripts/` files

Two runs, same tree, same ref, **nothing edited between them.**

| | run 1 (`BASE03_EXIT`) | run 2 (`BASE03B_EXIT`) |
|---|---|---|
| exit code | **0** | **1** |
| artifact | `…\scratchpad\l3a\base-03.json` | `…\scratchpad\l3a\base-03b.json` |
| `success` | `true` | `true` |
| suites total / passed / failed | 56 / 56 / 0 | 56 / 56 / 0 |
| tests total / passed / failed | **193 / 193 / 0** | **193 / 193 / 0** |
| pending suites · pending · todo | 0 · 0 · **0 — nothing skipped** | 0 · 0 · **0** |
| test files | 13, all passed | 13, all passed |
| unhandled errors | none | **1** — `[vitest-worker]: Timeout calling "onTaskUpdate"` |
| duration | — | 133.73s |

(Full artifact path prefix for both:
`C:\Users\hp\AppData\Local\Temp\claude\9038ca9e1ad8ef66\bab64bb1-56e8-4d6a-a64d-bb8f0933d568\scratchpad\l3a\`.)

## In the monorepo — `C:\dev\darify-platform`, `b77c40f8`, cwd `apps/api`

Four runs. Every one of them gives the same **content** verdict as the baseline.

| | `mono-03` | `mono-03b` | `unplant-03` | `mono-03c` |
|---|---|---|---|---|
| exit code | 1 | 1 | 1 | 1 |
| `success` | `true` | `true` | `true` | `true` |
| suites total / passed / failed | 56 / 56 / 0 | 56 / 56 / 0 | 56 / 56 / 0 | 56 / 56 / 0 |
| tests total / passed / failed | **193 / 193 / 0** | **193 / 193 / 0** | **193 / 193 / 0** | **193 / 193 / 0** |
| pending suites · pending · todo | 0 · 0 · **0** | 0 · 0 · **0** | 0 · 0 · **0** | 0 · 0 · **0** |
| test files | 13, all passed | 13, all passed | 13, all passed | 13, all passed |
| unhandled errors | 1 | 1 | 1 | 1 |
| duration | — | 78.38s | 105.40s | 98.70s |

Per-file test counts are identical to the baseline for all thirteen files (the table at the top of
this document; taken from `base-03.json` and `mono-03.json`).

## The difference, and the fix

**Every count is identical. What differs is the process exit code on the baseline's *first* run, and
it is not attributable to the move.**

### What the exit code is

`mono-03` was run with `--reporter=json` alone, and the artifact said `success: true`, 193/193, zero
failures, while the process exited **1**. Per the contract that is a **failure to report**, not a
question, so I report it: the JSON reporter has no field in which this class of fault can be
expressed. Re-run with `--reporter=default --reporter=json` (`mono-03b`), the named error is on
screen:

```
⎯⎯⎯⎯⎯⎯ Unhandled Errors ⎯⎯⎯⎯⎯⎯
Vitest caught 1 unhandled error during the test run.
Error: [vitest-worker]: Timeout calling "onTaskUpdate"
 ❯ Object.onTimeoutError node_modules/vitest/dist/chunks/rpc.-pEldfrD.js:53:10
 ❯ Timeout._onTimeout node_modules/vitest/dist/chunks/index.B521nVV-.js:59:62

 Test Files  13 passed (13)
      Tests  193 passed (193)
     Errors  1 error
```

### Why it is not the move, measured rather than argued

This is **item U**, already filed at
`docs/findings/U-exit-code-disagrees-with-the-reporter.md` (21 November 2026, FROM-OWNER 19 Nov
06:30 ruling 7) — *"an unhandled error during the run sets vitest's process exit code to 1, and the
JSON reporter has no field in which to say so… Status: explained and attributed. **Not yet clean**;
what remains is a gate decision and it is the owner's."* The suite predicts it too, in
`load-repo.ts`'s comment: *"with the cache and one file at a time, the suite stops exiting 1 on
vitest's 'Timeout calling onTaskUpdate' **on an idle machine**. It still times out when something
heavy runs beside it."*

The attribution measurement is the **baseline pair above**: `C:\dev\sukaan-wt\b26-gate` at
`324c21cc`, no file touched between the two runs, exit **0** on run 1 and exit **1** on run 2 with
the identical unhandled error and the identical 193/193. The exit code therefore **varies while the
repository content is held fixed**, which is sufficient to show it is not a function of the
repository layout. Run 2 was taken deliberately, while the machine was at **100% CPU with 18
concurrent `node` processes** (link 3's other carriers running their own gates) — the exact condition
`load-repo.ts` names. The slow case is visible in the artifact: `detached-promises.test.ts` alone
took **63.1s** of `mono-03b`'s 78.4s.

**What I could not measure, stated rather than reasoned about:** I did not obtain a monorepo run on a
quiet machine. The machine stayed at 100% CPU for the whole of my window — four monorepo attempts,
all under load, all exit 1 — because the other carriers hold it, and I cannot quiesce their work. So
the identity table above is complete on counts and **incomplete on the exit code in one cell**: the
monorepo has no exit-0 observation. What is proved is that the baseline produces both exit codes
from identical content, and that every content field is identical in both trees.

### The fix, and the fix I did not make

**No path fix was needed and none was made.** No file in `C:\dev\darify-platform` was edited for
this gate.

The repair for item U is a reporter that *has* a field for an unhandled error, plus a classifier that
tells `STARVED_WORKER` apart from a real failure — and that is precisely
`scripts/unhandled-reporter.mjs` + `scripts/gate-classify.js`, **two of ticket 02's four files, which
a reviewer refused and which are therefore not in the monorepo.** So the gap is known, owned and
already queued; it is not something link 3 discovered and not something link 3 should patch around.

I did **not** add `--pool=forks`, raise a timeout, pass `--dangerouslyIgnoreUnhandledErrors`, or wrap
the gate in anything that reads the counts instead of the exit code. Any of those would be *"declaring
a flag that turns red to green"*, which the contract forbids, and it would also destroy the one
channel that can see this class of fault.

**Why the flake does not mask a real failure in these artifacts:** it moves the exit code only.
A genuine violation moves `success` to `false` and `numFailedTests` off zero — demonstrated by the
plant below, which produced `success: false` and 2 failed tests under the *same* loaded machine. So
the two conditions are distinguishable in the artifact, and the gate's content verdict is readable
even while item U is open.

## The plant

**The sentence the plant is on the side of:** *"this import crosses an area boundary the rules
forbid."* The claim is about a **dependency that crosses a boundary**, so I planted an import — not a
syntax error, not a malformed schema, not a deleted register line. A syntax error would have proved
only that a broken file breaks the build, which is the converse of this gate's claim and proves
nothing about boundary enforcement.

**The plant:** prepended, on disk, to `apps/api/src/areas/sales/listing.service.ts` — a real
sales-area file, importing a real pm-area module:

```diff
+import { readTenancyEncumbrance } from "@/areas/pm/tenancy-encumbrance";
 import type { Prisma } from "@prisma/client";
```

I chose this shape because the suite itself specifies it: `architecture-negative.test.ts:561-564`
exercises this exact import pair — *"code: the real listing service importing pm's tenancy reader
fails, sales -> pm"* — but **in memory**, over a copy of the file. Putting it on disk is what makes
the on-disk reader (`readSourceFiles()` walking `apps/api/src`) the thing under test, which is what
link 3 is actually asking. `src/areas/pm/tenancy-encumbrance.ts` confirmed present before planting.

**The assertion that it landed,** before the gate's result was believed:

```
ORIG_HASH    = de3f9355dbf6e70b923f5b793fe345c5ddfc3e57
HEAD_HASH    = de3f9355dbf6e70b923f5b793fe345c5ddfc3e57   (git rev-parse HEAD:apps/api/…)
sed -n '1,2p' -> import { readTenancyEncumbrance } from "@/areas/pm/tenancy-encumbrance";
                 import type { Prisma } from "@prisma/client";
PLANTED_HASH = 511fd9aa4f0158af87054f29e72ff8e13c7211fd   CHANGED
```

**The gate's verdict with it in** — `…\scratchpad\l3a\plant-03.json`, monorepo, `b77c40f8`:

| | |
|---|---|
| exit code | **1** |
| `success` | **`false`** |
| suites total / passed / failed | 56 / **52** / **4** |
| tests total / passed / failed | 193 / **191** / **2** |
| pending · todo | 0 · 0 |

The two red tests, and the core check's message copied from the artifact:

```
### code dependencies between areas
    adds no cross-area model access, import or core mirror use beyond the shrink-only allowlist
  - New cross-area code dependency: src/areas/sales/listing.service.ts:1 (sales) imports
    src/areas/pm/tenancy-encumbrance.ts (pm). sales may not read pm.
    [src/areas/sales/listing.service.ts -> import:src/areas/pm/tenancy-encumbrance.ts]

### brief 8 F: sales cannot read pm, and pm cannot read sales (ADR-041(c)), on the real models and files
    code: the composition root may import both (it is where they meet), and the real sales and pm
    files pass
```

Three things worth naming. The message reports the path as **`src/areas/…`, not `apps/api/src/areas/…`**,
confirming `REPO_ROOT` resolved to `apps/api`. It names the **direction** (`sales` → `pm`) and the
rule, not merely "a file changed". And the **negative** suite's own "the real sales and pm files
pass" case also went red — the right second signal, since that case asserts the real tree is clean.
Exit code and `success` agree here, and `success: false` with 2 failed tests is distinguishable from
item U's `success: true` with 0 failed tests **on the same loaded machine**.

**The removal, and the proof it is gone** — restored from a byte copy taken before the plant:

```
RESTORED_HASH = de3f9355dbf6e70b923f5b793fe345c5ddfc3e57
HEAD_HASH     = de3f9355dbf6e70b923f5b793fe345c5ddfc3e57
byte-identical? YES
```

**The gate green again** — `…\scratchpad\l3a\unplant-03.json`, monorepo, `b77c40f8`: `success: true`,
56/56 suites, **193/193 tests**, 0 failed, 0 pending, 0 todo, and the census back to
`files: 676, mapped: 518, unmapped: 158`. Exit code 1 from item U under the still-loaded machine, as
in every monorepo run; the content verdict is identical to `mono-03.json`.

## Its own prover, if it has one

This suite's prover is **inside it**, and it is the largest part of it:
`architecture-negative.test.ts`, **71 of the 193 tests**. Its whole job is to prove the positive
checks can fail — it perturbs real files and the real schema in memory and requires a named failure
each time, including the sales→pm case my plant is modelled on.

| | baseline `base-03.json` | monorepo `mono-03.json` |
|---|---|---|
| `architecture-negative.test.ts` | 71 passed, 0 not-passed | 71 passed, 0 not-passed |

So the gate's self-proofs carried across with it. **They do not replace the plant**: all 71 perturb
in-memory copies, so none of them can tell whether the on-disk reader still reaches the right
directory after the move. The on-disk plant is what proves that, and the identical 676/518/158
census is what proves it reached the same files.

There is no separate `--self-test` or `prove-*` script for this gate. (`scripts/prove-suite-shards.js`
and `scripts/prove-gate-says-which.mjs` prove the *shard runner* and item U's classifier, not the
architecture checks, and the latter is one of ticket 02's refused files.)

## Note for tickets 10 and 11, not a link-3 result

No `turbo run` form of this gate exists. `apps/api`'s `test` script is
`node scripts/suite-shards.js && npm run -s test:business-day`, and `turbo.json`'s `test` task
(`cache: false`) runs that, so Turborepo reaches this suite only through `suite-shards.js` — which
link 3 is not run through, and which is one of ticket 02's four refused files. Separately, the
monorepo root `tsconfig.json` extends `@sukaan/tsconfig/base.json`, a pnpm-workspace package the
npm-lockfile install does not place; esbuild warns on every monorepo run and proceeds. Both belong to
the pnpm/Turborepo unification, not to this gate.

---

## Addendum by the orchestrator — the missing exit-0 observation, taken

Carrier A closed its report with the one thing it could not measure rather than reasoning about it:

> *"I never got a monorepo run on a quiet machine — four attempts, all under load, all exit 1,
> because the other carriers held the CPU for my whole window. So the identity table is complete on
> counts and has no exit-0 observation in the monorepo column."*

**That observation has now been taken, and it closes the gap.** Two of the three carriers had
finished, so the machine was quiet enough to try.

| | carrier A's monorepo runs | this run |
|---|---|---|
| `node` processes alongside | **18** | **8** |
| exit code | **1** (×4 attempts) | **0** |
| `success` in the artifact | `true` | `true` |
| test suites | 56 / 56 | **56 / 56** |
| tests | 193 / 193 | **193 / 193** |
| failed | 0 | **0** |
| pending / todo | 0 / 0 | **0 / 0** |
| `Timeout calling "onTaskUpdate"` in the output | 1 unhandled error | **0 occurrences** |

Command: `npx vitest run src/architecture --reporter=json --outputFile.json=<artifact>` in
`C:\dev\darify-platform\apps\api` at `b77c40f8`. Exit code captured into a variable on its own line
and written to the log; the counts above are copied from the JSON artifact, not from the console.

**So the architecture suite's two channels agree in the monorepo, and the identity table is now
complete in both columns.** `exit 0` + `success: true` + 193/193, the same verdict it gives at
`324c21cc`.

**And it confirms carrier A's attribution rather than merely agreeing with its conclusion.** The
claim under test was that item U's exit-1 is a function of **load**, not of **layout**. The evidence
is now two-sided: A measured the *baseline* tree giving exit 0 then exit 1 at the same ref with
nothing edited between runs, and this run measured the *monorepo* tree giving exit 0 once the load
was gone. A difference that appears and disappears with concurrency while the content is held fixed
is not a property of the move.

**What this does NOT say.** It does not close item U. The suite still exits 1 under load while its
JSON reports green, and that disagreement is a failure to report whichever tree it happens in — the
standing rule is that **the reporter and the exit code must agree; a disagreement is a failure, not
a question.** It stays open, it is `docs/findings/U-exit-code-disagrees-with-the-reporter.md`, and
its repair is `unhandled-reporter.mjs` + `gate-classify.js` — two of ticket 02's files, now
**ticket 45** at Tier 2. The gap is owned and queued, not forgotten.

**Nor was it made to pass.** No flag was added here either: not `--pool=forks`, not a timeout bump,
not `--dangerouslyIgnoreUnhandledErrors`. The machine was made quiet; the gate was not made
quieter.
