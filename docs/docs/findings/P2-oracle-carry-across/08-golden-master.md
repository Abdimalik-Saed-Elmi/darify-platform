# 08 — the golden master

**The claim, in one sentence:** from an empty local replica set, the 30 canonical money outputs plus
`manifest.json` that the demo Company's invoicing, payment allocation, owner statements and trial
balances produce are **byte-identical** to the baseline's, except for the differences recorded in
`expected-differences.json` **by name AND by the candidate's own sha256** — and no real wall-clock
time, no unknown ObjectId and no outbound network call leaked into the run.

**Entry points** (cwd is the api package — `C:\dev\sukaan-wt\b26-gate` for the baseline,
`C:\dev\darify-platform\apps\api` for the monorepo):

```
npm run -s golden-master:run -- --out <dir>
npm run -s golden-master:compare -- <baselineDir> <candidateDir> [--expected=<file>]
npm run -s golden-master:typecheck
npx vitest run scripts/golden-master/expected-differences-judge.test.ts \
               scripts/golden-master/canonical-provider-ref.test.ts
```

**Carried:** **YES** — unchanged, with no path fix and no config change. Baseline and monorepo runs are
**31/31 byte-identical** (`compare` exit **0**), and both the judge plants and an injected posting
fault redden the gate in the monorepo. The database half was run, not skipped.

`mongod` **was** brought up: v8.2.5 was already installed at the exact path `local-mongo.ts` looks
for, and the harness started its own replica set unaided. **The database half of this gate is
proved, not declared.**

---

## The baseline worktree is `324c21cc` plus four files, none of them on this gate's path

`git diff --name-only 324c21c` in `C:\dev\sukaan-wt\b26-gate`, with status:

```
A  scripts/gate-classify.js
A  scripts/prove-gate-says-which.mjs
M  scripts/suite-shards.js
A  scripts/unhandled-reporter.mjs
```

Exactly four, as the contract states (three added, one modified). **None is on the golden master's
path**, and that is a measurement rather than an assertion:

- `grep -rn` for all four across `scripts/golden-master/` returns **zero matches**.
- The only `package.json` scripts naming any of them are `"test"`, `"test:shards"` and
  `"test:shards:prove"`. **No `golden-master:*` script mentions any of the four**, and this gate is
  invoked only through `npm run golden-master:*` and `npx vitest run <path>` — never through
  `suite-shards.js`.

So the baseline verdict below is attributable to `324c21cc`'s golden-master code, and no pristine
`324c21cc` worktree was needed.

## How the local `mongod` was obtained

`local-mongo.ts` neither downloads nor expects a running server: it **starts one itself** if nothing
answers on `127.0.0.1:27117`, then `rs.initiate()`s the single-member replica set `rs0` (Prisma
transactions need one) and waits for `PRIMARY`. Its binary lookup is
`C:\Program Files\MongoDB\Server\8.2\bin\mongod.exe` if that exists, else `mongod` on `PATH`.

Measured on this machine: that exact file exists, `mongod --version` → **`db version v8.2.5`**, exit
**0**. The baseline run's own log line is the proof it was started by the harness:

```
starting mongod on 127.0.0.1:27117 (dbpath C:\dev\sukaan-wt\.mongo-harness)
database dropped and indexes pushed (88.7s)
```

A pre-existing `mongod` (PID 5104) was serving the default port 27017; nothing was listening on
27117, and it was **left alone** — the harness's instance is a separate process on its own port and
dbpath. The monorepo run then **reused** the harness `mongod` already listening on 27117 (its log
has no "starting mongod" line and its push took 73.5s), so **no `.mongo-harness` directory was ever
created inside `C:\dev\darify-platform`**. The database is dropped and `prisma db push
--skip-generate` re-runs at the head of every run, so run order cannot carry state between them.

`assertHarnessUrl` refuses any `DATABASE_URL` that is not `127.0.0.1:27117` and refuses one carrying
credentials, so neither run could have reached a real database.

## Why the two trees' outputs are comparable byte-for-byte

