# F7 / item I — the Prisma skew, aligned and re-measured

**24 November 2026, the 03:18 cycle.** Branch `spike/b24-prisma-align` in `C:\dev\sukaan-wt\b15-int`,
three commits on `origin/spike/b19-int` (`b5cce93`): `54d31e5` the pin, `be97211` the lockfile,
`6977d46` the two suite headers. Pushed to `origin/spike/b24-prisma-align` at `6977d46`.

## 1. What the skew was

Declared, in all four API worktrees (`b15-int`, `b23-excel`, `b24-occ`) and in the docs repo's
`Backend/package.json`:

```
"@prisma/client": "^6.19.0"
"prisma":         "^6.12.0"
```

Installed, uniform across them: **CLI 6.12.0, client 6.19.2.** Two declared ranges for two packages
that must be one version, and the generator seven minors behind the client it generates.

## 2. The change

Both pinned **exactly** to `6.19.2` — which is what was already installed, so the client does not
move; only the CLI does, 6.12.0 → 6.19.2. An exact pin rather than one caret because a caret on each
still lets two installs at two times resolve differently, and these two must never differ. Exact pins
are not new in this file: `whatsapp-web.js` is one.

Verified after `npm install` and `prisma generate`:

```
prisma                  : 6.19.2
@prisma/client          : 6.19.2
Query Engine (Node-API) : libquery-engine c2990dca591cba766e3b7ef5d9e8a84796e47ab7
Schema Engine           : schema-engine-cli  c2990dca591cba766e3b7ef5d9e8a84796e47ab7
Default Engines Hash    : c2990dca591cba766e3b7ef5d9e8a84796e47ab7
```

`prisma generate` exit **0**, read directly and not through a pipe.

## 3. The mongod, and why it is ours

A replica-set mongod 8.2.5 was already listening on 27017 (PID 5104) and was **not used**: it is not
ours, and these suites run `prisma db push` and create databases on whatever they are pointed at. The
standing question to the owner about writing to an unowned server is therefore still open and was not
answered by doing it anyway.

Instead, on the owner's 00:35 §1 ruling ("one mongod"), this cycle started **its own**:
`127.0.0.1:27146`, `--replSet rs0`, dbpath `C:\dev\sukaan-wt\.mongo-f7-prisma`, mongod **8.2.5**,
writable primary — the replica-set 8.2 both suite headers pin to. The exact `--dbpath` was matched
against the process's own command line before any run, by the convention of the b11 reviews.

## 4. The six driver behaviours, measured twice

The owner's condition is that the behaviours are **re-measured on the aligned pair before it lands**,
not assumed to survive it. So they were run on the **skewed** pair first, in the same session, on the
same mongod — a baseline this machine produced rather than one inherited from 18 November — and then
on the aligned pair.

| | skewed pair (CLI 6.12.0 / client 6.19.2) | aligned pair (6.19.2 / 6.19.2) |
|---|---|---|
| `quota-basis.mongo.test.ts` | 6 passed, 0 failed, **0 skipped** | 6 passed, 0 failed, **0 skipped** |
| `reservation-link.service.mongo.test.ts` | 8 passed, 0 failed, **0 skipped** | 8 passed, 0 failed, **0 skipped** |

Both suites are `describe.skipIf(...)`-guarded, so the skip counts are the load-bearing numbers, not
the pass counts: a suite that skips is not a suite that passed. Read out of the JSON reporter's own
artifacts in `C:\dev\sukaan-wt\.f7-out\` (`baseline-*.json`, `aligned-*.json`), not off the screen.

The behaviours, each to the case that ran:

1. **the null filter** — `{ usedAt: null }` does not match a *missing* field on mongod — still true on
   6.19.2's own generator: `reservation-link` case 2 green, so the `isSet: false` half is still
   load-bearing and has not become belt and braces.
2. **a plain `number` into the `BigInt` column** silently coerced — `quota-basis` case 2.
3. **a fractional one refused**, not rounded — case 2b.
4. **the legacy row needing no backfill** — case 3.
5. **`JSON.stringify` survival** — case 4.
6. **57,000,000 round-tripping as `57_000_000_000n` past 32 bits** — case 1.

(`quota-basis` case 5, the owner's 70-unit case, ran green in both as well.)

**Nothing changed, which is the result.** No expectation in either file was altered; the headers now
record which pair they were measured on, because the old text named the skew as a parenthesis and
that parenthesis is no longer true.

## 5. One exit code to name, and it is a known one

The first aligned `reservation-link` run exited **1 with a green JSON report** (8 passed, 0 failed).
That signature is already attributed in this repository: `docs/findings/U-exit-code-disagrees-with-the-reporter.md`
and the header of `scripts/suite-shards.js` — an unhandled `[vitest-worker]: Timeout calling
"onTaskUpdate"` during a run sets the exit code to 1, and the JSON reporter has no field in which to
say so. The immediate repeat of the same file on the same pair exited **0** with the same eight green.
It is recorded here rather than explained away: it is the known fault, it is not new to the alignment,
and the whole-suite gate is the thing that keeps watch on it.

## 6. What this does not cover

- The other three API trees (`b23-excel`, `b24-occ`, and whatever else is cut from `b19-int`) and the
  docs repo's `Backend/package.json` still declare `^6.12.0`/`^6.19.0`. They pick the pin up when
  they take this branch; until then the skew is still declared there.
- A stale engine file, `query_engine-windows.dll.node.held-6.12`, is left inside
  `b15-int/node_modules/.prisma/client`. `prisma generate` could not replace the engine because a dev
  server out of that worktree (PID 19052, `ts-node-dev … src/index.ts`, started 23 Nov 23:35) holds it
  open. **Nothing was killed:** the locked file was renamed aside and the new engine put in its place,
  so that process keeps running on the engine it mapped and no process we did not start was stopped.
  The file is untracked and can be deleted once that dev server is restarted.

## 7. THE GATE FAILED, AND THAT IS WHY NOTHING LANDED

`node scripts/suite-shards.js` on the branch tip, mongo env set, 5 shards run one at a time:

```
pass: false
reason: "rest 1/4: exit 1 | rest 3/4: exit 1"
head: 6977d468775d06b7748f23f462b460dbf9ef6143   dirty: false   noMongo: false
expectedFiles: 317   ranFiles: 317   totalTests: 3392   wallMs: 717514
missing: []  duplicated: []  notInSuite: []  hollowFiles: []  partlySkipped: []  declaredSkips: []
broken: ["rest 1/4: exit 1", "rest 3/4: exit 1"]
```

**Both channels agree: `pass: false` and the script's own exit code 1.** The verdict was read out of
`verdict.json` and from the exit code, never from the screen.

**What failed, precisely: no test.** Every one of the five shards reports `success: true`,
`failedTests: 0`, `failedSuites: 0`, `pendingTests: 0`, and coverage is exact — 317 of 317 files,
nothing missing, nothing run twice, nothing hollow, nothing partly skipped. Two shards **exited 1
with a green JSON report**, which this gate treats as a fault, correctly.

**The named error, read off the screen the gate prints for exactly this reason** — five of them, two
in shard `rest 1/4` and three in `rest 3/4`:

```
Error: [vitest-worker]: Timeout calling "onTaskUpdate"
 ❯ Object.onTimeoutError node_modules/vitest/dist/chunks/rpc.-pEldfrD.js:53:10
 ❯ Timeout._onTimeout node_modules/vitest/dist/chunks/index.B521nVV-.js:59:62
