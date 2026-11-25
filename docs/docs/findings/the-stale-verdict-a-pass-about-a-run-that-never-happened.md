# The stale verdict — `pass: true` about a run that never happened

**25 November 2026, 05:1x.** The owner's finding, taken out of ticket 02 and fixed on its own
because everything downstream reads this file:

> **`verdict.json` is deleted at the start of every run.** A crash leaving the previous run's
> verdict standing means the gate can answer `pass: true` about a run that never happened — and
> Lane 1's whole claim is *"every gate gives the same verdict."* **That one line, now, on the
> existing gate. The rest goes to the ticket.**

**Fixed, and proved both ways.** The fix is three lines of behaviour; the proof is the part worth
reading, because the first version of it measured nothing and said so.

---

## The defect, measured

`scripts/suite-shards.js` in `apps/api` at `b77c40f8`:

| | |
|---|---|
| where the verdict is written | line 529, at the **end** of a run — and by `fail()` at line 144 |
| where `OUT` points | line 93: `flag("out", path.join(os.tmpdir(), "suite-shards"))` — **the system temp, which survives between runs** |
| what prepared `OUT` | line 351: `fs.mkdirSync(OUT, { recursive: true })` — and **nothing removed a stale `verdict.json`** |

So `fail()` was never the gap. `fail()` writes `pass: false` on every *controlled* refusal and did
so before this fix. The gap is the **uncontrolled** death — a crash, a kill, a machine that slept,
Ctrl-C — which reaches neither the write at 529 nor `fail()` at 144, and leaves the **previous**
run's file in place: its own `pass`, its own counts, its own wall time, and **nothing in it saying
which run it was about.** A reader that found a verdict had no way to tell it from a verdict that
was never produced.

## The fix

`scripts/suite-shards.js:352–381`. After the directory exists and **before the first thing that can
fail** — the `--shards` validation and the vitest check are both below it — the verdict path is
removed. After that line, *"no verdict file"* means *"this run did not reach a verdict"*, which is
the fact a gate needs.

And if it cannot be removed, that is not continued past: the file would be read as this run's
answer. It is overwritten with a refusal instead, and the run exits 1 — **a gate that cannot answer
must say so and fail.**

**One name for the path.** `VERDICT_AT` is declared at line 97, **beside `OUT` and above `fail()`**,
not beside the removal. `fail()` reads it, `fail()` is defined at line 148, and a `const` read
before its declaration is a **temporal dead zone**, not an `undefined`. No call site reaches
`fail()` that early today — all of 169–214, 384, 385, 563, 568 are below — but the next one added
would crash on the very line meant to report the failure. That is the same fault that crashed
`unhandled-reporter.mjs` on its first planted run.

## The proof — `scripts/prove-verdict-is-this-runs.mjs`, exit 0

**The claim, in one sentence, because the plant has to be on the side of it:**

> *"After a death that bypasses `fail()`, no verdict survives in `OUT` — so the previous run's
> `pass: true` can never be read as this run's answer."*

So the plant is **a death that bypasses `fail()`**: a stale `{ pass: true }` is written into `OUT`,
its landing is asserted by reading it back, the gate is started, and the child is **`SIGKILL`ed**.

**Killed on a condition, not on a timer.** The kill fires the moment the child prints
`Reports in <OUT>` — which `suite-shards.js` emits *after* the removal and *before* any verdict is
written. A timer would sometimes land before the removal and sometimes after the verdict, and a
proof that is sometimes about something else is not a proof.

**Case 2 is what makes case 1 mean anything.** The same scenario runs against the script as it stood
**before** the fix, read out of git rather than retyped, and it must leave the stale `pass: true`
standing. A guard that passes where the bug is absent has measured nothing.

| case | what it kills | required | measured |
|---|---|---|---|
| 1 — with the fix | `SIGKILL` past the removal | **no `verdict.json`** | no `verdict.json` in `OUT` |
| 2 — without it | the same `SIGKILL` | the stale `pass: true` **survives** | survived, still `pass: true` — **the bug, reproduced** |

`both cases behaved: a verdict in OUT is this run's, and without the fix it was not` · exit **0**.

### Three things the prover got wrong first, and all three are worth keeping

**1. The `\n` anchor no-opped on a CRLF file.** The first patch asserted its anchor matched exactly
once and the count came back **0**: `suite-shards.js` is **523 CRLF lines, 0 bare LF**. This is the
same fault `harness/plant.mjs` exists to catch, recorded in its own header for 19 November. The
assertion caught it instead of a silent no-op — which is the only reason it is a footnote and not a
false green.

**2. The 'before' copy was run from the temp scratch, and case 2 died with exit 1 before reaching
the kill point.** The prover reported *"the run ended on its own before the kill point"* rather than
reading it as a pass — the case was correctly scored as proving nothing. The cause, measured:
`suite-shards.js:69` is `const ROOT = path.join(__dirname, "..")` and line 70 derives `VITEST` from
it, so **a copy run from anywhere else looks for vitest in the wrong tree and refuses. The script's
location is part of its input.** The copy now goes beside the original under a name nothing else
collects, and is removed in a handler that runs on every exit path; the prover exits **2** if it is
still on disk, because a prover that litters cannot conclude.

**3. `git show HEAD:scripts/...` is the wrong path in a monorepo.** A bare path in `git show`
resolves from the **repository root**, which since the merge is the monorepo root. From `apps/api`
the bare form fails — *"path 'apps/api/scripts/suite-shards.js' exists, but not
'scripts/suite-shards.js'"* — and it fails **only** because no file of that name happens to sit at
the root. Where one does, it is read silently instead, and the prover would have compared against
the wrong file while reporting success. It is pinned to `HEAD:./scripts/...`, which resolves from
the cwd and is correct in a single-repository checkout too.

## What did not come with it

Ticket 02's other findings stay with **ticket 45**, Tier 2, by the owner's ruling of 05:10: the gate
they diagnose is the **old** whole-suite gate, and **ticket 12 replaces it with GitHub Actions.**
What survives that replacement is the finding itself — **vitest's JSON reporter has no field for an
unhandled error, so `success: true` sits beside exit 1** — and the rule it earns: **the reporter and
the exit code must agree; a disagreement is a failure, not a question.**