A worry worth discharging before any number is believed: `codeRef()` reads `git rev-parse --short
HEAD` and `git status --porcelain -- src prisma`, which **necessarily differ** between the trees
(`324c21c` vs `b77c40f8`, and the monorepo's `src/`+`prisma/` are dirty from other carriers' work).
Measured: that string is used only in the run's console log and in `--save-seed` metadata. It does
**not** enter the compared artifacts.

- `manifest.json`'s top-level keys are exactly `frozenNow, seeds, register, files, documentCounts`.
- `grep -rlE "324c21c|b26-gate|sukaan-wt|darify|uncommitted changes"` across all 31 baseline
  artifacts returns **zero files**.

So no path, tree name or commit ref appears in any output, and no normalisation was needed or applied.

---

## Baseline — `C:\dev\sukaan-wt\b26-gate`, `324c21cc` + the four files above

| | |
|---|---|
| exit code | `golden-master:run` **0** (captured as `BASE_RUN_EXIT=$?`) |
| artifact | `scratchpad\gm\base\` — 31 files (30 outputs + `manifest.json`); summarised into `scratchpad\gm\gate08-base-only.json` |
| outputs written | **30** outputs + `manifest.json`, in **717.3s** |
| `frozenNow` | `2025-03-18T09:00:00.000Z` |
| engine defaults supplied | **4309** ids, **5471** audit stamps, **50** business `now` stamps |
| provider calls | **6** simulated, **0** refused outbound, **0** unused scripted replies |
| leak check | *"no stored Date or ObjectId timestamp falls in the real run window"* |
| unknown ObjectIds | **0** across all 30 outputs |
| `documentCounts.OwnerLedgerTransaction` | **228** |
| `golden-master:typecheck` | exit **0**, no output |
| judge + provider-ref tests | exit **0** — 2 files, **12** tests, **0** failed, **0** skipped |

The worktree was left **byte-clean**: `git status --porcelain` is empty after the run, because the
output went to the scratchpad via `--out` and `golden-master-out/` was never created.

## In the monorepo — `C:\dev\darify-platform`, `b77c40f8`

| | |
|---|---|
| exit code | `golden-master:run` **0** (captured as `MONO_RUN_EXIT=$?`) |
| artifact | `scratchpad\gm\mono\` — 31 files (30 outputs + `manifest.json`); summarised into `scratchpad\gm\gate08-base-vs-mono.json` |
| outputs written | **30** outputs + `manifest.json`, in **713.8s** |
| `frozenNow` | `2025-03-18T09:00:00.000Z` |
| engine defaults supplied | **4309** ids, **5471** audit stamps, **50** business `now` stamps |
| provider calls | **6** simulated, **0** refused outbound, **0** unused scripted replies |
| leak check | *"no stored Date or ObjectId timestamp falls in the real run window"* |
| unknown ObjectIds | **0** across all 30 outputs |
| `documentCounts.OwnerLedgerTransaction` | **228** |
| `golden-master:typecheck` | exit **0**, no output |
| judge + provider-ref tests | exit **0** — 2 files, **12** tests, **0** failed, **0** skipped |

Every counter above is the **same number** the baseline produced, not a similar one.

## The verdict: 31/31 byte-identical, through the gate's own runner

```
$ npm run -s golden-master:compare -- <scratchpad>/base <scratchpad>/mono     # cwd apps/api
…
manifest.json   a86b99c37dbce27f0e3493d2a490b6ce2dd478ea9524328947de3c0f9cd08809   identical