```

That is the fault already attributed in `docs/findings/U-exit-code-disagrees-with-the-reporter.md`
and in this gate's own header: vitest's worker-to-main RPC times out at a hardcoded 60s when the main
thread is too busy to answer, outside any test, so the JSON stays green and only the exit code knows.
The two shards it hit are the two with the heaviest assertion time — 178s and 141s, the slow mongo
suites (`double-sale` 49s, `partial-unique-indexes` 33s, `business-day` 29s). `detached-promises`,
the file the own-shard exists for, exited 0.

**What this does NOT establish, and I did not pretend otherwise: whether the alignment caused it.**
The honest answer needs a control — the same gate, same mongo env, same machine, on the base
`b5cce93` — and that was not run, because a gate failure is one of the three things this loop is told
to stop on rather than work around. For what it is worth as context and not as proof: the last full
gate on the landed tree (`gate-A`, 00:44, 316 files, 3384 tests) passed, and two more sessions have
been live on this machine since. **A starvation fault on a loaded box and a seven-minor engine bump
are both live candidates, and one run tells them apart.**

**So: F7 does not land.** It is pushed at `6977d46`, the worktree is clean, nothing is mid-edit, and
the decision — run the control, or rule on the gate's known hole (F12) first — is the owner's.

## 8. The independent review, and the typecheck

**Reviewed at 03:53 by an agent that wrote none of this: NOT FIT TO LAND —**
**`docs/findings/F7-the-review-NOT-FIT.md`.** It verified the version facts by measurement (the
engine DLL is byte-identical to `@prisma/engines`' and carries the `c2990dca` hash; the renamed-aside
one does not), confirmed nothing skipped and all six behaviours ran, and **proved the
skewed-versus-aligned distinction from outside this item's own claims** — `mongod.log`'s client
metadata reads `mongo-rust-driver|Prisma 3.0.0` through the baseline window and **3.3.0** from
03:28:25 on.

**Then it found three things this write-up had wrong or missing, and they are the useful part:**

1. **"an hour earlier" was false** in both headers — 03:23 and 03:28, five minutes, from the reports'
   own `startTime` fields. **Fixed in `31b4b68`.**
2. **The quota header was rewritten in place and "against mongod 8.2" went with it**, while the
   sibling file in the same commit appended instead. **Fixed in `31b4b68`**, the old paragraph
   restored verbatim. (Checking its wider point also caught a third error: the three extra reslink
   cases are `4087f9d`, **21** November, not 23 — counted at both revisions, 5 then 8.)
3. **A 2.4x slowdown on the aligned pair, in this item's own artifacts, unreported by me** — quota
   3,358 ms → 8,005 ms, reslink 2,594 ms → 6,377 ms, **all 14 cases slower**. That is precisely the
   mechanism `suite-shards.js` blames for the `onTaskUpdate` timeout, which makes the control run in
   §7 the thing to do rather than a formality.

Also open from it, and none of it a repository change: `C:devsukaan-wtpackage.json` declares
`prisma ^6.12.0` **and `@prisma/client ^6.12.0`** with a `node_modules` beside it holding both at
6.12.0, and two worktrees have no local prisma at all — so "no future install can re-open the gap"
is true of the repository and not of this machine; the lockfile adds **22 dev packages** rooted at
`@prisma/config`, unnamed until now; the golden master and `npm run build` were not run.

**Answered after the review:** `npm run typecheck` (`tsc --noEmit`) on the branch — **exit 0, no
output**, read from the exit code and not through a pipe.