31/31 files identical.
COMPARE_BASE_VS_MONO_EXIT=0
```

**Exit 0, 31 of 31 files identical, 0 differ** — artifact `scratchpad\gm\compare-base-vs-mono.txt`, and
the same conclusion taken independently field by field in `gate08-base-vs-mono.json`:

| checked | result |
|---|---|
| every per-file sha256, base vs mono | **identical** |
| file lists | **identical** |
| `manifest.json` summary (frozenNow, seeds, register keys, documentCounts, per-file register counts) | **identical** |
| `documentCounts` | **33 collections, identical**, incl. `OwnerLedgerTransaction: 228`, `JournalEntry: 382`, `Invoice: 127`, `FinancialPayment: 113` |
| R3 provider refs masked | **2** in each tree |
| unknown ObjectIds | **0** in each tree |
| recorded `candidateSha` matches | **3 of 11 in each tree** — the same three, so the `--expected=` judgement is identical in both |

**And the gate itself carried with no edit at all.** All **15** files under `scripts/golden-master/`
are byte-identical between the trees, `expected-differences.json` among them
(`8af85855617d2fbeee504799570e8063dbd6d207f86de6431d6b02c09ef5630e` in both).

### One monorepo-only warning, which changes no verdict

`vitest` in the monorepo prints, before running:

```
▲ [WARNING] Cannot find base config file "@sukaan/tsconfig/base.json" [tsconfig.json]
    ../../tsconfig.json:3:13
```

That is the **monorepo root** `tsconfig.json` — which by its own comment "compiles nothing" —
extending the skeleton's `@sukaan/tsconfig` workspace package. No `node_modules/@sukaan` exists at
the root or under `apps/api`, because link 3 installs each app from its **own committed
`package-lock.json`** rather than through the pnpm workspace. `apps/api/tsconfig.json` has **no
`extends`**, so the golden-master project (`scripts/golden-master/tsconfig.json` → `../../tsconfig.json`
= `apps/api/tsconfig.json`) never reaches the unresolvable file: the typecheck exits **0** and the 12
tests pass identically in both trees. **This is a note for tickets 10 and 11** (the pnpm/Turbo
unification), not a link-3 failure.

---

## A pre-existing finding: 8 of the 11 recorded hashes no longer match today's code

`expected-differences.json` holds **11** entries and **every one carries a sha256**
(`recordedAllHashed: true`), so the blind name-only form the 16 November audit found is gone. But the
hashes were recorded from the **b23-kept-pinned** run on 18 November, and the baseline tree is now at
`324c21cc`, many landings later. Checked against the files the baseline run actually produced
(`gate08-base-only.json` → `recordedShaCheck.base`):

| | file | recorded → produced |
|---|---|---|
| MATCH | `04-trial-balance/books-health-check.json` | — |
| MATCH | `02-payment-allocation/owner-invoice-payment-cancel.json` | — |
| MATCH | `02-payment-allocation/owner-invoices-2025-03.json` | — |
| MOVED | `02-payment-allocation/waafipay.json` | `017276c0f0f1a5b6…` → `4fd36689da384136…` |
| MOVED | `04-trial-balance/trial-balance-2025-02-28.json` | `5feef3b924aa7d55…` → `a7324c51766dd55a…` |
| MOVED | `04-trial-balance/trial-balance-2025-03-31.json` | `53479accf1682f22…` → `dfaa9ab2ed8757a6…` |
| MOVED | `04-trial-balance/journal-lines.json` | `17cb1b6a30796aa9…` → `b1605874457da27f…` |
| MOVED | `02-payment-allocation/payments.json` | `3576493d7087d28e…` → `63bb741be6742cb2…` |
| MOVED | `03-owner-statement/owner-abdirahman-ledger.json` | `1b17302de0de30fe…` → `9e0ea8997e5f8a6d…` |
| MOVED | `03-owner-statement/owner-fadumo-ledger.json` | `317ede0b564e6f43…` → `f0f6440e3dbb4038…` |
| MOVED | `manifest.json` | `5bc46464b5d05518…` → `a86b99c37dbce27f…` |

**3 of 11 match; 8 have moved.** This is a fact about the **age of the recorded expectations**, not
about the migration: it is measured in the **baseline** tree, at `324c21cc`, and the monorepo
produces the same bytes (see the comparison below), so the gate's `--expected=` judgement is
**identically stale in both trees**. It is reported here because it means the gate in its
`--expected=` form **cannot be run green today against the 18 November baseline directory** — and
that directory no longer exists on disk in any case. Every `golden-master-out/` found under
`C:\dev\sukaan-wt` holds 13-28 files with `OwnerLedgerTransaction: 224`, i.e. pre-ruling code;
`golden-master-out/` is gitignored and no baseline is committed. **Re-recording those 8 hashes is a
deliberate act for whoever owns the money, with the reason written down — it is not link 3's to do,
and this file does not do it.**

## A second pre-existing finding: the judge's own prover does not exist

`expected-differences-judge.ts`'s header states:

> *"`prove-golden-master-judge.sh` runs the real compare under the real ts-node, so the resolver
> itself is under test."*

**That file has never existed.** Measured in the api repository: not tracked at `HEAD`
(`git ls-files | grep prove-golden-master` → nothing), and
`git log --all --diff-filter=A -- "*prove-golden-master*"` is **empty** — it was never committed. The
only tracked provers are `scripts/prove-gate-says-which.mjs` and `scripts/prove-suite-shards.js`,
neither of which touches the golden master. The claim in the comment is false, in **both** trees
equally, so it is pre-existing and not a migration loss.

It matters because of the trap the same comment describes: under ts-node, `require("./expected-differences")`
once resolved to the **`.json`**, so the judge was never called and every landing crashed with
"judgeExpectedDifferences is not a function" — while a vitest test of the same specifier stayed
green, because vitest resolves `.ts` first. The judge test (7 cases, run above) is exactly that
vitest-resolver proof. **The plant below supplies the missing coverage**: it drives the real
`compare.ts` through `npm run golden-master:compare` under the real ts-node, and the judge is
demonstrably reached — only the judge emits the `DIFFERS DIFFERENTLY` line and the recorded/found
sha256 pair, and both appear.

## `turbo run`: this gate does not run through it yet — a note for tickets 10 and 11

The contract asks where a gate also runs clean through `turbo run`. **This one does not, and cannot
today**, for two measured reasons:

1. **No `turbo` binary.** `node_modules/.bin/turbo` does not exist: the root was never installed,
   because link 3 installs each app from its own committed `package-lock.json`. The root
   `package.json` pins `packageManager: pnpm@9.15.4` and `pnpm-workspace.yaml` lists `apps/*` and
   `packages/*`, so the workspace install is tickets 10/11's work.
2. **The declared task has no script behind it.** `turbo.json` declares `gate:golden-master` with
   `"cache": false` — correct, and the repo even ships `prove:no-cached-gates` to hold that line. But
   `apps/api/package.json` declares **no `gate:*` script at all**; its entry points are still
   `golden-master:run` / `:compare` / `:mongo` / `:typecheck`, because the app was moved "unchanged,
   not one line of logic". So `turbo run gate:golden-master` would today match **nothing** and
   succeed **vacuously** — "a suite that skips is not a suite that passed", one layer up.

Neither is a link-3 failure: link 3's verdict is taken with the app's own runner from its own
lockfile, exactly as the contract directs. **But whoever closes tickets 10/11 must wire
`gate:golden-master` to a real script and prove it reddens, or the monorepo will gain a green gate
that runs nothing.**

---

## The plant, part 1 — the `--expected=` judge, through the real `compare.ts` in the monorepo

**The sentence the plant is on the side of:** *a money figure that changes inside a file which is on
the expected list must make this gate FAIL.* That is the hole the 16 November audit found — the
reason an entry carries a sha256 — so it is the side the plant has to land on.

Fixture directories were built from **this run's real money outputs**, and the fixture expectation's
hashes were **measured from those fixtures**, not copied from history. (The project's own
`expected-differences.json` cannot be exercised by a base/candidate pair taken today: the two runs
are byte-identical, so all 11 entries would read as `stale`.) Every case ran
`npm run -s golden-master:compare -- <left> <right> --expected=<fixture>` from `apps/api`, exit code
captured immediately. Artifact: `scratchpad\gm\gate08-expected-plants.json`,
`allAsClaimed: true`.

| case | the plant | landed? | exit | the gate's own verdict line |
|---|---|---|---|---|
| control | none — two recorded money differences, hashes as measured | yes | **0** | `PASS (2 differ, every one recorded by name AND content)` |
| **PLANT-CHANGED** | `trial-balance-2025-03-31.json`: **`: 17326.01` → `: 17826.01`**, record left alone | sha moved `82a7d558…`→`816b22b7…`, record still `82a7d558…` | **1** | `FAIL (0 unexpected, 0 stale, 1 changed, 0 unhashed)` |
| **PLANT-UNEXPECTED** | `journal-lines.json`: **`Dr 1500.00` → `Dr 1503.00`**, recorded nowhere | file now differs from the left side | **1** | `FAIL (1 unexpected, 0 stale, 0 changed, 0 unhashed)` |
| **PLANT-STALE** | `owner-abdirahman-ledger.json` restored to the baseline's bytes, entry left on the list | byte-identical on both sides | **1** | `FAIL (0 unexpected, 1 stale, 0 changed, 0 unhashed)` |
| removal | every plant taken out | both files back to their measured shas | **0** | `PASS (2 differ, every one recorded by name AND content)` |

The `PLANT-CHANGED` case printed, from the judge itself:

```
DIFFERS DIFFERENTLY 04-trial-balance/trial-balance-2025-03-31.json - recorded 82a7d558a3042bb7…, found 816b22b73c9e8661…
    recorded candidate sha256: 82a7d558a3042bb7e35ab2a19203a3db218245fed97e67078435a7cbd3a9197b
    found    candidate sha256: 816b22b73c9e866164c73264ec08f7c0d9531f481b8ac47d11c301d7c0a1121c
```

**All three plants reddened the gate, and the reporter agreed with the exit code in every case**
(`PASS` ↔ 0, `FAIL` ↔ 1) — no case where one said pass and the other failed. Each plant was asserted
to have **landed** by re-hashing the mutated file and confirming the record still held the old hash,
before the verdict was believed; the removal was proved by sha256 equality, not by a timestamp.

---

## The plant, part 2 — a real posting fault, end to end, through the real runner

Part 1 mutated files. This one breaks **the money code itself** and lets the whole gate run on the
result, which is the stronger claim: *a books posting that fails must change the recorded outputs and
make the compare fail.*

The gate ships the fault for exactly this and it needs **no edit to any file on disk** — it replaces
one export of the in-process module:

```
$ GM_BEFORE_EXERCISE=scripts/golden-master/faults/invoice-posting-fault.ts \
    npm run -s golden-master:run -- --out <scratchpad>/mono-fault        # cwd apps/api
```

**The plant landed**, asserted by the runner's own output rather than by inference:

```
running GM_BEFORE_EXERCISE scripts/golden-master/faults/invoice-posting-fault.ts
fault injected: the first Invoice journal plan after the seed throws once
…
ERROR ❌ Invoice 67d936100000000000000e11 could not be posted to the books (will retry on its next change)
```

and in the run's own counters: **4310** ids / **5472** audit stamps, against the clean run's **4309** /
**5471** — one extra of each, the retry the fault causes.

### The verdict with the plant in

```
$ npm run -s golden-master:compare -- <scratchpad>/base <scratchpad>/mono-fault
02-payment-allocation/invoices-after.json        …  DIFFERS (candidate adabc3ff129c4809…)
02-payment-allocation/payments.json              …  DIFFERS (candidate 09c03c490dfeb566…)
02-payment-allocation/waafipay-m1-probes.json    …  DIFFERS (candidate c10adebb096bc46b…)
02-payment-allocation/waafipay.json              …  DIFFERS (candidate e340afe3bbe76a9d…)
04-trial-balance/journal-lines.json              …  DIFFERS (candidate 8cd46ed9ea899577…)
05-alarms/posting-failures.json                  …  DIFFERS (candidate 10dd08edd9275373…)

25/31 files identical; 6 differ.
COMPARE_BASE_VS_FAULT_EXIT=1
```

**Exit 1**, artifact `scratchpad\gm\compare-base-vs-fault.txt`. Six files moved, and they are the
right six: `05-alarms/posting-failures.json` is the alarm this fault exists to raise, and
`04-trial-balance/journal-lines.json` is a money file whose lines changed. The run itself still exited
**0** — correctly, since the fault is a *caught* posting failure the app is designed to retry; the
gate's job is to notice that the recorded outputs moved, and it did.

And in the `--expected=` form, against the project's own 11 entries:

```
golden master verdict: FAIL (3 unexpected, 8 stale, 3 changed, 0 unhashed)
FAULT_WITH_EXPECTED_EXIT=1
```

**Exit 1.** (The `8 stale` are the pre-existing staleness documented above, present with or without
the plant; the **3 unexpected** and **3 changed** are the fault.)

### The removal, proved

The plant is an environment variable, so removing it is running without it. Re-compared afterwards:

```
$ npm run -s golden-master:compare -- <scratchpad>/base <scratchpad>/mono
31/31 files identical.
REMOVAL_EXIT=0
```

**Exit 0 and 31/31 identical again** — artifact `scratchpad\gm\compare-removal.txt`. The clean
candidate directory is byte-for-byte what it was before the plant ran, so the plant touched nothing
it should not have. No file on disk was ever edited to inject this fault.

---

## The verdict

**Carried: YES.** No path fix, no config change, no edit of any kind — all 15 files under
`scripts/golden-master/` are byte-identical across the trees, and the gate's full verdict is the same
in both:

| | baseline `C:\dev\sukaan-wt\b26-gate` | monorepo `C:\dev\darify-platform` |
|---|---|---|
| `golden-master:run` | exit **0**, 30 outputs + manifest | exit **0**, 30 outputs + manifest |
| `golden-master:typecheck` | exit **0** | exit **0** |
| judge + provider-ref tests | exit **0**, 12/12, 0 skipped | exit **0**, 12/12, 0 skipped |
| `golden-master:compare base↔mono` | — | exit **0**, **31/31 identical, 0 differ** |
| recorded `candidateSha` matches | **3/11** | **3/11**, the same three |
| engine defaults | 4309 ids / 5471 audit / 50 now | 4309 ids / 5471 audit / 50 now |
| leak check · unknown ids · refused calls | clean · 0 · 0 | clean · 0 · 0 |

**The database half is proved, not declared:** `mongod` v8.2.5 was started by the harness itself on
`127.0.0.1:27117`, a fresh `rs0` replica set, the database dropped and the schema pushed at the head
of every one of the three runs.

**Nothing was skipped.** Every skip count that could hide a hollow pass was read: **0** skipped tests
in the 12, **0** unknown ObjectIds, **0** refused outbound calls, **0** unused scripted provider
replies, **0** leaked wall-clock fields, in both trees. The three runs took 717.3s, 713.8s and 271.2s
of wall clock; the clock is frozen and randomness seeded, so the spread cannot reach an output — which
the 31/31 identity between a 717.3s run and a 713.8s run demonstrates rather than argues.

### Three findings handed on, none caused by the migration

1. **8 of the 11 recorded `candidateSha` values no longer match today's code** (measured in the
   *baseline* tree, identical in the monorepo). The gate's `--expected=` form cannot be run green
   today, and the 18 November baseline directory it was recorded against no longer exists on disk.
   Re-recording belongs to whoever owns the money, deliberately and with reasons.
2. **`prove-golden-master-judge.sh` has never existed**, though the judge's header says it does.
3. **`turbo run gate:golden-master` would match nothing** — the task is declared with `cache: false`,
   but `apps/api` has no `gate:*` script. A note for tickets 10/11.

### Files changed in `C:\dev\darify-platform`

**None.** Every run wrote to the scratchpad via `--out`; no `golden-master-out/` and no
`.mongo-harness` was created in the monorepo (the second and third runs reused the `mongod` already
listening on 27117, whose dbpath is `C:\dev\sukaan-wt\.mongo-harness`). The baseline worktree
`b26-gate` is also still `git status --porcelain`-clean.

